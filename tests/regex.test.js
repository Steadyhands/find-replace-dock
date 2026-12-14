'use strict';
const assert=require('node:assert/strict');
const engine=require('../regex');
const defaults={find:'',replace:'',regex:true,case:true,whole:false,highlight:false};
function search(find,text,options={}) {return [...text.matchAll(engine.makeRegex({...defaults,find,...options}))].map(m=>m[0]);}
assert.deepEqual(search('^([a-z])','Mount Gower\nmay wade'),['m']);
assert.deepEqual(search('feet\\.$','3 feet.\n4 feet.\nnot feet'),['feet.','feet.']);
assert.deepEqual(search('(a)(b)','ab'),['ab']);
assert.equal(engine.replacement({...defaults,find:'(a)(b)',replace:'$2$1'},/(a)(b)/.exec('ab')),'ba');
assert.deepEqual(search('½','1½ miles'),['½']);
assert.deepEqual(search('a','A\na',{case:false}),['A','a']);
assert.deepEqual(search('cat','cats cat',{whole:true}),['cat']);
assert.deepEqual(search('a+b','a+b aaab',{regex:false}),['a+b']);
assert.throws(()=>engine.makeRegex({...defaults,find:'['}),SyntaxError);
assert.throws(()=>engine.makeRegex({...defaults,find:'a'.repeat(20001)}),/limit/);
let r=engine.makeRegex({...defaults,find:'(?=a)'}),text='aa',hits=0,m;
while((m=r.exec(text))!==null){hits++;if(!m[0].length&&!engine.advanceEmpty(r,text))break;}
assert.equal(hits,2);
console.log('11 regex regression assertions passed');
function replace(find,replace,text,options={},eol='\n') {
 const state={...defaults,find,replace,...options};
 return engine.replacement(state,engine.makeRegex(state).exec(text),eol);
}
assert.equal(replace('x',String.raw`\n\n`,'x'),'\n\n');
assert.equal(replace('x',String.raw`\n\n`,'x',{},'\r\n'),'\r\n\r\n');
assert.equal(replace('(a)(b)',String.raw`$1\n\n$2`,'ab'),'a\n\nb');
assert.equal(replace('x',String.raw`\t\\\\n`,'x'),'\t\\\\n');
assert.equal(replace('x',String.raw`\\n`,'x'),'\\n');
assert.equal(replace('x',String.raw`\n$0`,'x',{regex:false}),String.raw`\n$0`);
assert.equal(replace('(?<=a)(b)(?=c)','$0-$1','abc'),'b-b');
assert.equal(replace('^(b)$','$1','a\nb\nc'),'b');
assert.equal(replace('(a)?(b)','$1$2','b'),'b');
assert.equal(replace('(a)','$12 $$ $&','a'),'a2 $ a');
assert.equal(replace('(?<word>a)','$<word>','a'),'a');
assert.equal(replace('(abc)(DEF)',String.raw`\u$1-\L$2`,'abcDEF'),'Abc-def');
assert.equal(replace('(abc)',String.raw`\U$1`,'abc'),'ABC');
assert.equal(replace('(ABC)',String.raw`\l$1`,'ABC'),'aBC');
assert.equal(replace('(.*)','$1',String.raw`\n`),String.raw`\n`);
assert.equal(replace('x',String.raw`\q`,'x'),String.raw`\q`);
assert.equal(replace('x','a\nb','x',{regex:false},'\r\n'),'a\r\nb');
console.log('17 replacement regression assertions passed');
