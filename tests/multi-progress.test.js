'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const Module = require('node:module');
const {search, SearchJob} = require('../multi');

const state = {
  find:'abc', replace:'XYZ', regex:false, whole:false, case:true,
  highlight:false, scope:'current', multiScope:'open', fileFilter:'**/*'
};
const uri = name => ({
  scheme:'file', path:'/'+name, fsPath:'/'+name, toString:()=> 'file:/'+name
});
function documentFor(u, text) {
  return {
    uri:u, version:1, isClosed:false, eol:1,
    getText:()=>text,
    positionAt:offset=>({line:0,character:offset}),
    lineAt:()=>({text})
  };
}
const a=uri('a.md'), b=uri('b.md'), c=uri('c.md');
function fixture() {
  const docs = new Map([[a.toString(),documentFor(a,'abc abc')],[b.toString(),documentFor(b,'abc')],[c.toString(),documentFor(c,'no match')]]);
  const panels=[], edits=[], registered=new Map(), calls=[];
  const vscode = {
    CancellationTokenSource: class {
      constructor(){this.token={isCancellationRequested:false};}
      cancel(){this.token.isCancellationRequested=true;}
      dispose(){this.disposed=true;}
    },
    RelativePattern: class {constructor(base,pattern){Object.assign(this,{base,pattern});}},
    Uri:{parse:value=>value},
    EndOfLine:{CRLF:2},
    ViewColumn:{Beside:-2},
    Range:class {constructor(start,end){Object.assign(this,{start,end});}},
    WorkspaceEdit:class {replace(...args){edits.push(args);}},
    window:{
      tabGroups:{onDidChangeTabs:()=>({dispose(){}}),all:[{tabs:[{input:{uri:a}},{input:{uri:b}}]},{tabs:[{input:{uri:a}},{input:{uri:c}},{input:{notebook:a}}]}]},
      createWebviewPanel:(...args)=>{
        const panel={args,webview:{messages:[],postMessage(m){this.messages.push(m);},onDidReceiveMessage(fn){this.receive=fn;}}};
        panels.push(panel);return panel;
      },
      createTextEditorDecorationType:()=>({dispose(){}}),
      registerWebviewViewProvider:(id,provider)=>{registered.set(id,provider);return {dispose(){}};},
      onDidChangeActiveTextEditor:()=>({dispose(){}}),onDidChangeActiveColorTheme:()=>({dispose(){}}),visibleTextEditors:[]
    },
    workspace:{
      workspaceFolders:[{uri:uri('folder')}],
      openTextDocument:async u=>{calls.push(u);const doc=docs.get(u.toString());if(!doc)throw Error('Not a text file');return doc;},
      findFiles:async()=>[a,b,c],
      applyEdit:async()=>true,
      onDidChangeTextDocument:()=>({dispose(){}}),
      onDidCloseTextDocument:()=>({dispose(){}}),onDidChangeConfiguration:()=>({dispose(){}}),onDidOpenTextDocument:()=>({dispose(){}}),getConfiguration:()=>({get:(_k,v)=>v}),textDocuments:[...docs.values()]
    },
    commands:{registerCommand:()=>({dispose(){}})}
  };
  return {vscode,docs,panels,edits,registered,calls};
}
async function run(f, options={}, isReplace=false, onProgress=()=>{}) {
  const progress=[], messages=[];
  const job=new SearchJob(f.vscode,1,isReplace,p=>{progress.push(p);onProgress(p);});
  let status;
  try {status=await search(f.vscode,{...state,...options},isReplace,m=>messages.push(m),job);}
  finally {job.dispose();}
  assert.equal(job.source.disposed,true);
  return {status,progress,messages,job};
}
function defer(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
function rowsFromPanel(panel){
  const script=panel.webview.html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
  new vm.Script(script);
  return JSON.parse(script.slice(script.indexOf('rows=')+5,script.indexOf(',isReplace=')));
}
function viewMock(){
  return {visible:true,webview:{
    messages:[],
    postMessage(m){this.messages.push(m);return Promise.resolve(true);},
    onDidReceiveMessage(fn){this.receive=fn;}
  },onDidDispose(fn){this.dispose=fn;},onDidChangeVisibility(fn){this.visibility=fn;}};
}

(async()=>{
  {
    const f=fixture(),r=await run(f);
    assert.equal(r.progress[0].phase,'discovering');
    assert.equal(r.progress[0].total,null);
    assert.equal(r.progress[1].phase,'scanning');
    assert.equal(r.progress[1].total,3); // deduplicated background tabs
    assert.equal(r.progress.at(-1).processed,3);
    assert.equal(r.progress.at(-1).matches,3);
    assert.match(r.status.text,/3 matches in 2 files \(3\/3 files processed/);
    assert.equal(f.panels.length,1);
    assert.equal(f.panels[0].args[2].preserveFocus,true);
    assert.equal(rowsFromPanel(f.panels[0]).length,3);
    assert.deepEqual(f.calls,[a,b,c]);
  }
  {
    const f=fixture(),r=await run(f,{find:'absent'});
    assert.match(r.status.text,/^No matches in scanned files/);
    assert.equal(f.panels.length,0);
    assert.equal(r.progress.at(-1).processed,3);
    assert.equal(r.progress.at(-1).matches,0);
  }
  {
    const f=fixture(),r=await run(f,{fileFilter:'*.txt'});
    assert.match(r.status.text,/No matching files/);
    assert.equal(r.progress.at(-1).total,0);
    assert.equal(f.panels.length,0);
  }
  {
    const f=fixture();
    f.docs.delete(b.toString());
    f.docs.get(c.toString()).isClosed=true;
    const r=await run(f);
    assert.equal(r.progress.at(-1).processed,3);
    assert.equal(r.progress.at(-1).skipped,2);
    assert.match(r.status.text,/2 skipped/);
    assert.match(f.panels[0].webview.html,/2 skipped/);
  }
  {
    const f=fixture();
    f.vscode.workspace.findFiles=async(_include,_exclude,cap,token)=>{
      assert.equal(cap,10000);
      assert.equal(token.isCancellationRequested,false);
      return Array(cap).fill(a);
    };
    const r=await run(f,{multiScope:'workspace'});
    assert.equal(r.progress.at(-1).fileLimit,true);
    assert.match(r.status.text,/file limit reached/);
  }
  {
    const f=fixture();
    f.docs.set(a.toString(),documentFor(a,'abc '.repeat(20001)));
    const r=await run(f);
    assert.equal(r.progress.at(-1).resultLimit,true);
    assert.equal(r.progress.at(-1).matches,20000);
    assert.equal(r.progress.at(-1).processed,1);
    assert.match(r.status.text,/result limit reached/);
    assert.equal(f.calls.length,1);
  }
  {
    // Force a mid-document yield, then edit the document from a queued host
    // callback. Its incomplete snapshot must be discarded, not previewed.
    const f=fixture(), doc=documentFor(a,'abc '.repeat(256));
    const positionAt=doc.positionAt;
    let first=true;
    doc.positionAt=offset=>{
      if(first){
        first=false;
        setImmediate(()=>doc.version++);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);
      }
      return positionAt(offset);
    };
    f.docs.set(a.toString(),doc);
    const r=await run(f,{},true);
    assert.equal(r.progress.at(-1).skipped,1);
    assert.equal(r.progress.at(-1).matches,1);
    assert.equal(rowsFromPanel(f.panels[0])[0].uri,b.toString());
  }
  {
    const f=fixture(), discovery=defer(), started=defer(), progress=[];
    const job=new SearchJob(f.vscode,2,false,p=>progress.push(p));
    f.vscode.workspace.findFiles=async(_include,_exclude,_cap,token)=>{
      assert.equal(token,job.token);started.resolve();await discovery.promise;throw Error('cancelled by API');
    };
    const pending=search(f.vscode,{...state,multiScope:'workspace'},false,()=>{},job);
    await started.promise;
    job.cancel();discovery.resolve();
    const status=await pending;job.dispose();
    assert.equal(progress.at(-1).phase,'cancelling');
    assert.match(status.text,/Search cancelled/);
    assert.equal(f.panels.length,0);assert.equal(f.calls.length,0);
  }
  {
    const f=fixture(), opened=defer(), started=defer(), progress=[];
    const job=new SearchJob(f.vscode,3,true,p=>progress.push(p));
    const open=f.vscode.workspace.openTextDocument;
    f.vscode.workspace.openTextDocument=async u=>{
      if(u===b){started.resolve();await opened.promise;}return open(u);
    };
    const pending=search(f.vscode,state,true,()=>{},job);
    await started.promise;job.cancel();opened.resolve();
    const status=await pending;job.dispose();
    assert.match(status.text,/1\/3 files processed/);
    assert.equal(f.panels.length,0);
    assert.equal(f.edits.length,0);
    assert.equal(f.calls.length,2);
  }
  {
    const f=fixture();
    await run(f,{},true);
    const panel=f.panels[0],rows=rowsFromPanel(panel);
    assert.equal(rows[0].proposed,'XYZ');
    assert.equal(f.edits.length,0); // never applies merely by previewing
    f.docs.get(a.toString()).version++;
    await panel.webview.receive({type:'apply',ids:[0]});
    assert.match(panel.webview.messages.at(-1).text,/source file has changed/);
    assert.equal(f.edits.length,0);
    await panel.webview.receive({type:'apply',ids:[2]});
    assert.equal(f.edits.length,1);
  }
  // Exercise the extension-host message route (including fresh view recovery).
  {
    const f=fixture();
    const originalLoad=Module._load;
    let extension;
    try {
      Module._load=function(id,...args){return id==='vscode'?f.vscode:originalLoad.call(this,id,...args);};
      extension=require('../extension');
    }finally{Module._load=originalLoad;}
    extension.activate({subscriptions:[],globalState:{get:(_k,v)=>v,update:async()=>{}}});
    const provider=f.registered.get('findReplaceDock.panel');
    const view=viewMock();provider.resolveWebviewView(view);
    const script=view.webview.html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
    new vm.Script(script); // compile the actual generated webview, not the JS template
    assert.match(view.webview.html,/<progress id="searchProgressBar"/);
    const started=defer(), opened=defer(), open=f.vscode.workspace.openTextDocument;
    f.vscode.workspace.openTextDocument=async u=>{started.resolve();await opened.promise;return open(u);};
    const pending=view.webview.receive({type:'action',action:'multiFind',state});
    await started.promise;
    const id=provider.progressJob.id;
    view.dispose();
    const newView=viewMock();provider.resolveWebviewView(newView);
    await newView.webview.receive({type:'ready'});
    assert.equal(newView.webview.messages.at(-1).progress.id,id);
    await newView.webview.receive({type:'cancelSearch',id:id+1});
    assert.equal(provider.progressJob.cancelled,false);
    await newView.webview.receive({type:'action',action:'multiFind',state});
    assert.equal(provider.progressJob.id,id);
    await newView.webview.receive({type:'cancelSearch',id});
    assert.equal(provider.progressJob.cancelled,true);
    opened.resolve();await pending;
    assert.equal(provider.busy,false);assert.equal(provider.progressJob,null);
    assert.deepEqual(newView.webview.messages.at(-2),{type:'progress',progress:null});
    assert.match(newView.webview.messages.at(-1).text,/Search cancelled/);
    await newView.webview.receive({type:'action',action:'multiFind',state:{...state,regex:true,find:'['}});
    assert.match(newView.webview.messages.at(-1).text,/Invalid regular expression/);
    assert.equal(provider.busy,false);assert.equal(provider.progressJob,null);
    // An error or cancellation must not prevent the next successful search.
    await newView.webview.receive({type:'action',action:'multiFind',state});
    assert.equal(f.panels.length,1);
    assert.match(newView.webview.messages.at(-1).text,/3 matches/);
  }
  console.log('Multi-file progress, cancellation, preview and view restoration tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
