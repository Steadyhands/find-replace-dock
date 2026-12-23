'use strict';

/**
 * Read Highlight (fabiospampinato.vscode-highlight) configuration, not its
 * private runtime decorations. VS Code does not expose other extensions'
 * rendered ranges. This module is read-only and does not require Highlight
 * to be activated. It supports the published static capture-group colours.
 */
const {advanceEmpty, MAX_EXPRESSION_LENGTH} = require('./regex');
const MAX_RULES = 1000;
const MAX_MATCHES = 50000;
const yieldHost = () => new Promise(resolve => setImmediate(resolve));
const object = value => value && typeof value === 'object' && !Array.isArray(value);

/** Prefer the visible highlight background; use foreground for text-only rules.
 * Canonicalise common CSS spellings, retaining distinct configured shades.
 * Reject dynamic substitutions and CSS declarations/URLs; swatches are data.
 */
function colourKey(value) {
  if (typeof value !== 'string') return null;
  let key = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3,4}$/.test(key)) key = '#' + [...key.slice(1)].map(c=>c+c).join('');
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(key)) return key;
  if (/^theme\.[a-z][a-z0-9.-]{0,100}$/i.test(value.trim())) return 'theme.' + value.trim().slice(6);
  if (/^[a-z]{1,30}$/.test(key) && !['transparent','inherit','initial','unset','currentcolor','revert','none'].includes(key)) return key;
  if (/^(?:rgba?|hsla?)\([\d\s.,%+\-/deg]{1,80}\)$/.test(key)) return key.replace(/\s*,\s*/g,',').replace(/\s+/g,' ');
  return null;
}

/** Human-readable approximate hue plus exact configured value for accessibility.
 * No meaning (e.g. latitude) is inferred from the colour.
 */
function colourLabel(key) {
  if (!/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/.test(key)) return key;
  const [r,g,b] = [1,3,5].map(i=>parseInt(key.slice(i,i+2),16)/255);
  const hi=Math.max(r,g,b), lo=Math.min(r,g,b), delta=hi-lo;
  let name;
  if (delta<.08 || hi===0) name=hi<.18?'Black':hi>.85?'White':'Grey';
  else {
    const h=((hi===r?(g-b)/delta:hi===g?2+(b-r)/delta:4+(r-g)/delta)*60+360)%360;
    name=h<15||h>=345?'Red':h<45?'Orange':h<70?'Yellow':h<165?'Green':h<200?'Cyan':h<255?'Blue':h<290?'Purple':'Pink';
  }
  return name+' '+key.toUpperCase();
}

/** Optional rule-level metadata for Dock only. Treat it as plain text;
 * malformed or blank labels fall back to the automatic colour name.
 */
function dockLabel(value) {
  return typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,200):'';
}

function effectiveDecoration(defaults, own, variant) {
  const base=object(defaults)?defaults:{}, local=object(own)?own:{};
  return {...base,...(object(base[variant])?base[variant]:{}),...local,...(object(local[variant])?local[variant]:{})};
}
function colourOf(decoration) {
  // A dynamic background cannot be classified as a static colour; do not
  // misclassify its contrasting foreground as the highlight's colour.
  if (typeof decoration.backgroundColor==='string' &&
      !['','transparent','none'].includes(decoration.backgroundColor.trim().toLowerCase())) return colourKey(decoration.backgroundColor);
  return colourKey(decoration.color);
}

/** Highlight accepts bare regex keys or /pattern/flags keys. Preserve explicit
 * flags, adding global iteration and capture indices for safe range lookup.
 */
function compile(pattern, flags) {
  if (!pattern || pattern.length>MAX_EXPRESSION_LENGTH) throw Error('Unsupported pattern length');
  const slash=pattern.lastIndexOf('/');
  if (pattern.startsWith('/') && slash>0 && /^[a-z]*$/i.test(pattern.slice(slash+1))) {
    flags=pattern.slice(slash+1);pattern=pattern.slice(1,slash);
  }
  if (typeof flags!=='string') throw Error('Invalid regex flags');
  if (!flags.includes('g')) flags+='g';
  if (!flags.includes('d')) flags+='d';
  return new RegExp(pattern,flags);
}
function passesFilter(pattern,value) {
  if (pattern===undefined || pattern==='') return true;
  if (typeof pattern!=='string' || pattern.length>MAX_EXPRESSION_LENGTH) throw Error('Invalid Highlight filter');
  return new RegExp(pattern).test(value);
}

/**
 * Scope configuration to the actual document (folder and language overrides).
 * File/language/theme filters are taken from the same rule as the decorations.
 * Unsupported/invalid rules are counted instead of stopping unrelated rules.
 */
function rulesFor(vscode, document) {
  const config=vscode.workspace.getConfiguration('highlight',document);
  if (config.get('enabled',true)===false) return {rules:[],skipped:0,disabled:true};
  const entries=config.get('regexes',{});
  if (!object(entries)) return {rules:[],skipped:1};
  const defaults=config.get('decorations',{});
  const defaultFlags=config.get('regexFlags','gi');
  const theme=vscode.workspace.getConfiguration('workbench',document).get('colorTheme','');
  // ColorThemeKind.Light=1, Dark=2, HighContrast=3, HighContrastLight=4.
  const kind=vscode.window.activeColorTheme?.kind;
  const variant=kind===1||kind===4?'light':'dark';
  const rules=[];
  const pairs=Object.entries(entries);
  let skipped=Math.max(0,pairs.length-MAX_RULES);
  for (const [pattern,value] of pairs.slice(0,MAX_RULES)) {
    const options=Array.isArray(value)?{decorations:value}:value;
    if (!object(options)) {skipped++;continue;}
    if (options.enabled===false) continue;
    try {
      if (!passesFilter(options.filterFileRegex,document.fileName||document.uri.fsPath||document.uri.path||'') ||
          !passesFilter(options.filterLanguageRegex,document.languageId||'') ||
          !passesFilter(options.filterThemeRegex,theme)) continue;
      if (!Array.isArray(options.decorations)) {skipped++;continue;}
      const groups=[];
      let unsupported=false;
      for (const [i,decoration] of options.decorations.entries()) {
        if (!object(decoration)) {unsupported=true;continue;}
        const effective=effectiveDecoration(defaults,decoration,variant);
        const key=colourOf(effective);
        if (key) groups.push({index:i+1,key});
        else if (effective.backgroundColor||effective.color) unsupported=true;
      }
      if (unsupported) skipped++;
      if (groups.length) rules.push({regex:compile(pattern,options.regexFlags??defaultFlags),groups,label:dockLabel(options.dockLabel)});
    } catch {skipped++;}
  }
  return {rules,skipped};
}

/** The UI is populated from applicable rules, not from current match counts. */
function palette(vscode,documents) {
  const colours=new Map();
  let skipped=0;
  for (const document of documents) {
    const data=rulesFor(vscode,document);
    skipped+=data.skipped;
    for (const rule of data.rules) for (const {key} of rule.groups) {
      if (!colours.has(key)) colours.set(key,new Set());
      if (rule.label) colours.get(key).add(rule.label);
    }
  }
  // Selection remains colour-based, even if several rules share a colour.
  // Distinct labels are joined in one row instead of silently hiding a rule.
  return {colours:[...colours].map(([key,labels])=>({
    key,label:labels.size?[...labels].join(' / '):colourLabel(key),named:labels.size>0
  })),skipped};
}

/** Build the snapshot heading from the same labels as the Dock palette. */
function queryLabel(colours, paletteColours) {
  const labels=new Map(paletteColours.map(c=>[c.key,c.label]));
  return 'Highlight colours: '+colours.map(key=>labels.get(key)||colourLabel(key)).join(', ');
}

/**
 * Locate only the selected capture groups, not the full regexp match. Optional
 * groups that did not participate and zero-length groups have no visible
 * coloured text. Retain positions, then sort so results follow document order.
 * Yield periodically and fail closed if the document is edited while scanning.
 */
async function scan(vscode, document, selected, selection=null, cancelled=()=>false) {
  const version=document.version, text=document.getText();
  const {rules,skipped}=rulesFor(vscode,document);
  const wanted=new Set(selected);
  const start=selection?document.offsetAt(selection.start):0;
  const end=selection?document.offsetAt(selection.end):text.length;
  const items=[];
  let capped=false, steps=0, lastYield=Date.now();
  for (const {regex,groups} of rules) {
    const chosen=groups.filter(g=>wanted.has(g.key));
    if (!chosen.length) continue;
    await yieldHost();
    if (cancelled()) return {items:[],skipped,capped:false,cancelled:true};
    if (document.isClosed || document.version!==version) throw Error('Document changed during highlight search. Run the search again.');
    let match;
    while ((match=regex.exec(text))!==null) {
      for (const {index} of chosen) {
        const range=match.indices[index];
        if (!range || range[0]===range[1] || range[0]<start || range[1]>end) continue;
        items.push({range:new vscode.Range(document.positionAt(range[0]),document.positionAt(range[1])),start:range[0],end:range[1]});
        if (items.length>=MAX_MATCHES) {capped=true;break;}
      }
      if (capped || (match[0].length===0 && !advanceEmpty(regex,text))) break;
      if (++steps%128===0 && Date.now()-lastYield>=40) {
        await yieldHost();lastYield=Date.now();
        if (cancelled()) return {items:[],skipped,capped:false,cancelled:true};
        if (document.isClosed || document.version!==version) throw Error('Document changed during highlight search. Run the search again.');
      }
    }
    if (capped) break;
  }
  items.sort((a,b)=>a.start-b.start||a.end-b.end);
  return {items,skipped,capped,version};
}
module.exports={colourKey,colourLabel,rulesFor,palette,queryLabel,scan,MAX_MATCHES};
