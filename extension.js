'use strict';
const vscode = require('vscode');
const crypto = require('crypto');
const regexEngine = require('./regex');
const MAX_MATCHES = 50000;
const MAX_LIBRARY_ENTRIES = 1000;
const MAX_IMPORT_BYTES = 1024 * 1024;
const multi = require('./multi');
const highlightLines = require('./highlight-lines');
const {openTextUris} = require('./open-documents');
const {usable,currentEditor,selectionAnchor}=require('./search-state');
let lastEditor;
function activate(context) {
  lastEditor = vscode.window.activeTextEditor;
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(e => { if (usable(e)) lastEditor=e; }));
  const resultsProvider = new ResultsProvider();
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('findReplaceDock.results',resultsProvider,{webviewOptions:{retainContextWhenHidden:true}}));
  const provider = new FindProvider(context,resultsProvider);
  context.subscriptions.push(provider.decorations);
  // Refresh the palette when the effective settings, theme or open tabs change.
  // No document is read or modified just to display the palette.
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(()=>provider.publishHighlightPalette()));
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('highlight')||e.affectsConfiguration('workbench.colorTheme'))provider.publishHighlightPalette();
  }));
  context.subscriptions.push(vscode.window.onDidChangeActiveColorTheme(()=>provider.publishHighlightPalette()));
  context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs(()=>provider.publishHighlightPalette()));
  context.subscriptions.push(vscode.workspace.onDidOpenTextDocument(doc=>{
    const key=doc.uri.toString();
    if(vscode.window.activeTextEditor?.document.uri.toString()===key||
      (provider.paletteScope==='open'&&openTextUris(vscode).some(uri=>uri.toString()===key)))provider.publishHighlightPalette();
  }));

  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(event=>{
    if(!event.contentChanges.length)return;
    for(const editor of vscode.window.visibleTextEditors)if(editor.document===event.document)editor.setDecorations(provider.decorations,[]);
    resultsProvider.publish();
  }));
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(doc=>{
    if(lastEditor?.document===doc)lastEditor=undefined;
    resultsProvider.publish();
  }));
  context.subscriptions.push(vscode.window.registerWebviewViewProvider('findReplaceDock.panel',provider,{webviewOptions:{retainContextWhenHidden:true}}));
  context.subscriptions.push(vscode.commands.registerCommand('findReplaceDock.focus',()=>vscode.commands.executeCommand('findReplaceDock.panel.focus')));
}
// Search and replacement semantics are shared with multi.js to prevent drift.
const makeRegex = regexEngine.makeRegex;
function matches(document,state,selection){
  const regex=makeRegex(state); if(!regex)return [];
  const text=document.getText(); const found=[]; let m;
  while((m=regex.exec(text))!==null){
    if(m[0].length===0){if(!regexEngine.advanceEmpty(regex,text))break;continue;}
    const start=document.positionAt(m.index),end=document.positionAt(m.index+m[0].length);
    if(selection && (m.index<document.offsetAt(selection.start)||m.index+m[0].length>document.offsetAt(selection.end)))continue;
    found.push({start:m.index,end:m.index+m[0].length,text:m[0],groups:m,range:new vscode.Range(start,end)});
    if(found.length>=MAX_MATCHES)break;
  }
  return found;
}
/** Scan the chosen capture groups and keep the original snapshot versions.
 * The caller owns progress/cancellation; refresh uses the same engine and
 * captured scope but rereads the effective Highlight settings.
 */
async function scanHighlightDocuments(documents, state, selections, job=null){
  const data=[];
  let skippedRules=0, capped=false, count=0, processed=0;
  if(job)job.report({kind:'highlight',phase:'scanning',total:documents.length},true);
  for(const document of documents){
    if(job?.cancelled)return null;
    const anchor=selections.get(document.uri.toString());
    if(anchor&&(anchor.document!==document||anchor.version!==document.version))
      throw Error('Selected text changed. Select the range again and run List Selected Colours.');
    const result=await highlightLines.scan(vscode,document,state.colours,anchor?.range||null,()=>!!job?.cancelled);
    if(result.cancelled||job?.cancelled)return null;
    skippedRules+=result.skipped;capped=capped||result.capped;
    count+=result.items.length;processed++;
    data.push({document,items:result.items,version:result.version});
    if(job)job.report({processed,matches:count,resultLimit:capped});
  }
  // Earlier documents can be edited while later documents are scanned.
  for(const d of data)if(d.document.isClosed||d.document.version!==d.version)
    throw Error('A document changed during highlight search. Run the search again.');
  const notes=[];
  if(skippedRules)notes.push(skippedRules+' invalid or unsupported rule instances skipped');
  if(capped)notes.push('capture limit reached (50,000 per file)');
  return {data,notes};
}
/**
 * Webview provider and extension-host boundary.
 * All file access and editor changes occur here, never in the webview.
 * Webview messages are untrusted even though the HTML is bundled locally.
 */
/**
 * Read-only snapshot of matching lines. Stored positions belong to the original
 * document version; navigation remains available after edits. It is a
 * read-only jump to the saved coordinates, not a claim the match still exists.
 * Replacement and selected-text refresh guards use their own version checks.
 */
class ResultsProvider {
  constructor(){this.items=[];this.query=null;this.source=null;this.view=null;this.provider=null;}
  resolveWebviewView(view){
    this.view=view;
    view.webview.options={enableScripts:true,localResourceRoots:[]};
    view.webview.html=this.html();
    view.webview.onDidReceiveMessage(async message=>{
      if(!message||typeof message!=='object')return;
      if(message.type==='ready'){this.publish();return;}
      if(message.type==='clear'){this.items=[];this.query=null;this.source=null;this.publish();return;}
      if(message.type==='refresh'&&this.source){
        try{
          const source=this.source;
          const documents=await Promise.all(source.uris.map(uri=>vscode.workspace.openTextDocument(uri)));
          if(source.state.kind==='highlight'){
            const result=await scanHighlightDocuments(documents,source.state,source.selections);
            if(this.source===source){
              const state={...source.state,find:highlightLines.queryLabel(source.state.colours,highlightLines.palette(vscode,documents).colours)};
              this.capture(result.data,state,source.selections,result.notes);
            }
          }else{
            const data=documents.map(document=>{
              const anchor=source.selections.get(document.uri.toString());
              if(anchor&&(anchor.document!==document||anchor.version!==document.version))throw Error('Selected text changed. Select the range again and run List Lines.');
              return {document,items:matches(document,source.state,anchor?.range||null)};
            });
            if(this.source===source)this.capture(data,source.state,source.selections);
          }
        }catch(error){vscode.window.showErrorMessage('Find Results: '+error.message);}
        return;
      }
      if(message.type==='navigate'&&Number.isInteger(message.index))await this.navigate(message.index);
    });
  }
  capture(data,state,selections=new Map(),notes=[]){
    this.items=[];
    for(const {document:doc,items} of data){
      const uri=doc.uri.toString();
      // Collect distinct lines; multiple matches on a line yield one entry.
      const byLine=new Map();
      for(const item of items){
        const endLine=state.kind==='highlight'&&item.range.end.character===0&&item.range.end.line>item.range.start.line?item.range.end.line-1:item.range.end.line;
        for(let line=item.range.start.line;line<=endLine;line++){
          if(!byLine.has(line))byLine.set(line,[]);
          byLine.get(line).push(item.range.start.line===line?item.range.start.character:0);
        }
      }
      for(const [line,columns] of [...byLine.entries()].sort((a,b)=>a[0]-b[0])){
        this.items.push({uri,version:doc.version,line,columns,filename:vscode.workspace.asRelativePath(doc.uri,false),text:doc.lineAt(line).text});
      }

    }
    this.source={uris:data.map(x=>x.document.uri),state:{...state},selections};
    this.query=state.find+(notes.length?' · '+notes.join('; '):'');
    this.publish();
  }
  publish(){
    const rows=this.items.map((item,index)=>{
      const doc=vscode.workspace.textDocuments.find(d=>d.uri.toString()===item.uri);
      return {index,line:item.line+1,uri:item.uri,filename:item.filename,text:item.text,stale:!doc||doc.version!==item.version};
    });
    this.view?.webview.postMessage({type:'results',rows,query:this.query});
  }
  async navigate(index){
    const item=this.items[index];if(!item)return;
    try{
      const doc=await vscode.workspace.openTextDocument(vscode.Uri.parse(item.uri));
      const editor=await vscode.window.showTextDocument(doc,{preserveFocus:false,preview:false});
      // A snapshot is an editing checklist: even if the match was corrected,
      // the saved line and column remain useful for read-only navigation.
      // Check against the current editor document after opening it. Clamp to
      // the last valid line/column if text was shortened or lines deleted.
      const current=editor.document;
      const line=Math.min(item.line,current.lineCount-1);
      const column=Math.min(item.columns[0]||0,current.lineAt(line).text.length);
      const start=new vscode.Position(line,column);
      editor.selection=new vscode.Selection(start,start);
      editor.revealRange(new vscode.Range(start,start),vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }catch(error){vscode.window.showErrorMessage('Cannot navigate to result: '+error.message);}
  }
  html(){
    const nonce=crypto.randomBytes(16).toString('base64');
    return `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; img-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';"><style nonce="${nonce}">
      body{margin:0;padding:7px;color:var(--vscode-foreground);background:var(--vscode-panel-background,var(--vscode-editor-background));font:var(--vscode-font-size,13px) var(--vscode-font-family,sans-serif)}
      header{display:flex;gap:8px;align-items:center;position:sticky;top:0;background:inherit;padding-bottom:5px}header span{flex:1;color:var(--vscode-descriptionForeground)}button{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-panel-border);padding:4px 8px;cursor:pointer}button:focus-visible,.result:focus-visible{outline:2px solid var(--vscode-focusBorder)}
      #list{overflow:auto} .result{display:block;width:max-content;min-width:100%;text-align:left;white-space:pre;font-family:var(--vscode-editor-font-family,monospace);font-size:var(--vscode-editor-font-size,13px);padding:3px 6px;background:transparent;color:var(--vscode-foreground);border:0;cursor:pointer} .result:hover{background:var(--vscode-list-hoverBackground)} .result .loc{color:var(--vscode-descriptionForeground);display:inline-block;min-width:5ch;text-align:right;margin-right:12px;font-variant-numeric:tabular-nums}.file-group{padding:7px 6px 3px;font-weight:600;color:var(--vscode-descriptionForeground);white-space:nowrap}.file-group .count{font-weight:400;margin-left:8px} .empty{color:var(--vscode-descriptionForeground);padding:10px}.zero-matches{color:#700000!important}
    </style></head><body><header><span id="summary">No results</span><button id="refresh" title="Repeat the captured search">Refresh</button><button id="clear">Clear</button></header><div id="list" role="list" aria-label="Matching lines"></div><script nonce="${nonce}">
      const vscode=acquireVsCodeApi();const list=document.getElementById('list');
      document.getElementById('refresh').onclick=()=>vscode.postMessage({type:'refresh'});
      document.getElementById('clear').onclick=()=>vscode.postMessage({type:'clear'});
      // Render each file name once. For single-file results, put the name in the
      // status line; for multi-file results, use a heading for each file group.
      window.addEventListener('message',event=>{
        const m=event.data;
        if(!m||m.type!=='results'||!Array.isArray(m.rows))return;
        list.replaceChildren();
        const summary=document.getElementById('summary');
        const files=new Map();
        for(const row of m.rows){
          const key=row.uri||row.filename;
          if(!files.has(key))files.set(key,{name:row.filename,rows:[]});
          files.get(key).rows.push(row);
        }
        const single=files.size===1;
        const base=m.rows.length+' matching lines'+(m.query?' · '+m.query:'');
        const changed=m.rows.some(row=>row.stale);
        summary.textContent=(single?base+' · '+files.values().next().value.name:base)+(changed?' · source changed':'');
        summary.title=changed?'Snapshot: saved locations may have shifted. Refresh to update the results.':'';
        summary.classList.toggle('zero-matches',m.rows.length===0 && !!m.query);
        if(!m.rows.length){
          const empty=document.createElement('div');empty.className='empty';
          empty.textContent='Click List Lines in Find or Replace to capture results.';
          list.appendChild(empty);
        }
        for(const group of files.values()){
          if(!single){
            const heading=document.createElement('div');heading.className='file-group';
            const name=document.createElement('span');name.textContent=group.name;
            const count=document.createElement('span');count.className='count';
            count.textContent='('+group.rows.length+' matching lines)';
            heading.append(name,count);list.appendChild(heading);
          }
          for(const row of group.rows){
            const button=document.createElement('button');
            button.className='result';
            button.title=row.stale?'Open saved location — source changed; line or column may have shifted':'Open original document at this line';
            const loc=document.createElement('span');loc.className='loc';loc.textContent=row.line;
            const txt=document.createElement('span');txt.textContent=row.text;
            button.append(loc,txt);
            button.onclick=()=>vscode.postMessage({type:'navigate',index:row.index});
            list.appendChild(button);
          }
        }
      });
      vscode.postMessage({type:'ready'});
    </script></body></html>`;
  }
}
class FindProvider {
  constructor(context,resultsProvider){this.resultsProvider=resultsProvider;this.context=context;this.decorations=vscode.window.createTextEditorDecorationType({backgroundColor:'rgba(255,190,40,.24)',border:'1px solid rgba(255,190,40,.45)'});this.anchor=new Map();this.busy=false;this.progressJob=null;this.nextJobId=0;this.lastStatus=null;this.paletteScope='current';this.history=context.globalState.get('history',{find:[],replace:[]});this.patterns=context.globalState.get('savedPatterns',[]);}
  resolveWebviewView(view){
    this.view=view;const web=view.webview;web.options={enableScripts:true,localResourceRoots:[]};web.html=this.html(web);
    // Clear a disposed view reference, but deliberately keep the search job.
    view.onDidDispose(()=>{if(this.view===view)this.view=null;});
    view.onDidChangeVisibility(()=>{if(view.visible&&this.view===view){this.publishHighlightPalette();this.restoreJob();}});
    web.onDidReceiveMessage(async msg=>{
      if(!msg||typeof msg!=='object'||Array.isArray(msg)||typeof msg.type!=='string')return;
      if(msg.type==='focusEditor'){await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');return;}
      if(msg.type==='ready'){this.send({type:'history',history:this.history});this.send({type:'patterns',patterns:this.patterns});this.paletteScope=['open','selection'].includes(msg.scope)?msg.scope:'current';this.publishHighlightPalette();this.restoreJob();return;}
      // Cancellation must bypass the action busy guard. The job ID prevents a
      // delayed click from cancelling a newer search.
      if(msg.type==='cancelSearch'){
        if(this.progressJob&&msg.id===this.progressJob.id)this.progressJob.cancel();
        return;
      }
      if(msg.type==='patterns'){if(!['save','manage','import','export'].includes(msg.action))return;try{if(msg.state)regexEngine.validateState(msg.state);await this.managePatterns(msg.action,msg.state,msg.index);}catch(e){this.send({type:'status',text:'Pattern error: '+e.message,error:true});}return;}
      if(msg.type==='chooseFolder'){const picked=await vscode.window.showOpenDialog({canSelectFolders:true,canSelectFiles:false,canSelectMany:false,openLabel:'Use this folder'});if(picked?.length)this.send({type:'folder',uri:picked[0].toString(),label:picked[0].fsPath});return;}
      if(msg.type!=='action'||!['resetSelection','multiFind','multiReplace','count','listLines','listHighlights','replaceAll','replaceOnce','replaceNext','next','previous'].includes(msg.action))return;
      if(this.busy){this.send({type:'status',text:'A search or replacement is already running.'});return;}this.busy=true;try{if(msg.action!=='listHighlights')regexEngine.validateState(msg.state);await this.run(msg.action,msg.state);}catch(err){this.send({type:'status',text:'Error: '+err.message,error:true});}finally{this.busy=false;}
    });
  }
  async managePatterns(action,state,index){
    const askName=async value=>vscode.window.showInputBox({title:'Saved Pattern Name',prompt:'Enter a descriptive name',value:value||'',ignoreFocusOut:true,validateInput:v=>v.trim()?'': 'Enter a name'});
    if(action==='save'){
      if(!state.find){this.send({type:'status',text:'Enter a Find expression first.'});return;}
      const name=await askName('');if(name===undefined)return;
      const existing=this.patterns.findIndex(p=>p.name.toLowerCase()===name.trim().toLowerCase());
      if(existing>=0){const answer=await vscode.window.showWarningMessage('Replace existing saved pattern "'+name+'"?',{modal:true},'Replace');if(answer!=='Replace')return;}
      const item={name:name.trim(),find:state.find,replace:state.replace||'',hasReplace:!!state.replace,regex:!!state.regex,case:!!state.case,whole:!!state.whole};
      if(existing>=0)this.patterns[existing]=item;else {if(this.patterns.length>=MAX_LIBRARY_ENTRIES)throw Error('Saved pattern library is full.');this.patterns.push(item);}
    }else if(action==='manage'){
      if(!this.patterns.length){this.send({type:'status',text:'No saved patterns yet.'});return;}
      const picked=await vscode.window.showQuickPick(this.patterns.map((p,i)=>({label:p.name,description:p.hasReplace?'Find + Replace':'Find only',detail:p.find.slice(0,140),index:i})),{placeHolder:'Choose a saved pattern to manage'});if(!picked)return;
      const op=await vscode.window.showQuickPick(['Rename','Edit using current Find/Replace fields','Duplicate','Delete'],{placeHolder:'Action for '+picked.label});if(!op)return;
      const i=picked.index,p=this.patterns[i];
      if(op==='Rename'){const name=await askName(p.name);if(name===undefined)return;this.patterns[i]={...p,name:name.trim()};}
      if(op==='Edit using current Find/Replace fields'){if(!state.find){this.send({type:'status',text:'Enter a Find expression before updating a saved pattern.'});return;}this.patterns[i]={...p,find:state.find,replace:state.replace||'',hasReplace:!!state.replace,regex:!!state.regex,case:!!state.case,whole:!!state.whole};}
      if(op==='Duplicate'){const name=await askName(p.name+' (copy)');if(name===undefined)return;if(this.patterns.length>=MAX_LIBRARY_ENTRIES)throw Error('Saved pattern library is full.');this.patterns.push({...p,name:name.trim()});}
      if(op==='Delete'){const yes=await vscode.window.showWarningMessage('Delete saved pattern "'+p.name+'"?',{modal:true},'Delete');if(yes!=='Delete')return;this.patterns.splice(i,1);}
    }else if(action==='export'){
      const uri=await vscode.window.showSaveDialog({saveLabel:'Export Patterns',filters:{'JSON':['json']},defaultUri:vscode.Uri.file('find-replace-dock-patterns.json')});if(!uri)return;
      await vscode.workspace.fs.writeFile(uri,Buffer.from(JSON.stringify({version:1,patterns:this.patterns},null,2),'utf8'));
      this.send({type:'status',text:'Exported '+this.patterns.length+' saved patterns.'});return;
    }else if(action==='import'){
      const files=await vscode.window.showOpenDialog({canSelectMany:false,filters:{'JSON':['json']},openLabel:'Import Patterns'});if(!files?.length)return;
      const bytes=await vscode.workspace.fs.readFile(files[0]);
      if(bytes.byteLength>MAX_IMPORT_BYTES)throw Error('Pattern library exceeds 1 MB.');
      const raw=JSON.parse(Buffer.from(bytes).toString('utf8'));
      if(!raw||raw.version!==1||!Array.isArray(raw.patterns)||raw.patterns.length>MAX_LIBRARY_ENTRIES)throw Error('Unsupported pattern library format.');
      const incoming=raw.patterns.map(p=>{if(!p||typeof p.name!=='string'||!p.name.trim()||typeof p.find!=='string'||typeof p.replace!=='string'||p.name.length>200||p.find.length>20000||p.replace.length>20000)throw Error('Invalid pattern entry.');if(p.name.trim()!==p.name)throw Error('Pattern names cannot have surrounding whitespace.');
        for(const key of ['hasReplace','regex','case','whole'])if(typeof p[key]!=='boolean')throw Error('Invalid pattern option: '+key);
        return {name:p.name,find:p.find,replace:p.replace,hasReplace:p.hasReplace,regex:p.regex,case:p.case,whole:p.whole};});
      const choice=await vscode.window.showQuickPick(['Merge (same names updated)','Replace entire library'],{placeHolder:'How should imported patterns be handled?'});if(!choice)return;
      if(choice.startsWith('Replace'))this.patterns=incoming;else for(const p of incoming){const i=this.patterns.findIndex(x=>x.name.toLowerCase()===p.name.toLowerCase());if(i<0){if(this.patterns.length>=MAX_LIBRARY_ENTRIES)throw Error('Merged library exceeds 1,000 entries.');this.patterns.push(p);}else this.patterns[i]=p;}
    }
    await this.context.globalState.update('savedPatterns',this.patterns);
    this.send({type:'patterns',patterns:this.patterns});this.send({type:'status',text:'Saved patterns updated ('+this.patterns.length+').'});
  }
  send(msg){
    if(msg.type==='status'||msg.type==='count')this.lastStatus=msg;
    this.view?.webview.postMessage(msg);
  }
  restoreJob(){
    if(this.lastStatus)this.send(this.lastStatus);
    this.send({type:'progress',progress:this.progressJob?.snapshot()||null});
  }
  /**
   * The provider owns the job and resets it even on an error. The webview
   * can be hidden, recreated or switched to another tab during processing.
   */
  async runMulti(action,state){
    const job=new multi.SearchJob(vscode,++this.nextJobId,action==='multiReplace',
      progress=>this.send({type:'progress',progress}));
    this.progressJob=job;
    let status;
    try{
      status=await multi.search(vscode,{...state},action==='multiReplace',this.send.bind(this),job);
    }finally{
      job.dispose();
      this.progressJob=null;
      this.send({type:'progress',progress:null});
    }
    // Announce completion only after the normal live-status region is visible.
    this.send(status);
  }
  /** Use loaded open documents only for the lightweight palette. On actual
   * search getDocuments opens background text tabs and reads their settings.
   */
  publishHighlightPalette(){
    if(!this.view)return;
    const active=currentEditor(vscode.window,lastEditor)?.document;
    let documents=active?[active]:[];
    if(this.paletteScope==='open'){
      const ids=new Set(openTextUris(vscode).map(u=>u.toString()));
      documents=(vscode.workspace.textDocuments||[]).filter(d=>ids.has(d.uri.toString())&&!d.isClosed);
      if(active&&!documents.includes(active))documents.unshift(active);
    }
    const palette=highlightLines.palette(vscode,documents);
    this.send({type:'highlightPalette',...palette});
  }
  async listHighlights(state){
    if(!state||!['current','selection','open'].includes(state.scope)||
      !Array.isArray(state.colours)||!state.colours.length||state.colours.length>1000||
      !state.colours.every(c=>typeof c==='string'&&c.length<=120&&highlightLines.colourKey(c)===c))
      throw Error('Select at least one valid highlight colour.');
    const colours=[...new Set(state.colours)];
    // The message contains only colour keys, never an executable expression.
    // Re-read effective rules in the host and verify the selected keys.
    const job=new multi.SearchJob(vscode,++this.nextJobId,false,
      progress=>this.send({type:'progress',progress:{...progress,kind:'highlight'}}));
    this.progressJob=job;
    let summary, reveal=false;
    try{
      const entries=await this.getDocuments(state.scope);
      if(job.cancelled){summary='Search cancelled. Previous Find Results retained.';return;}
      if(!entries.length)throw Error('Open a text editor first.');
      const documents=entries.map(e=>e.document);
      const palette=highlightLines.palette(vscode,documents).colours;
      const available=new Set(palette.map(c=>c.key));
      if(!colours.some(c=>available.has(c)))throw Error('Selected colours no longer apply to these files. Choose colours again.');
      const selections=new Map();
      if(state.scope==='selection'){
        if(!entries[0].editor)throw Error('Select text in the editor first.');
        this.getSelection(entries[0].editor,state);
        const doc=entries[0].document;
        selections.set(doc.uri.toString(),this.anchor.get(doc.uri.toString()));
      }
      const snapshot={kind:'highlight',scope:state.scope,colours,find:highlightLines.queryLabel(colours,palette)};
      const result=await scanHighlightDocuments(documents,snapshot,selections,job);
      if(!result||job.cancelled){summary='Search cancelled. Previous Find Results retained.';return;}
      this.resultsProvider.capture(result.data,snapshot,selections,result.notes);
      reveal=true;
      const count=this.resultsProvider.items.length;
      summary=(count?count+' matching line'+(count===1?'':'s')+' listed.':'No matches in selected colours.')+(result.notes.length?' '+result.notes.join('; ')+'.':'');
    }finally{
      job.dispose();this.progressJob=null;this.send({type:'progress',progress:null});
      if(summary)this.send({type:'status',text:summary});
    }
    if(reveal)await this.showResults();
  }
  async showResults(){
    await vscode.commands.executeCommand('workbench.view.extension.findReplaceDockResults');
    if(this.resultsProvider.view){this.resultsProvider.view.show(true);this.resultsProvider.publish();}
  }
  async getDocuments(scope){
    const active=currentEditor(vscode.window,lastEditor);
    if(scope!=='open')return active?[{document:active.document,editor:active}]:[];
    const visible=new Map(vscode.window.visibleTextEditors.map(e=>[e.document.uri.toString(),e]));
    const uris=openTextUris(vscode);
    // Include an active editor even if VS Code has not yet registered its tab.
    if(active&&!uris.some(u=>u.toString()===active.document.uri.toString()))uris.unshift(active.document.uri);
    const entries=[];
    for(const uri of uris){
      try{const document=await vscode.workspace.openTextDocument(uri);entries.push({document,editor:visible.get(uri.toString())||null});}
      catch{/* A tab may have closed while the search was starting. */}
    }
    return entries;
  }
  getSelection(editor,state){
    if(state.scope!=='selection')return null;
    return selectionAnchor(this.anchor,editor,(start,end)=>new vscode.Range(start,end));
  }
  async run(action,state){
    if(action==='resetSelection'){this.anchor.clear();this.paletteScope=['open','selection'].includes(state.scope)?state.scope:'current';this.publishHighlightPalette();this.send({type:'status',text:'Selection scope reset.'});return;}
    if(action==='listHighlights'){await this.listHighlights(state);return;}
    if(!state.find){this.send({type:'status',text:'Enter text to find.'});return;}
    if(action==='multiFind'||action==='multiReplace'){this.remember('find',state.find);if(action==='multiReplace')this.remember('replace',state.replace);await this.runMulti(action,state);return;}
    const editors=await this.getDocuments(state.scope);if(!editors.length)throw Error('Open a text editor first.');
    try{makeRegex(state);}catch(e){throw Error('Invalid regular expression: '+e.message);}
    const data=editors.map(({document,editor})=>({document,editor,items:matches(document,state,editor?this.getSelection(editor,state):null)}));
    const total=data.reduce((n,d)=>n+d.items.length,0);
    this.send({type:'count',count:total});
    if(state.highlight){for(const d of data)if(d.editor)d.editor.setDecorations(this.decorations,d.items.slice(0,5000).map(m=>m.range));}
    else for(const d of data)if(d.editor)d.editor.setDecorations(this.decorations,[]);
    if(action==='listLines'){
      // Snapshot each matching line once, retaining all match offsets on that line.
      // Results remain static until the user explicitly refreshes or clears them.
      const selections=new Map();
      if(state.scope==='selection')for(const d of data)selections.set(d.document.uri.toString(),this.anchor.get(d.document.uri.toString()));
      this.resultsProvider.capture(data,{...state,kind:'regex'},selections);
      this.remember('find',state.find);
      await this.showResults();
      this.send({type:'status',text:`${this.resultsProvider.items.length} matching lines listed.`});
      return;
    }
    if(action==='count'){this.send({type:'status',text:`${total} occurrence${total===1?'':'s'} found. ${state.scope==='open'?'All open files':vscode.workspace.asRelativePath(editors[0].document.uri,false)}`});return;}
    if(!total){this.send({type:'status',text:'No matches. '+(state.scope==='open'?'All open files':vscode.workspace.asRelativePath(editors[0].document.uri,false))});return;}
    this.remember('find',state.find);if(action.startsWith('replace'))this.remember('replace',state.replace);
    if(action==='replaceAll'){
      const edit=new vscode.WorkspaceEdit();let count=0;
      for(const d of data)for(const m of d.items){edit.replace(d.document.uri,m.range,regexEngine.replacement(state,m.groups,d.document.eol===vscode.EndOfLine.CRLF?'\r\n':'\n'));count++;}
      const ok=await vscode.workspace.applyEdit(edit);if(!ok)throw Error('Replacement could not be applied.');
      this.send({type:'status',text:`${count} items replaced.`});return;
    }
    const flat=data.flatMap(d=>d.items.map(item=>({document:d.document,editor:d.editor,item,version:d.document.version})));
    const current=currentEditor(vscode.window,lastEditor)||editors[0].editor;
    const currentDocument=current?.document||editors[0].document;
    const currentUri=currentDocument.uri.toString();
    let target;
    if(action==='replaceOnce'||action==='replaceNext'){
      // Use selected match when available, otherwise first match at/after cursor.
      const offset=current?current.document.offsetAt(current.selection.start):0;
      target=flat.find(f=>f.document.uri.toString()===currentUri && f.item.start===offset && current&&current.document.offsetAt(current.selection.end)===f.item.end)
        ||flat.find(f=>f.document.uri.toString()===currentUri && f.item.start>=offset)
        ||flat[0];
      const editor=await vscode.window.showTextDocument(target.document,{preview:false,preserveFocus:false});const start=target.item.range.start;
      if(editor.document.version!==target.version)throw Error('Document changed during search. Run the search again.');
      const text=regexEngine.replacement(state,target.item.groups,editor.document.eol===vscode.EndOfLine.CRLF?'\r\n':'\n');
      const scopeEnd=state.scope==='selection'?editor.document.offsetAt(this.anchor.get(target.document.uri.toString()).range.end):0;
      const ok=await editor.edit(builder=>builder.replace(target.item.range,text),{undoStopBefore:true,undoStopAfter:true});
      if(!ok)throw Error('Could not edit this document.');
      const position=start.translate(0,0);
      editor.selection=new vscode.Selection(position,position);
      editor.revealRange(new vscode.Range(position,position),vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      
      // Preserve the selected scope after our own single replacement only.
      if(state.scope==='selection'){
        const anchor=this.anchor.get(target.document.uri.toString());
        if(anchor){const endOffset=scopeEnd+text.length-(target.item.end-target.item.start);this.anchor.set(target.document.uri.toString(),{document:editor.document,version:editor.document.version,range:new vscode.Range(anchor.range.start,editor.document.positionAt(endOffset))});}
      }
      this.send({type:'status',text:'1 item replaced. '+(action==='replaceOnce'?'Stayed at replacement.':'Use Next to advance.')});
      if(action==='replaceNext')await this.run('next',state);
      return;
    }
    const currentOffset=current?current.document.offsetAt(current.selection.active):0;
    if(action==='next'||action==='previous'){
      const currentIndex=flat.findIndex(f=>f.document.uri.toString()===currentUri && current&&f.item.start===current.document.offsetAt(current.selection.start) && f.item.end===current.document.offsetAt(current.selection.end));
      if(currentIndex>=0)target=flat[(currentIndex+(action==='next'?1:flat.length-1))%flat.length];
      else {
        const idx=flat.findIndex(f=>f.document.uri.toString()===currentUri && f.item.start>=currentOffset);
        target=flat[action==='next'?(idx>=0?idx:0):(idx>0?idx-1:flat.length-1)];
      }
      const targetEditor=await vscode.window.showTextDocument(target.document,{preview:false,preserveFocus:false});
      if(targetEditor.document.version!==target.version)throw Error('Document changed during search. Run the search again.');
      targetEditor.selection=new vscode.Selection(target.item.range.start,target.item.range.end);
      targetEditor.revealRange(target.item.range,vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      this.send({type:'status',text:`Match ${flat.indexOf(target)+1} of ${total}.`});return;
    }
  }
  remember(kind,value){if(!value)return;this.history[kind]=[value,...this.history[kind].filter(v=>v!==value)].slice(0,30);this.context.globalState.update('history',this.history);this.send({type:'history',history:this.history});}
  html(web){const nonce=crypto.randomBytes(16).toString('base64');return `<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';"><style nonce="${nonce}">
  :root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;padding:0 8px 12px;font:var(--vscode-font-size,13px) var(--vscode-font-family,sans-serif);color:var(--vscode-foreground);background:var(--vscode-sideBar-background,var(--vscode-editor-background))}button,textarea,select,input{font:inherit;color:inherit}button{cursor:pointer;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground,var(--vscode-foreground));border:1px solid var(--vscode-panel-border,transparent);border-radius:3px;padding:4px 7px;min-height:26px}button:hover{background:var(--vscode-button-secondaryHoverBackground)}button.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}button.primary:hover{background:var(--vscode-button-hoverBackground)}button:focus-visible,textarea:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}.tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:0 -8px 7px;border-bottom:1px solid var(--vscode-panel-border)}.tabs button{border:0;border-bottom:2px solid transparent;background:transparent;padding:6px 2px;font-size:11px;line-height:1.2;min-width:0;overflow-wrap:anywhere}.tabs button.active{color:var(--vscode-foreground);border-bottom-color:var(--vscode-focusBorder);font-weight:600}.tabs button[aria-selected=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}label.title{display:block;margin:7px 0 3px;font-weight:600}textarea{font-size:var(--afr-input-font-size,14px);line-height:1.45;font-family:var(--vscode-editor-font-family,monospace);width:100%;min-height:62px;resize:vertical;padding:5px;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}textarea:focus{border-color:var(--vscode-focusBorder)}.tools{display:flex;justify-content:flex-end;gap:4px;margin:2px 0}.tools button{padding:2px 6px;min-height:23px}.history-select{width:100%;margin:2px 0 5px}.scope{border:1px solid var(--vscode-panel-border);padding:5px 7px;margin:7px 0}.scope legend{padding:0 4px}.scope label,.options label{display:block;margin:4px 0}.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;margin:7px 0}.replace-actions{border-top:1px solid var(--vscode-panel-border);padding-top:7px}.replace-actions button:last-child{grid-column:1/-1}.options{border-top:1px solid var(--vscode-panel-border);padding-top:5px}.status{margin:6px 0;min-height:18px;color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}.status.zero-matches{color:#700000}button:disabled{opacity:.55;cursor:default}.search-progress{margin:7px 0 9px;display:grid;gap:5px}.progress-heading{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;font-weight:600}.progress-heading button{font-weight:400}.search-progress progress{display:block;width:100%;height:8px;accent-color:var(--vscode-progressBar-background,var(--vscode-focusBorder))}.progress-counts{color:var(--vscode-descriptionForeground);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.progress-warning{color:var(--vscode-descriptionForeground);overflow-wrap:anywhere}@media(prefers-reduced-motion:reduce){.search-progress progress:indeterminate{visibility:hidden}}.hidden{display:none!important}.hint{font-size:11px;color:var(--vscode-descriptionForeground)}select{width:100%;background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground,var(--vscode-foreground));border:1px solid var(--vscode-dropdown-border);padding:3px}input{accent-color:var(--vscode-focusBorder)}.font-control{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:4px 0 6px}.font-control label{flex:1}.spinner{display:flex;align-items:center;gap:3px}.spinner button{width:26px;padding:2px}.spinner input{width:45px;text-align:center;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));padding:3px;appearance:textfield;-moz-appearance:textfield}.spinner input::-webkit-inner-spin-button,.spinner input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}.folder-row{display:flex;gap:5px;margin-top:5px}.folder-row input{min-width:0;flex:1;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:4px}.folder-row button{flex-shrink:0}.pattern-actions{display:flex;flex-wrap:wrap;gap:4px;margin:3px 0 6px}.pattern-actions button{flex:1 1 auto;white-space:nowrap}.field-heading{display:flex;align-items:center;justify-content:space-between;gap:5px;margin:5px 0 3px}.field-heading .title{margin:0}.field-heading button{min-height:22px;padding:1px 6px}.highlight-filter{border-top:1px solid var(--vscode-panel-border);padding-top:7px;margin-top:8px}.highlight-filter summary{cursor:pointer;font-weight:600;padding:4px 0}.highlight-filter summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}.highlight-colours{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr));gap:4px 7px;margin:7px 0}.highlight-colours.named{grid-template-columns:1fr}.highlight-colours label{display:flex;align-items:center;min-width:0;gap:5px;overflow-wrap:anywhere}.highlight-colours input{flex-shrink:0;margin:0}.colour-swatch{display:inline-block;flex:0 0 13px;height:13px;border:1px solid var(--vscode-contrastBorder,var(--vscode-panel-border));border-radius:2px}.highlight-filter button{width:100%;margin-top:3px}.highlight-filter .hint{margin:5px 0} @media(max-width:260px){.tabs{grid-template-columns:repeat(2,minmax(0,1fr))}.font-control{flex-wrap:wrap}}
  </style></head><body><div class="tabs" role="tablist" aria-label="Search mode"><button role="tab" aria-selected="true" id="findTab" class="active">Find</button><button role="tab" aria-selected="false" id="replaceTab">Replace</button><button role="tab" aria-selected="false" id="multiFindTab">Find in Files</button><button role="tab" aria-selected="false" id="multiReplaceTab">Replace in Files</button></div>
  <div class="font-control"><label for="inputFontSize">Find/Replace font size:</label><div class="spinner"><button type="button" id="fontMinus" aria-label="Decrease font size">−</button><input id="inputFontSize" type="number" min="10" max="40" step="1" aria-label="Find and Replace font size in pixels"><button type="button" id="fontPlus" aria-label="Increase font size">+</button><span>px</span></div></div>
  <label class="title" for="patternSelect">Saved Patterns:</label><select id="patternSelect" aria-label="Saved patterns"><option value="">Choose a saved pattern…</option></select><div class="pattern-actions"><button id="patternSave" title="Save the current Find and optional Replace expression">Save Current</button><button id="patternManage">Manage…</button><button id="patternImport">Import…</button><button id="patternExport">Export…</button></div>
  <div class="field-heading"><label class="title" for="find">Find what:</label><button id="findHistory" title="Search history">History ▾</button></div><textarea id="find" spellcheck="false" placeholder="Search text or regular expression"></textarea><select id="findHistoryList" class="history-select hidden" aria-label="Previous searches"><option value="">Choose previous search…</option></select>
  <section id="replaceSection" class="hidden"><div class="field-heading"><label class="title" for="replace">Replace with:</label><button id="replaceHistory" title="Replacement history">History ▾</button></div><textarea id="replace" spellcheck="false" placeholder="Replacement text"></textarea><select id="replaceHistoryList" class="history-select hidden" aria-label="Previous replacements"><option value="">Choose previous replacement…</option></select></section>
  <fieldset id="singleScope" class="scope"><legend>In:</legend><label><input type="radio" name="scope" value="current" checked> Current file</label><label><input type="radio" name="scope" value="selection"> Selected text</label><label><input type="radio" name="scope" value="open"> All open files</label></fieldset>
  <fieldset id="multiScope" class="scope hidden"><legend>Search in:</legend><label><input type="radio" name="multiScope" value="open" checked> All open files</label><label><input type="radio" name="multiScope" value="workspace"> Current workspace</label><label><input type="radio" name="multiScope" value="folder"> Selected folder</label><div id="folderRow" class="folder-row hidden"><input id="folderPath" readonly placeholder="Choose a folder…"><button id="browseFolder">Browse…</button></div><label class="title" for="fileFilter">Files to include:</label><input id="fileFilter" value="**/*" placeholder="**/*.md" style="box-sizing:border-box;width:100%;background:var(--vscode-input-background);color:var(--vscode-foreground);padding:5px;border:1px solid var(--vscode-input-border)"></fieldset>
  <div id="multiFindActions" class="actions hidden"><button data-action="multiFind" class="primary">Find All in Files</button></div><div id="multiReplaceActions" class="actions hidden"><button data-action="multiReplace" class="primary">Preview Replacements</button></div>
  <div id="findActions" class="actions"><button data-action="next" >Next</button><button data-action="previous">Previous</button><button data-action="count">Count All</button><button data-action="listLines">List Lines</button></div>
  <div id="replaceActions" class="actions replace-actions hidden"><button data-action="replaceOnce">Replace Once</button><button data-action="replaceNext">Replace & Next</button><button data-action="replaceAll">Replace All</button></div>
  <section id="searchProgress" class="search-progress hidden" aria-label="File search progress"><div class="progress-heading"><span id="progressPhase" role="status">Discovering files…</span><button type="button" id="cancelSearch">Cancel Search</button></div><progress id="searchProgressBar" aria-label="Files processed"></progress><div id="progressCounts" class="progress-counts"></div><div id="progressWarning" class="progress-warning hidden"></div></section><div class="status" id="status" role="status">Ready.</div><div class="options"><label><input type="checkbox" id="whole"> Match whole word</label><label><input type="checkbox" id="case"> Match case</label><label><input type="checkbox" id="highlight"> Highlight all matches</label><label><input type="checkbox" id="regex" title="Uses JavaScript regular-expression syntax"> Regular expressions</label></div><p class="hint">Selected text: select a range in the editor first. Switch to Current file and back to reset the selection.</p>
  <details id="highlightFilter" class="highlight-filter"><summary>List Lines by Highlight Colour</summary><div id="highlightColours" class="highlight-colours" role="group" aria-label="Highlight colours"></div><p id="highlightHint" class="hint">Reading Highlight settings…</p><button id="listHighlights" type="button" disabled>List Selected Colours</button></details>
  <script nonce="${nonce}">
  const vscode=acquireVsCodeApi();const $=id=>document.getElementById(id);let history={find:[],replace:[]};let patterns=[];let tab='find';let runningJob=null;const saved=vscode.getState();let selectedColours=new Set(Array.isArray(saved?.highlightColours)?saved.highlightColours:[]);let paletteColours=[];function setFontSize(value){const n=Math.max(10,Math.min(40,Math.round(Number(value)||14)));$('inputFontSize').value=String(n);document.documentElement.style.setProperty('--afr-input-font-size',n+'px');if(initialised)save();}let initialised=false;setFontSize(saved&&saved.inputFontSize||14);$('inputFontSize').addEventListener('change',()=>setFontSize($('inputFontSize').value));$('fontMinus').onclick=()=>setFontSize(Number($('inputFontSize').value)-1);$('fontPlus').onclick=()=>setFontSize(Number($('inputFontSize').value)+1);if(saved){$('find').value=saved.find||'';$('replace').value=saved.replace||'';for(const k of ['whole','case','highlight','regex'])$(k).checked=!!saved[k];if(saved.scope){const radio=[...document.querySelectorAll('input[name=scope]')].find(x=>x.value===saved.scope);if(radio)radio.checked=true;}if(saved.multiScope){const radio=document.querySelector('input[name=multiScope][value="'+saved.multiScope+'"]');if(radio)radio.checked=true;}if(saved.folderUri){$('folderPath').dataset.uri=saved.folderUri;$('folderPath').value=saved.folderLabel||saved.folderUri;}if(saved.fileFilter)$('fileFilter').value=saved.fileFilter;}$('highlightFilter').open=!!saved?.highlightExpanded;initialised=true;
  function state(){return {highlightColours:[...selectedColours],highlightExpanded:$('highlightFilter').open,inputFontSize:Number($('inputFontSize').value),find:$('find').value,replace:$('replace').value,whole:$('whole').checked,case:$('case').checked,highlight:$('highlight').checked,regex:$('regex').checked,scope:document.querySelector('input[name=scope]:checked').value,multiScope:document.querySelector('input[name=multiScope]:checked').value,folderUri:$('folderPath').dataset.uri||'',folderLabel:$('folderPath').value,fileFilter:$('fileFilter').value};}
  function syncPatternSelection(){const sel=$('patternSelect');if(sel.value==='')return;const p=patterns[Number(sel.value)];if(!p||$('find').value!==p.find||$('replace').value!==(p.hasReplace?p.replace:'')||$('regex').checked!==p.regex||$('case').checked!==p.case||$('whole').checked!==p.whole)sel.value='';}
  function save(){if(initialised){syncPatternSelection();vscode.setState(state());}}
  function action(a){if(runningJob)return;save();vscode.postMessage({type:'action',action:a,state:state()});}
  for(const el of document.querySelectorAll('textarea,input'))el.addEventListener('input',save);
  for(const el of document.querySelectorAll('input[name=scope]'))el.addEventListener('change',()=>{action('resetSelection');save();});
  for(const el of document.querySelectorAll('[data-action]'))el.addEventListener('click',()=>action(el.dataset.action));
  function switchTab(next){tab=next;for(const name of ['find','replace','multiFind','multiReplace']){$(name+'Tab').classList.toggle('active',name===next);$(name+'Tab').setAttribute('aria-selected',String(name===next));}const isMulti=next.startsWith('multi');$('highlightFilter').classList.toggle('hidden',isMulti);$('replaceSection').classList.toggle('hidden',next!=='replace'&&next!=='multiReplace');$('singleScope').classList.toggle('hidden',isMulti);$('multiScope').classList.toggle('hidden',!isMulti);for(const name of ['find','replace','multiFind','multiReplace'])$(name+'Actions').classList.toggle('hidden',name==='find'?isMulti:name!==next);}
  for(const name of ['find','replace','multiFind','multiReplace'])$(name+'Tab').onclick=()=>switchTab(name);
  document.querySelector('.tabs').addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;const names=['find','replace','multiFind','multiReplace'];let i=names.indexOf(tab);i=event.key==='Home'?0:event.key==='End'?3:(i+(event.key==='ArrowRight'?1:3))%4;switchTab(names[i]);$(names[i]+'Tab').focus();event.preventDefault();});
  for(const field of ['find','replace'])$(field).addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.ctrlKey&&!event.altKey&&!event.metaKey){event.preventDefault();action(event.shiftKey?'previous':'next');}else if(event.key==='Escape'){event.preventDefault();vscode.postMessage({type:'focusEditor'});}});
  function updateFolder(){const isFolder=document.querySelector('input[name=multiScope]:checked').value==='folder';$('folderRow').classList.toggle('hidden',!isFolder);save();}
  for(const el of document.querySelectorAll('input[name=multiScope]'))el.addEventListener('change',updateFolder);
  $('browseFolder').onclick=()=>vscode.postMessage({type:'chooseFolder'});
  $('fileFilter').addEventListener('input',save);
  function renderHistory(){for(const kind of ['find','replace']){const list=$(kind+'HistoryList');list.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose previous '+(kind==='find'?'search':'replacement')+'…';list.appendChild(placeholder);for(const [i,value] of history[kind].entries()){const option=document.createElement('option');option.value=String(i);option.textContent=value.replace(/\\n/g,' ↵ ').slice(0,150);option.title=value;list.appendChild(option);}list.value='';}}
  for(const kind of ['find','replace']){$(kind+'History').onclick=()=>{const list=$(kind+'HistoryList');if(!history[kind].length){$('status').textContent='No '+kind+' history yet. Use Find Next or Replace to record an entry.';return;}renderHistory();list.classList.toggle('hidden');if(!list.classList.contains('hidden'))list.focus();};$(kind+'HistoryList').onchange=()=>{const list=$(kind+'HistoryList');if(list.value!==''){$(kind).value=history[kind][Number(list.value)];save();list.classList.add('hidden');$(kind).focus();}};}
  function renderPatterns(){const sel=$('patternSelect');sel.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a saved pattern…';sel.appendChild(placeholder);for(const [i,p] of patterns.entries()){const opt=document.createElement('option');opt.value=String(i);opt.textContent=p.name+(p.hasReplace?' (Find + Replace)':' (Find)');sel.appendChild(opt);}sel.value='';}
  $('patternSelect').onchange=()=>{const i=$('patternSelect').value;if(i==='')return;const p=patterns[Number(i)];if(!p)return;$('find').value=p.find;$('replace').value=p.hasReplace?p.replace:'';$('regex').checked=p.regex;$('case').checked=p.case;$('whole').checked=p.whole;save();$('status').textContent='Loaded pattern: '+p.name+'. Search options restored (including Regular expressions). No search or replacement has been run.';};
  for(const [id,op] of [['patternSave','save'],['patternManage','manage'],['patternImport','import'],['patternExport','export']])$(id).onclick=()=>vscode.postMessage({type:'patterns',action:op,state:state()});
  // A native disclosure and labelled checkboxes keep the feature keyboard
  // accessible. Retain chosen colours across scope changes, only submit the
  // currently applicable ones, and never change Find or Replace text.
  function refreshHighlightButton(){
    $('listHighlights').disabled=!!runningJob||!paletteColours.some(c=>selectedColours.has(c.key));
    for(const input of $('highlightColours').querySelectorAll('input'))input.disabled=!!runningJob;
  }
  function renderHighlightPalette(m){
    paletteColours=Array.isArray(m.colours)?m.colours:[];
    const root=$('highlightColours');root.replaceChildren();root.classList.toggle('named',paletteColours.some(c=>c.named));
    for(const c of paletteColours){
      const label=document.createElement('label');
      // The configured value remains discoverable without consuming row width.
      label.title=c.label+(c.named?' — '+(c.key.startsWith('#')?c.key.toUpperCase():c.key):'');
      const input=document.createElement('input');input.setAttribute('aria-label',label.title);input.type='checkbox';input.checked=selectedColours.has(c.key);input.disabled=!!runningJob;
      input.addEventListener('change',()=>{if(input.checked)selectedColours.add(c.key);else selectedColours.delete(c.key);save();refreshHighlightButton();});
      const swatch=document.createElement('span');swatch.className='colour-swatch';swatch.setAttribute('aria-hidden','true');
      // The host validates static colours; CSSOM only assigns a color value.
      // Theme identifiers use VS Code's theme custom properties.
      swatch.style.backgroundColor=c.key.startsWith('theme.')?'var(--vscode-'+c.key.slice(6).split('.').join('-')+')':c.key;
      const text=document.createElement('span');text.textContent=c.label;
      label.append(input,swatch,text);root.appendChild(label);
    }
    $('highlightHint').textContent=(paletteColours.length?'Uses Highlight settings and the scope above.':'No static Highlight colours for this scope.')+(m.skipped?' Some rules or colour values are unsupported.':'');
    refreshHighlightButton();
  }
  $('highlightFilter').addEventListener('toggle',save);
  $('listHighlights').onclick=()=>{
    if(runningJob)return;
    const colours=paletteColours.filter(c=>selectedColours.has(c.key)).map(c=>c.key);
    if(colours.length){save();vscode.postMessage({type:'action',action:'listHighlights',state:{scope:state().scope,colours}});}
  };
  // The normal status and the transient progress region occupy the same
  // part of the Dock; no permanent progress controls are added.
  function renderProgress(p){
    runningJob=p;
    const active=!!p;
    $('searchProgress').classList.toggle('hidden',!active);
    $('status').classList.toggle('hidden',active);
    for(const el of document.querySelectorAll('[data-action],textarea,#singleScope input,#multiScope input,#browseFolder,#patternSelect,.pattern-actions button,.field-heading button,.history-select,.options input'))el.disabled=active;
    refreshHighlightButton();
    if(!active)return;
    const cancelling=p.phase==='cancelling';
    $('cancelSearch').disabled=cancelling;
    const phase=cancelling?'Cancelling…':p.phase==='discovering'?'Discovering files…':p.kind==='highlight'?'Listing highlighted lines…':p.isReplace?'Preparing replacement preview…':'Searching files…';
    // Avoid repeatedly announcing an unchanged phase to screen readers.
    if($('progressPhase').textContent!==phase)$('progressPhase').textContent=phase;
    const bar=$('searchProgressBar');
    if(p.total===null){
      bar.removeAttribute('value');
      bar.removeAttribute('aria-valuetext');
      $('progressCounts').textContent=p.elapsed+'s elapsed';
    }else{
      const percent=p.total?Math.floor(100*p.processed/p.total):100;
      bar.max=Math.max(1,p.total);
      bar.value=p.total?p.processed:1;
      bar.setAttribute('aria-valuetext',p.processed+' of '+p.total+' files processed');
      $('progressCounts').textContent=percent+'% · '+p.processed+'/'+p.total+' files · '+p.matches+' matches · '+p.elapsed+'s';
    }
    const warnings=[];
    if(p.skipped)warnings.push(p.skipped+' skipped');
    if(p.fileLimit)warnings.push('File limit reached');
    if(p.resultLimit)warnings.push('Result limit reached');
    $('progressWarning').textContent=warnings.join(' · ');
    $('progressWarning').classList.toggle('hidden',!warnings.length);
  }
  $('cancelSearch').onclick=()=>{if(runningJob)vscode.postMessage({type:'cancelSearch',id:runningJob.id});};
  window.addEventListener('message',event=>{const m=event.data;if(m.type==='progress'){renderProgress(m.progress);return;}if(m.type==='highlightPalette'){renderHighlightPalette(m);return;}if(m.type==='history'){history=m.history;renderHistory();}if(m.type==='patterns'){patterns=m.patterns;renderPatterns();}if(m.type==='folder'){$('folderPath').value=m.label;$('folderPath').dataset.uri=m.uri;save();}if(m.type==='status'){$('status').textContent=m.text;$('status').classList.toggle('zero-matches',/^No matches\\b/i.test(m.text));$('status').style.color=m.error?'var(--vscode-errorForeground)':'';}if(m.type==='count'){$('status').textContent=m.count+' occurrences found.';$('status').classList.toggle('zero-matches',m.count===0);$('status').style.color='';}});
  updateFolder();vscode.postMessage({type:'ready',scope:state().scope});
  </script></body></html>`;}
}
function deactivate(){}
module.exports={activate,deactivate};
