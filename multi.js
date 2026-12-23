'use strict';
const crypto = require('crypto');
const engine = require('./regex');
const MAX_FILES = 10000, MAX_RESULTS = 20000;
const UPDATE_INTERVAL = 250;
const yieldToHost = () => new Promise(resolve => setImmediate(resolve));

/**
 * One job owns its cancellation token and progress snapshot. The provider
 * retains this object, not the webview, so hiding the Dock cannot lose a job.
 * Progress contains counts only (never paths, expressions or document text).
 */
class SearchJob {
  constructor(vscode, id, isReplace, publish) {
    this.id = id;
    this.publish = publish;
    this.source = new vscode.CancellationTokenSource();
    this.started = Date.now();
    this.lastUpdate = -Infinity;
    this.state = {
      id, isReplace, phase: 'discovering', total: null, processed: 0,
      matches: 0, skipped: 0, fileLimit: false, resultLimit: false
    };
    // Keep elapsed time visible even while an asynchronous file read is pending.
    this.timer = setInterval(() => this.report(), 1000);
    this.report({}, true);
  }
  get token() { return this.source.token; }
  get cancelled() { return this.token.isCancellationRequested; }
  snapshot() {
    return {...this.state, elapsed: Math.floor((Date.now() - this.started) / 1000)};
  }
  report(patch = {}, force = false) {
    Object.assign(this.state, patch);
    const now = Date.now();
    if (force || now - this.lastUpdate >= UPDATE_INTERVAL) {
      this.lastUpdate = now;
      this.publish(this.snapshot());
    }
  }
  cancel() {
    if (this.cancelled) return;
    this.source.cancel();
    this.report({phase: 'cancelling'}, true);
  }
  dispose() {
    clearInterval(this.timer);
    this.source.dispose();
  }
}

function globMatch(file, pattern) {
  const patterns = pattern.split(',').map(x => x.trim()).filter(Boolean);
  if (!patterns.length || patterns.includes('**/*')) return true;
  return patterns.some(p => {
    if (p.startsWith('**/')) p = p.slice(3);
    if (p.startsWith('*.')) return file.toLowerCase().endsWith(p.slice(1).toLowerCase());
    return file.toLowerCase().endsWith(p.toLowerCase());
  });
}

/** Discover candidates before reporting a determinate file count.
 * The workspace enumeration API accepts the job's cancellation token.
 * Exactly reaching the existing per-folder cap is conservatively reported
 * as a limit, because additional files may have been omitted.
 */
async function documents(vscode, s, job) {
  const uris = [];
  let fileLimit = false;
  if (s.multiScope === 'open') {
    for (const tab of vscode.window.tabGroups.all.flatMap(g => g.tabs)) {
      const uri = tab.input?.uri;
      if (uri?.scheme === 'file' || uri?.scheme === 'untitled') uris.push(uri);
    }
  } else {
    if (s.multiScope === 'folder' && !s.folderUri) throw Error('Select a folder first.');
    const folder = s.multiScope === 'folder' ? vscode.Uri.parse(s.folderUri) : null;
    const folders = folder ? [folder] : (vscode.workspace.workspaceFolders || []).map(f => f.uri);
    if (!folders.length) throw Error('Open a workspace or choose a folder.');
    for (const f of folders) {
      if (job.cancelled) break;
      const rel = new vscode.RelativePattern(f, s.fileFilter.trim() || '**/*');
      const found = await vscode.workspace.findFiles(rel, '**/{node_modules,.git}/**', MAX_FILES, job.token);
      if (found.length >= MAX_FILES) fileLimit = true;
      uris.push(...found);
    }
  }
  const seen = new Set();
  return {
    fileLimit,
    uris: uris.filter(u => {
      const key = u.toString();
      if (seen.has(key)) return false;
      seen.add(key);
      return s.multiScope !== 'open' || globMatch(u.path, s.fileFilter || '**/*');
    })
  };
}

/**
 * Scan a single immutable text snapshot. Yield between batches of regex
 * matches to let the host handle UI/cancel messages. A single regex.exec
 * remains synchronous and cannot be interrupted by a cancellation token.
 * If a document changes during a yield, discard the whole file's rows.
 */
async function scanDocument(vscode, doc, uri, s, re, isReplace, remaining, job) {
  const version = doc.version;
  const text = doc.getText();
  const matches = [];
  let m, steps = 0, lastYield = Date.now();
  re.lastIndex = 0;
  while ((m = re.exec(text)) !== null) {
    if (++steps % 128 === 0 && Date.now() - lastYield >= 40) {
      await yieldToHost();
      lastYield = Date.now();
      if (job.cancelled) return null;
      if (doc.isClosed || doc.version !== version) return null;
    }
    if (!m[0].length) {
      if (!engine.advanceEmpty(re, text)) break;
      continue;
    }
    const st = doc.positionAt(m.index);
    matches.push({
      uri: uri.toString(), path: uri.fsPath || uri.toString(),
      line: st.line + 1, column: st.character + 1,
      start: m.index, end: m.index + m[0].length, original: m[0],
      proposed: isReplace ? engine.replacement(s, m, doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n') : '',
      context: doc.lineAt(st.line).text.slice(0, 350), version
    });
    if (matches.length >= remaining) break;
  }
  return matches;
}

/** A cancelled search never opens a partial results or replacement preview. */
function cancelStatus(job) {
  const {processed, total, elapsed} = job.snapshot();
  const detail = total === null ? '' : ' (' + processed + '/' + total + ' files processed)';
  return {type:'status', text:'Search cancelled' + detail + ' after ' + elapsed + 's. No new results or replacements.'};
}

function limitDetails(state) {
  const details = [];
  if (state.skipped) details.push(state.skipped + ' skipped (unreadable, closed or changed during search)');
  if (state.fileLimit) details.push('file limit reached (10,000 per folder)');
  if (state.resultLimit) details.push('result limit reached (20,000)');
  return details.length ? '; ' + details.join('; ') : '';
}

/**
 * Search or preview using the exact submitted search state. Files are
 * processed sequentially; the denominator is the deduplicated candidate
 * list, and skipped files count as processed but not as scanned.
 */
async function search(vscode, s, isReplace, send, job) {
  let re;
  try { re = engine.makeRegex(s); }
  catch (e) { throw Error('Invalid regular expression: ' + e.message); }
  if (!re) return {type:'status', text:'Enter text to find.'};
  // Ensure the discovery indicator can render even for a fast open-tab search.
  await yieldToHost();
  if (job.cancelled) return cancelStatus(job);
  let discovered;
  try { discovered = await documents(vscode, s, job); }
  catch (e) {
    if (job.cancelled) return cancelStatus(job);
    throw e;
  }
  if (job.cancelled) return cancelStatus(job);
  const {uris, fileLimit} = discovered;
  const rows = [], snapshots = new Map();
  let processed = 0, skipped = 0, resultLimit = false;
  job.report({phase:'scanning', total:uris.length, fileLimit}, true);
  for (const uri of uris) {
    // Even when openTextDocument resolves immediately from cache, allow
    // queued messages and editor operations to run between files.
    await yieldToHost();
    if (job.cancelled) return cancelStatus(job);
    let doc;
    try { doc = await vscode.workspace.openTextDocument(uri); }
    catch { /* Unreadable or unsupported candidate: count it as skipped. */ }
    if (job.cancelled) return cancelStatus(job);
    const matches = doc && !doc.isClosed
      ? await scanDocument(vscode, doc, uri, s, re, isReplace, MAX_RESULTS - rows.length, job)
      : null;
    if (job.cancelled) return cancelStatus(job);
    if (!matches) skipped++;
    else if (matches.length) {
      for (const row of matches) {
        row.id = rows.length;
        rows.push(row);
      }
      snapshots.set(uri.toString(), {doc, version:matches[0].version});
      resultLimit = rows.length >= MAX_RESULTS;
    }
    processed++;
    job.report({processed, matches:rows.length, skipped, resultLimit}, resultLimit);
    if (resultLimit) break;
  }
  // Last cancellation checkpoint before presenting results. No asynchronous
  // work occurs between this check and creation of the snapshot panel.
  await yieldToHost();
  if (job.cancelled) return cancelStatus(job);
  job.report({phase:'scanning', processed, matches:rows.length, skipped, resultLimit}, true);
  const details = limitDetails(job.state);
  const scope = processed + '/' + uris.length + ' files processed';
  const elapsed = job.snapshot().elapsed + 's';
  if (!rows.length) {
    const text = !uris.length
      ? 'No matching files to search (' + elapsed + ').'
      : 'No matches in scanned files (' + scope + ', ' + elapsed + details + ').';
    return {type:'status', text};
  }
  const panel = vscode.window.createWebviewPanel(
    'findReplaceDock.results', isReplace ? 'Replace in Files — Preview' : 'Find in Files — Results',
    {viewColumn:vscode.ViewColumn.Beside, preserveFocus:true},
    {enableScripts:true, retainContextWhenHidden:true}
  );
  panel.webview.html = html(rows, isReplace, details);
  let applied = false;
 panel.webview.onDidReceiveMessage(async msg=>{if(!msg||typeof msg!=='object'||Array.isArray(msg))return;
 if(msg.type==='go'){if(!Number.isInteger(msg.id)||msg.id<0||msg.id>=rows.length)return;const row=rows[msg.id];if(!row)return;const doc=await vscode.workspace.openTextDocument(vscode.Uri.parse(row.uri));const ed=await vscode.window.showTextDocument(doc,{preview:false});const range=new vscode.Range(doc.positionAt(row.start),doc.positionAt(row.end));ed.selection=new vscode.Selection(range.start,range.end);ed.revealRange(range,vscode.TextEditorRevealType.InCenterIfOutsideViewport);return;}
 if(msg.type==='apply'&&isReplace){if(applied){panel.webview.postMessage({type:'status',text:'This preview has already been applied.'});return;}
 if(!Array.isArray(msg.ids)||msg.ids.length>rows.length||!msg.ids.every(id=>Number.isInteger(id)&&id>=0&&id<rows.length))return;
 const selected=new Set(msg.ids);const chosen=rows.filter(r=>selected.has(r.id));if(!chosen.length){panel.webview.postMessage({type:'status',text:'No replacements selected.'});return;}const edit=new vscode.WorkspaceEdit();for(const row of chosen){const snap=snapshots.get(row.uri);if(!snap||snap.doc.version!==row.version){panel.webview.postMessage({type:'status',text:'A source file has changed. Run the search again before replacing.'});return;}edit.replace(vscode.Uri.parse(row.uri),new vscode.Range(snap.doc.positionAt(row.start),snap.doc.positionAt(row.end)),row.proposed);}const ok=await vscode.workspace.applyEdit(edit);if(ok)applied=true;panel.webview.postMessage({type:'applied',ok,count:chosen.length});send({type:'status',text:ok?chosen.length+' replacements applied.':'Could not apply replacements.'});}
 });
  return {type:'status', text:rows.length+' matches in '+snapshots.size+' files ('+scope+', '+elapsed+details+').'};
}
function html(rows,isReplace,details){const nonce=crypto.randomBytes(16).toString('base64');const data=JSON.stringify(rows).replace(/</g,'\\u003c');return `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; img-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><style nonce="${nonce}">body{font:var(--vscode-font-size) var(--vscode-font-family);color:var(--vscode-foreground);padding:14px}button{cursor:pointer;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;padding:6px 10px}button:disabled{opacity:.5}header{position:sticky;top:0;background:var(--vscode-editor-background);padding:8px 0;border-bottom:1px solid var(--vscode-panel-border)}.row{border-bottom:1px solid var(--vscode-panel-border);padding:9px 2px;overflow-wrap:anywhere}.path{font-size:12px;color:var(--vscode-descriptionForeground)}.jump{cursor:pointer;text-decoration:underline;color:var(--vscode-textLink-foreground)}.before,.after{white-space:pre-wrap;font-family:var(--vscode-editor-font-family,monospace);margin:4px 0}.after{color:var(--vscode-testing-iconPassed, #4c9)}.context{color:var(--vscode-descriptionForeground);white-space:pre-wrap}label{display:flex;gap:8px;align-items:start}#status{margin:8px 0}</style></head><body><header><strong>${isReplace?'Preview Replacements':'Find in Files'}</strong> — ${rows.length} matches${details?' ('+details.slice(2)+')':''}<div id="status"></div>${isReplace?'<label><input type="checkbox" id="all" checked> Select all</label><button id="apply">Apply Selected Replacements</button>':''}</header><main id="results"></main><script nonce="${nonce}">const vscode=acquireVsCodeApi(),rows=${data},isReplace=${isReplace};const root=document.getElementById('results');for(const r of rows){const item=document.createElement('div');item.className='row';const label=document.createElement('label');if(isReplace){const check=document.createElement('input');check.type='checkbox';check.checked=true;check.dataset.id=r.id;label.appendChild(check);}const content=document.createElement('div');const link=document.createElement('a');link.className='jump';link.textContent=r.path+':'+r.line+':'+r.column;link.addEventListener('click',()=>vscode.postMessage({type:'go',id:r.id}));content.appendChild(link);const ctx=document.createElement('div');ctx.className='context';ctx.textContent=r.context;content.appendChild(ctx);if(isReplace){for(const [kind,val] of [['before',r.original],['after',r.proposed]]){const div=document.createElement('div');div.className=kind;div.textContent=(kind==='before'?'− ':'+ ')+val;content.appendChild(div);}}label.appendChild(content);item.appendChild(label);root.appendChild(item);}if(isReplace){document.getElementById('all').onchange=e=>document.querySelectorAll('input[data-id]').forEach(x=>x.checked=e.target.checked);document.getElementById('apply').onclick=()=>{const ids=[...document.querySelectorAll('input[data-id]:checked')].map(x=>Number(x.dataset.id));vscode.postMessage({type:'apply',ids});};}window.addEventListener('message',e=>{const m=e.data;document.getElementById('status').textContent=m.type==='applied'?(m.ok?'Applied '+m.count+' replacements. Save changed files when ready.':'Replacement failed.'):m.text||'';if(m.type==='applied'&&m.ok)document.getElementById('apply').disabled=true;});</script></body></html>`;}
module.exports={search, SearchJob};
