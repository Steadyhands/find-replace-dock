'use strict';
// Enumerate actual open text tabs, not merely editors visible in a split layout.
function openTextUris(vscode) {
  const uris = [], seen = new Set();
  for (const group of vscode.window.tabGroups.all) for (const tab of group.tabs) {
    const input = tab.input;
    // TabInputText and TabInputTextDiff are supported; avoid notebook/custom tabs.
    const candidates = input?.uri ? [input.uri] : input?.original && input?.modified ? [input.modified] : [];
    for (const uri of candidates) {
      if (!['file', 'untitled', 'vscode-remote'].includes(uri.scheme)) continue;
      const id = uri.toString();
      if (!seen.has(id)) {seen.add(id); uris.push(uri);}
    }
  }
  return uris;
}
module.exports = {openTextUris};
