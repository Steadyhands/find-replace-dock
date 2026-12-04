'use strict';
// Never prefer a remembered editor over a live editor. A fallback must still
// be visible and open; output panels are not search targets.
function usable(editor) {
  return !!editor && !editor.document.isClosed && !['output','log'].includes(editor.document.uri.scheme);
}
function currentEditor(window, remembered) {
  if (usable(window.activeTextEditor)) return window.activeTextEditor;
  return usable(remembered) && window.visibleTextEditors.includes(remembered) ? remembered : undefined;
}
function selectionAnchor(anchors, editor, makeRange) {
  const key=editor.document.uri.toString(), doc=editor.document;
  const old=anchors.get(key);
  if(old && old.document===doc && old.version===doc.version) return old.range;
  if(old) throw Error('Selected text has changed. Select the intended range again and switch to Current file and back.');
  if(editor.selection.isEmpty) throw Error('Select text in the editor before using Selected text.');
  const range=makeRange(editor.selection.start,editor.selection.end);
  anchors.set(key,{document:doc,version:doc.version,range});
  return range;
}
module.exports={usable,currentEditor,selectionAnchor};
