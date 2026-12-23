'use strict';
// Execute the actual generated webview script with a lightweight mock DOM.
// This is a functional event/visibility test; real layout and VS Code theme
// rendering remain manual acceptance tests.
const assert=require('node:assert/strict');
const Module=require('node:module');
const vm=require('node:vm');
const providers=new Map();
const fakeVSCode={
  window:{
    createTextEditorDecorationType:()=>({}),
    onDidChangeActiveTextEditor:()=>({}),onDidChangeActiveColorTheme:()=>({}),tabGroups:{all:[],onDidChangeTabs:()=>({})},
    registerWebviewViewProvider:(id,p)=>{providers.set(id,p);return {};}
  },
  workspace:{onDidChangeTextDocument:()=>({}),onDidCloseTextDocument:()=>({}),onDidChangeConfiguration:()=>({}),onDidOpenTextDocument:()=>({})},
  commands:{registerCommand:()=>({})}
};
const load=Module._load;
try{
  Module._load=function(id,...args){return id==='vscode'?fakeVSCode:load.call(this,id,...args);};
  require('../extension').activate({subscriptions:[],globalState:{get:(_k,v)=>v}});
}finally{Module._load=load;}

const html=providers.get('findReplaceDock.panel').html();
const script=html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
class Element{
  constructor(){
    this.value='';this.checked=false;this.disabled=false;this.dataset={};
    this.attributes={};this.listeners={};this.children=[];
    const classes=new Set();
    this.classList={
      toggle:(c,force)=>{if(force??!classes.has(c))classes.add(c);else classes.delete(c);},
      contains:c=>classes.has(c),add:c=>classes.add(c)
    };
    this.style={setProperty(){}};
  }
  addEventListener(type,fn){this.listeners[type]=fn;}
  setAttribute(k,v){this.attributes[k]=v;}
  removeAttribute(k){delete this.attributes[k];if(k==='value')delete this.value;}
  replaceChildren(){this.children=[];}
  appendChild(node){this.children.push(node);}
  append(...nodes){this.children.push(...nodes);}
  querySelectorAll(selector){return this.children.flatMap(c=>[...(c.type===selector?[c]:[]),...c.querySelectorAll(selector)]);}
  focus(){}
  click(){if(!this.disabled)(this.onclick||this.listeners.click)?.();}
}
const elements=new Map();
function get(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id);}
for(const match of html.matchAll(/id="([^"]+)"/g))get(match[1]);
const radio=(value,checked=false)=>Object.assign(new Element(),{value,checked});
const scope=[radio('current',true),radio('selection'),radio('open')];
const multiScope=[radio('open',true),radio('workspace'),radio('folder')];
const actions=[...html.matchAll(/data-action="([^"]+)"/g)].map(m=>Object.assign(new Element(),{dataset:{action:m[1]}}));
const tabs=new Element(), sent=[], listeners={};
const allFields=['find','replace','whole','case','highlight','regex','fileFilter','inputFontSize','folderPath'].map(get);
const blocked=[...actions,...allFields.filter(x=>x!==get('inputFontSize')),...scope,...multiScope,...['browseFolder','patternSelect','patternSave','patternManage','patternImport','patternExport','findHistory','replaceHistory','findHistoryList','replaceHistoryList'].map(get)];
get('fileFilter').value='**/*';
const document={
  documentElement:new Element(),getElementById:get,createElement:()=>new Element(),
  querySelector:s=>({
    '.tabs':tabs,'input[name=scope]:checked':scope.find(x=>x.checked),
    'input[name=multiScope]:checked':multiScope.find(x=>x.checked)
  })[s],
  querySelectorAll:s=>{
    if(s==='textarea,input')return [...allFields,...scope,...multiScope];
    if(s==='input[name=scope]')return scope;
    if(s==='input[name=multiScope]')return multiScope;
    if(s==='[data-action]')return actions;
    if(s.startsWith('[data-action],'))return blocked;
    throw Error('Unexpected selector: '+s);
  }
};
let saved;
const api={getState:()=>saved,setState:s=>{saved=s;},postMessage:m=>sent.push(JSON.parse(JSON.stringify(m)))};
vm.runInNewContext(script,{document,window:{addEventListener:(type,fn)=>{listeners[type]=fn;}},acquireVsCodeApi:()=>api});
const post=data=>listeners.message({data});
const action=id=>actions.find(x=>x.dataset.action===id);
assert.equal(sent.at(-1).type,'ready');
get('replaceTab').click();
assert.equal(get('replaceSection').classList.contains('hidden'),false);
assert.equal(get('findActions').classList.contains('hidden'),false);
post({type:'patterns',patterns:[{name:'Test',find:'abc',replace:'XYZ',hasReplace:true,regex:true,whole:false,case:false}]});
get('patternSelect').value='0';get('patternSelect').onchange();
assert.equal(get('find').value,'abc');
get('find').value='new';get('find').listeners.input();
assert.equal(get('patternSelect').value,'');
get('patternSelect').value='0';get('patternSelect').onchange();
assert.equal(get('regex').checked,true);
get('multiFindTab').click();action('multiFind').click();
assert.equal(sent.at(-1).action,'multiFind');

const p={id:7,isReplace:false,phase:'discovering',total:null,processed:0,matches:0,skipped:0,fileLimit:false,resultLimit:false,elapsed:1};
post({type:'progress',progress:p});
assert.equal(get('searchProgress').classList.contains('hidden'),false);
assert.equal(get('status').classList.contains('hidden'),true);
assert.equal(get('searchProgressBar').value,undefined);
assert.equal(action('multiFind').disabled,true);
post({type:'progress',progress:{...p,phase:'scanning',total:60,processed:24,matches:42,elapsed:4,skipped:1}});
assert.match(get('progressCounts').textContent,/40% · 24\/60 files · 42 matches · 4s/);
assert.equal(get('searchProgressBar').value,24);
assert.equal(get('searchProgressBar').max,60);
assert.match(get('progressWarning').textContent,/1 skipped/);
get('replaceTab').click();
assert.equal(get('searchProgress').classList.contains('hidden'),false);
assert.equal(action('replaceOnce').disabled,true);
const posted=sent.length;
get('find').listeners.keydown({key:'Enter',preventDefault(){}});
assert.equal(sent.length,posted); // Enter cannot start a conflicting search
get('cancelSearch').click();
assert.deepEqual(sent.at(-1),{type:'cancelSearch',id:7});
post({type:'progress',progress:{...p,phase:'cancelling'}});
assert.equal(get('cancelSearch').disabled,true);
post({type:'progress',progress:null});
post({type:'status',text:'Search cancelled.'});
assert.equal(get('searchProgress').classList.contains('hidden'),true);
assert.equal(get('status').textContent,'Search cancelled.');
assert.equal(action('replaceOnce').disabled,false);
get('multiReplaceTab').click();
post({type:'progress',progress:{...p,isReplace:true,phase:'scanning',total:4,processed:2,matches:8}});
assert.match(get('progressPhase').textContent,/Preparing replacement preview/);
post({type:'progress',progress:null});
post({type:'status',text:'No matches in scanned files.'});
assert.equal(get('status').classList.contains('zero-matches'),true);
// New section is common to Find and Replace; it does not consume tab space.
get('findTab').click();
assert.equal(get('highlightFilter').classList.contains('hidden'),false);
get('highlightFilter').open=true;get('highlightFilter').listeners.toggle();
assert.equal(saved.highlightExpanded,true);
post({type:'highlightPalette',colours:[{key:'#004c50',label:'Cyan #004C50'},{key:'theme.badge.background',label:'theme.badge.background'}],skipped:0});
const labels=get('highlightColours').children;
assert.equal(labels.length,2);
assert.equal(labels[0].children[1].style.backgroundColor,'#004c50');
assert.equal(labels[1].children[1].style.backgroundColor,'var(--vscode-badge-background)');
assert.equal(get('listHighlights').disabled,true);
labels[0].children[0].checked=true;labels[0].children[0].listeners.change();
labels[1].children[0].checked=true;labels[1].children[0].listeners.change();
assert.equal(get('listHighlights').disabled,false);
get('find').value='';get('listHighlights').click();
assert.deepEqual(sent.at(-1),{type:'action',action:'listHighlights',state:{scope:'current',colours:['#004c50','theme.badge.background']}});
assert.equal(get('find').value,'');
assert.deepEqual(JSON.parse(JSON.stringify(saved.highlightColours)),['#004c50','theme.badge.background']);
get('replaceTab').click();
assert.equal(get('highlightFilter').classList.contains('hidden'),false);
get('multiFindTab').click();
assert.equal(get('highlightFilter').classList.contains('hidden'),true);
get('findTab').click();
post({type:'progress',progress:{...p,kind:'highlight',phase:'scanning',total:1}});
assert.equal(get('listHighlights').disabled,true);
assert.match(get('progressPhase').textContent,/Listing highlighted lines/);
post({type:'progress',progress:null});
assert.equal(get('listHighlights').disabled,false);
post({type:'highlightPalette',colours:[],skipped:1});
assert.equal(get('listHighlights').disabled,true);
assert.match(get('highlightHint').textContent,/No static Highlight colours/);
post({type:'highlightPalette',colours:[{key:'#004c50',label:'Cyan #004C50'}],skipped:0});
assert.equal(get('highlightColours').children[0].children[0].checked,true);
// A configured label replaces the hue/hex in visible text but preserves
// exact colour identity, tooltip, aria label, selection and full-width layout.
post({type:'highlightPalette',colours:[{key:'#004c50',label:'Latitude',named:true},{key:'#403060',label:'Purple #403060',named:false}],skipped:0});
const namedRow=get('highlightColours').children[0];
assert.equal(namedRow.children[2].textContent,'Latitude');
assert.equal(namedRow.title,'Latitude — #004C50');
assert.equal(namedRow.children[0].attributes['aria-label'],'Latitude — #004C50');
assert.equal(namedRow.children[0].checked,true);
assert.equal(get('highlightColours').classList.contains('named'),true);
assert.equal(get('highlightColours').children[1].children[2].textContent,'Purple #403060');
get('listHighlights').click();
assert.deepEqual(sent.at(-1).state.colours,['#004c50']);
post({type:'highlightPalette',colours:[{key:'#004c50',label:'Cyan #004C50',named:false}],skipped:0});
assert.equal(get('highlightColours').classList.contains('named'),false);

// Exercise the actual Find Results script with a changed-source snapshot.
// Its buttons must not become disabled or faded, and the click must navigate.
const resultsHtml=providers.get('findReplaceDock.results').html();
const resultsScript=resultsHtml.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
const resultElements=new Map(), resultSent=[], resultListeners={};
const resultElement=id=>{
  if(!resultElements.has(id))resultElements.set(id,new Element());
  return resultElements.get(id);
};
vm.runInNewContext(resultsScript,{
  document:{getElementById:resultElement,createElement:()=>new Element()},
  window:{addEventListener:(type,fn)=>{resultListeners[type]=fn;}},
  acquireVsCodeApi:()=>({postMessage:m=>resultSent.push(JSON.parse(JSON.stringify(m)))})
});
resultListeners.message({data:{type:'results',query:'Highlight colours: Red',rows:[
  {index:0,line:12,uri:'a.md',filename:'a.md',text:'Suspect OCR line',stale:true},
  {index:1,line:18,uri:'a.md',filename:'a.md',text:'Another line',stale:true}
]}});
assert.match(resultElement('summary').textContent,/source changed/);
assert.equal(resultElement('list').children.length,2);
const staleButton=resultElement('list').children[0];
assert.equal(staleButton.className,'result');
assert.equal(staleButton.disabled,false);
assert.match(staleButton.title,/Open saved location/);
staleButton.click();
assert.deepEqual(resultSent.at(-1),{type:'navigate',index:0});
console.log('Generated webview progress, colour selection and snapshot navigation tests passed.');
