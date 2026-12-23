'use strict';
const assert=require('node:assert/strict');
const Module=require('node:module');
const {colourKey,colourLabel,palette,scan,rulesFor,queryLabel}=require('../highlight-lines');

const uri=name=>({scheme:'file',fsPath:'C:/Books/'+name,path:'/Books/'+name,toString:()=>name});
class Range {constructor(start,end){this.start=start;this.end=end;}}
function doc(name,text,languageId='markdown'){
  const u=uri(name);
  return {uri:u,fileName:u.fsPath,languageId,version:1,isClosed:false,text,
    get lineCount(){return this.text.split('\n').length;},
    getText(){return this.text;},
    positionAt(n){const prefix=this.text.slice(0,n),parts=prefix.split('\n');return {line:parts.length-1,character:parts.at(-1).length};},
    offsetAt(p){return this.text.split('\n').slice(0,p.line).reduce((n,line)=>n+line.length+1,0)+p.character;},
    lineAt(i){return {text:this.text.split('\n')[i]};}
  };
}
const syntax='^(markdown|plaintext)$';
const cyan='#004C50',lavender='#403060';
const settings={
  regexFlags:'gi',
  regexes:{
    // Representative user configuration: two coordinate colours.
    "(\\d+°[ \\t]*\\d+'[ \\t]*\\d+\"[ \\t]*[NS]\\.?)":{regexFlags:'gi',filterLanguageRegex:syntax,dockLabel:'Latitude',decorations:[{backgroundColor:cyan,color:'#80FFFF',fontWeight:'bold'}]},
    "(\\d+°[ \\t]*\\d+'[ \\t]*\\d+\"[ \\t]*[EW]\\.?)":{regexFlags:'gi',filterLanguageRegex:syntax,dockLabel:'Longitude',decorations:[{backgroundColor:lavender,color:'#D8BFFF',fontWeight:'bold'}]},
    '(wliere|tliere)':{dockLabel:'Common OCR character substitutions',regexFlags:'gi',filterLanguageRegex:syntax,decorations:[{backgroundColor:'#700000',color:'#fff'}]},
    '/(abc)(DEF)?/g':[{backgroundColor:'#700000'},{color:'Blue'}],
    '(unused)':{enabled:false,decorations:[{backgroundColor:'orange'}]},
    '(filter)':{filterFileRegex:'\\.txt$',decorations:[{backgroundColor:'yellow'}]},
    '(theme)':{filterThemeRegex:'Dark',decorations:[{backgroundColor:'green',dark:{backgroundColor:'pink'}}]},
    '(dynamic)':[{backgroundColor:'$1',color:'white'}],
    '([':[{backgroundColor:'lime'}]
  }
};
const d=doc('a.md','28° 2\' 40" S., 152° 24\' 20" E.\nwliere tliere abc\nabcDEF\nabcDEF abc\nfilter theme dynamic');
const other=doc('b.txt','wliere\nfilter','plaintext');
const wrong=doc('c.json','28° 2\' 40" S.\nwliere','json');
const configByDoc=new Map();
const registered=new Map(),docs=[d,other,wrong];
const editor={document:d,setDecorations(){},selection:{start:{line:0,character:0},end:{line:0,character:0},isEmpty:true}};
const noEvent=()=>({dispose(){}});
const vscode={
  Range,Position:class{constructor(line,character){Object.assign(this,{line,character});}},Selection:Range,Uri:{parse:value=>({toString:()=>value})},TextEditorRevealType:{InCenterIfOutsideViewport:1},
  CancellationTokenSource:class{constructor(){this.token={isCancellationRequested:false};}cancel(){this.token.isCancellationRequested=true;}dispose(){}},
  window:{
    activeTextEditor:editor,visibleTextEditors:[editor],
    activeColorTheme:{kind:2},
    tabGroups:{all:[{tabs:docs.map(d=>({input:{uri:d.uri}}))}],onDidChangeTabs:noEvent},
    registerWebviewViewProvider:(id,p)=>{registered.set(id,p);return noEvent();},
    createTextEditorDecorationType:noEvent,onDidChangeActiveTextEditor:noEvent,onDidChangeActiveColorTheme:noEvent,
    showErrorMessage(message){this.error=message;},showWarningMessage(message){this.warning=message;},
    async showTextDocument(document){return {document,revealRange(range){vscode.window.revealed=range;}};}
  },
  workspace:{
    textDocuments:docs,
    getConfiguration(section,scope){
      return {get:(k,fallback)=>section==='workbench'?(k==='colorTheme'?'Dark Modern':fallback):(configByDoc.get(scope)||settings)[k]??fallback};
    },
    openTextDocument:async u=>docs.find(d=>d.uri.toString()===u.toString()),
    asRelativePath:u=>u.toString(),
    onDidChangeConfiguration:noEvent,onDidOpenTextDocument:noEvent,onDidChangeTextDocument:noEvent,onDidCloseTextDocument:noEvent
  },
  commands:{registerCommand:noEvent,executeCommand:async()=>{}}
};
function view(){
  return {visible:true,show(){},onDidDispose:noEvent,onDidChangeVisibility:noEvent,webview:{
    messages:[],postMessage(msg){this.messages.push(msg);return Promise.resolve(true);},
    onDidReceiveMessage(handler){this.receive=handler;}
  }};
}
(async()=>{
  assert.equal(colourKey('#ABC'),'#aabbcc');
  assert.equal(colourKey('Blue'),'blue');
  assert.equal(colourKey('theme.badge.background'),'theme.badge.background');
  assert.equal(colourKey('url(https://example.com)'),null);
  assert.equal(colourKey('red;display:none'),null);
  assert.equal(colourKey('$1'),null);
  assert.match(colourLabel('#004c50'),/^Cyan/);
  const colours=palette(vscode,[d]);
  const keys=colours.colours.map(c=>c.key);
  assert.deepEqual(keys,['#004c50','#403060','#700000','blue','pink']);
  assert.equal(colours.skipped,2); // invalid regex and dynamic background
  assert.equal(keys.includes('#ffffff'),false); // background preferred
  assert.deepEqual(colours.colours.find(c=>c.key==='#004c50'),{key:'#004c50',label:'Latitude',named:true});
  assert.deepEqual(colours.colours.find(c=>c.key==='#403060'),{key:'#403060',label:'Longitude',named:true});
  assert.equal(colours.colours.find(c=>c.key==='#700000').label,'Common OCR character substitutions');
  assert.deepEqual(colours.colours.find(c=>c.key==='blue'),{key:'blue',label:'blue',named:false});
  assert.equal(queryLabel(['#004c50','missing'],colours.colours),'Highlight colours: Latitude, missing');
  // Same-colour rules remain one checkbox. Unlabelled rules share the
  // named colour; distinct configured labels are both shown.
  const labelDoc=doc('labels.md','one two three four five');
  configByDoc.set(labelDoc,{regexes:{
    '(one)':{dockLabel:'  Group A  ',decorations:[{backgroundColor:'#abc'}]},
    '(two)':{dockLabel:'Group A',decorations:[{backgroundColor:'#AABBCC'}]},
    '(three)':{dockLabel:'Group B',decorations:[{backgroundColor:'#aabbcc'}]},
    '(four)':{dockLabel:'  ',decorations:[{backgroundColor:'#aabbcc'}]},
    '(five)':{dockLabel:123,decorations:[{color:'green'}]}
  }});
  const merged=palette(vscode,[labelDoc]);
  assert.deepEqual(merged.colours,[{key:'#aabbcc',label:'Group A / Group B',named:true},{key:'green',label:'green',named:false}]);
  assert.equal((await scan(vscode,labelDoc,['#aabbcc'])).items.length,4);
  assert.equal(merged.skipped,0);
  configByDoc.delete(labelDoc);
  assert.equal(palette(vscode,[d,other]).colours.some(c=>c.key==='yellow'),true);
  assert.equal(palette(vscode,[wrong]).colours.some(c=>c.key==='#004c50'),false);
  configByDoc.set(other,{...settings,enabled:false});
  assert.deepEqual(rulesFor(vscode,other).rules,[]);
  configByDoc.delete(other);
  const a=await scan(vscode,d,['#004c50','#403060']);
  assert.equal(a.items.length,2);
  assert.equal(a.items[0].range.start.line,0);
  assert.equal(d.text.slice(a.items[0].start,a.items[0].end),'28° 2\' 40" S.');
  const blue=await scan(vscode,d,['blue']);
  assert.equal(blue.items.length,2); // optional second group not present in "abc"
  assert.deepEqual(blue.items.map(m=>m.range.start.line),[2,3]);
  const red=await scan(vscode,d,['#700000']);
  assert.deepEqual(red.items.map(m=>m.range.start.line),[1,1,1,2,3,3]);
  const selected=await scan(vscode,d,['#700000'],new Range({line:2,character:0},{line:3,character:0}));
  assert.deepEqual(selected.items.map(m=>m.range.start.line),[2]);
  assert.equal((await scan(vscode,d,['#700000'],null,()=>true)).cancelled,true);
  // Respect file/language-specific settings and theme overrides.
  vscode.window.activeColorTheme.kind=1;
  assert.ok(palette(vscode,[d]).colours.some(c=>c.key==='green'));
  vscode.window.activeColorTheme.kind=2;

  const load=Module._load;
  try{Module._load=function(id,...args){return id==='vscode'?vscode:load.call(this,id,...args);};require('../extension').activate({subscriptions:[],globalState:{get:(_k,v)=>v,update:async()=>{}}});}
  finally{Module._load=load;}
  const provider=registered.get('findReplaceDock.panel');
  const results=registered.get('findReplaceDock.results');
  const dock=view(),resultView=view();
  provider.resolveWebviewView(dock);results.resolveWebviewView(resultView);
  await dock.webview.receive({type:'ready',scope:'current'});
  assert.deepEqual(dock.webview.messages.find(m=>m.type==='highlightPalette').colours.map(c=>c.key),keys);
  await dock.webview.receive({type:'action',action:'listHighlights',state:{scope:'current',colours:['#700000','blue']}});
  assert.deepEqual(results.items.map(r=>r.line),[1,2,3]); // full line once, document order
  assert.equal(results.items[0].text,'wliere tliere abc');
  assert.match(results.query,/Highlight colours: Common OCR character substitutions, blue/);
  await resultView.webview.receive({type:'navigate',index:0});
  assert.equal(vscode.window.revealed.start.line,1);
  assert.match(dock.webview.messages.at(-1).text,/3 matching lines listed/);
  assert.equal(provider.busy,false);
  assert.equal(provider.progressJob,null);
  // Correct a line without rebuilding the colour snapshot. Every saved
  // item remains clickable, including the already corrected one.
  const captured=results.items, capturedSource=results.source;
  d.text=d.text.replace('wliere tliere abc','where there');d.version++;
  results.publish();
  assert.equal(resultView.webview.messages.at(-1).rows[0].stale,true);
  await resultView.webview.receive({type:'navigate',index:0});
  assert.equal(vscode.window.revealed.start.line,1);
  await resultView.webview.receive({type:'navigate',index:1});
  assert.equal(vscode.window.revealed.start.line,2);
  assert.equal(vscode.window.warning,undefined);
  assert.equal(results.items,captured);
  assert.equal(results.source,capturedSource);
  assert.equal(results.items[0].text,'wliere tliere abc');
  // If lines are deleted, navigating clamps to the last remaining line.
  d.text='nothing\nabcDEF';d.version++;
  await resultView.webview.receive({type:'navigate',index:2});
  assert.equal(vscode.window.revealed.start.line,1);
  assert.equal(vscode.window.revealed.start.character,0);
  // Explicit Refresh still uses captured colour keys and current text/settings.
  await resultView.webview.receive({type:'refresh'});
  assert.deepEqual(results.items.map(r=>r.line),[1]);
  assert.equal(results.items[0].version,d.version);
  // Renaming the rule requires no separate mapping or rescan of settings
  // files; a manual results refresh uses the new display label.
  configByDoc.set(d,{...settings,regexes:{...settings.regexes,'(wliere|tliere)':{...settings.regexes['(wliere|tliere)'],dockLabel:'OCR substitutions'}}});
  await resultView.webview.receive({type:'refresh'});
  assert.match(results.query,/Highlight colours: OCR substitutions, blue/);
  assert.equal(results.items.length,1);
  configByDoc.delete(d);

  configByDoc.set(d,{regexes:{'(abcDEF)':[ {backgroundColor:'orange'} ]}});
  await resultView.webview.receive({type:'refresh'});
  assert.equal(results.items.length,0);
  configByDoc.delete(d);
  // Selection scope is validated and cannot silently become whole-file.
  editor.selection={start:{line:1,character:3},end:{line:1,character:6},isEmpty:false};
  provider.anchor.clear();
  await dock.webview.receive({type:'action',action:'listHighlights',state:{scope:'selection',colours:['blue']}});
  assert.equal(results.items.length,1);
  d.version++;
  await resultView.webview.receive({type:'refresh'});
  assert.match(vscode.window.error,/Selected text changed/);
  // All open files includes background files; ignored languages do not match.
  await dock.webview.receive({type:'action',action:'listHighlights',state:{scope:'open',colours:['#700000','yellow']}});
  assert.deepEqual(results.items.map(r=>[r.uri,r.line]),[['a.md',1],['b.txt',0],['b.txt',1]]);
  // Malicious/unavailable selection cannot inject regex into the host.
  const snapshot=results.source;
  await dock.webview.receive({type:'action',action:'listHighlights',state:{scope:'current',colours:['red;display:none']}});
  assert.match(dock.webview.messages.at(-1).text,/Select at least one valid/);
  assert.equal(results.source,snapshot);
  // Ordinary List Lines uses the same read-only snapshot navigation.
  d.text='header\nxx abc\nother abc';d.version++;
  await dock.webview.receive({type:'action',action:'listLines',state:{find:'abc',replace:'',regex:false,whole:false,case:true,highlight:false,scope:'current'}});
  assert.deepEqual(results.items.map(r=>r.line),[1,2]);
  const ordinary=results.items;
  d.text='header\nx';d.version++;
  await resultView.webview.receive({type:'navigate',index:0});
  assert.equal(vscode.window.revealed.start.line,1);
  assert.equal(vscode.window.revealed.start.character,1); // saved column clamped
  await resultView.webview.receive({type:'navigate',index:1});
  assert.equal(vscode.window.revealed.start.line,1); // deleted line clamped
  assert.equal(vscode.window.revealed.start.character,1);
  assert.equal(results.items,ordinary);
  await resultView.webview.receive({type:'refresh'});
  assert.equal(results.items.length,0);
  await resultView.webview.receive({type:'clear'});
  assert.equal(results.items.length,0);
  assert.equal(results.source,null);
  console.log('Highlight and ordinary List Lines: scope, snapshot, navigation after edits, deduplication and refresh tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
