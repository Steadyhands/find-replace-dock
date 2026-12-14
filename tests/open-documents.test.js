'use strict';
const assert=require('node:assert/strict');
const {openTextUris}=require('../open-documents');
const uri=(name,scheme='file')=>({scheme,toString:()=>scheme+':'+name});
const a=uri('a.md'),b=uri('b.md'),c=uri('c.md'),remote=uri('d.md','vscode-remote');
const mock={window:{tabGroups:{all:[{tabs:[{input:{uri:a}},{input:{uri:b}},{input:{uri:a}},{input:{notebook:c}}]},{tabs:[{input:{uri:c}},{input:{uri:remote}},{input:{original:a,modified:b}}]}]}}};
assert.deepEqual(openTextUris(mock).map(u=>u.toString()),['file:a.md','file:b.md','file:c.md','vscode-remote:d.md']);
console.log('Open-tab enumeration tests passed.');
