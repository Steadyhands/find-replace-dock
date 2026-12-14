'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../extension.js'),'utf8');
const snippet=source.slice(source.indexOf('  function syncPatternSelection()'),source.indexOf('  function action(a)'));
const pattern={find:'abc',replace:'xyz',hasReplace:true,regex:true,case:false,whole:false};
const fields={patternSelect:{value:'0'},find:{value:'abc'},replace:{value:'xyz'},regex:{checked:true},case:{checked:false},whole:{checked:false}};
let saved=0;
const ctx={patterns:[pattern],$:id=>fields[id],initialised:true,vscode:{setState:()=>saved++},state:()=>({})};
vm.createContext(ctx);vm.runInContext(snippet,ctx);
for(const [id,key,value] of [['find','value','def'],['replace','value','new'],['regex','checked',false],['case','checked',true],['whole','checked',true]]){
 const old=fields[id][key];fields.patternSelect.value='0';fields[id][key]=value;ctx.save();assert.equal(fields.patternSelect.value,'');assert.equal(fields[id][key],value);fields[id][key]=old;
}
fields.patternSelect.value='0';ctx.save();assert.equal(fields.patternSelect.value,'0');assert.equal(saved,6);
assert.match(source,/history\[kind\]\[Number\(list.value\)\];save\(\)/);
assert.match(source,/querySelectorAll\('textarea,input'\)\)el.addEventListener\('input',save\)/);
console.log('Saved-pattern selection tests passed.');
