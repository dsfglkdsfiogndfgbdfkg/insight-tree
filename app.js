// Insight Research Tree — app
import { parseVolume, buildIndex, extractRefs, refChapter, nameKey, titleToName, INDEX_FORMAT } from './parser.js';
import { createGraph, startBackdrop } from './graph.js';

const APP_VERSION = '0.5';
const BRANCH_LIMIT = 16;   // ask to focus when an entry has more new connections than this
const BATCH = 30;          // connections shown per batch ("+N more" for the rest)

// ---------------------------------------------------------------- storage
const DB = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('insight-research-tree', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('kv'); d.createObjectStore('trees', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const s = t.objectStore(store); const out = fn(s); t.oncomplete = () => res(out && 'result' in out ? out.result : out); t.onerror = () => rej(t.error); }); };
  return {
    get: k => tx('kv', 'readonly', s => s.get(k)),
    set: (k, v) => tx('kv', 'readwrite', s => s.put(v, k)),
    trees: () => tx('trees', 'readonly', s => s.getAll()),
    putTree: t => tx('trees', 'readwrite', s => s.put(t)),
    delTree: id => tx('trees', 'readwrite', s => s.delete(id)),
  };
})();

// ---------------------------------------------------------------- helpers
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toast = (msg, ms = 2200) => { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), ms); };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const wide = () => window.matchMedia('(min-width: 761px)').matches;

// ---------------------------------------------------------------- index
let SRC = null;   // { vols:[{vol,printing,code,file,entries}], importedAt }
let IX = null;    // { entries, names, mentions, links } + lookups

function prepareIndex(src, ix) {
  const entries = [];
  for (const v of src.vols) for (const e of v.entries) { e.vol = e.vol || v.vol; entries.push(e); }
  ix.entries = entries;
  ix.byTitle = new Map();     // "TITLE|n" -> [ei, si]
  ix.byName = new Map();      // nameKey -> [[ei, si], ...] (every entry, any type)
  entries.forEach((e, ei) => e.subs.forEach((s, si) => {
    ix.byTitle.set(e.title + '|' + (s.n || ''), [ei, si]);
    const k = nameKey(e.name);
    if (!ix.byName.has(k)) ix.byName.set(k, []);
    ix.byName.get(k).push([ei, si]);
  }));
  // "See …" stubs point to their target entry
  for (const [k, [ti, si]] of Object.entries(ix.aliases || {})) {
    const target = si >= 0 ? [[ti, si]] : entries[ti].subs.map((_, j) => [ti, j]);
    ix.byName.set(k, target);
  }
  ix.searchList = [...ix.byName.keys()].sort();
  return ix;
}
const sub = ([ei, si]) => IX.entries[ei].subs[si];
const entry = ([ei]) => IX.entries[ei];
const allOptions = k => IX.byName.get(k) || [];
// for branching, prefer people and places over books and topics that share the name
const options = k => { const all = allOptions(k); const pp = all.filter(o => sub(o).type !== 'other'); return pp.length ? pp : all; };
function nameType(k) {
  const c = { person: 0, place: 0, other: 0 };
  for (const o of options(k)) c[sub(o).type]++;
  return c.person >= c.place && c.person >= c.other ? 'person' : c.place >= c.other ? 'place' : 'other';
}
const displayName = e => /\b(BOOKS? OF|LETTERS? (TO|OF)|GOOD NEWS|ACCORDING TO)\b/.test(e.title) ? titleToName(e.title).replace(/ Of\b/g, ' of').replace(/ To\b/g, ' to').replace(/ The\b/g, ' the') : e.name.replace(/\s*,\s*[IVX]+$/, '');

// node keys (stable across re-imports)
const specKey = ([ei, si]) => 'S|' + IX.entries[ei].title + '|' + (IX.entries[ei].subs[si].n || '');
const groupKey = k => 'G|' + k;
function resolve(key) {
  if (key.startsWith('S|')) { const [, t, n] = key.split('|'); return IX.byTitle.get(t + '|' + n) || null; }
  return null;
}
function keyName(key) {
  if (key.startsWith('S|')) {
    const r = resolve(key);
    if (!r) return nameKey(key.split('|')[1]);
    // a book or topic that shares a person's name ("Ruth, Book of") is not that person
    const k = nameKey(entry(r).name);
    return options(k).some(o => o[0] === r[0] && o[1] === r[1]) ? k : '#' + entry(r).title;
  }
  if (key.startsWith('G|')) return key.slice(2);
  return '';
}
function nodeLabel(key) {
  if (key.startsWith('M|')) return '';
  const r = resolve(key);
  if (r) { const e = entry(r), s = sub(r); return displayName(e) + (s.n ? ' ' + s.n.replace(/\s/g, '') : ''); }
  if (key.startsWith('G|')) { const o = options(key.slice(2))[0]; return o ? displayName(entry(o)) : key.slice(2); }
  return key.split('|')[1] || '?';
}
function nodeType(key) {
  const r = resolve(key);
  if (r) return sub(r).type;
  if (key.startsWith('G|')) return nameType(key.slice(2));
  return 'other';
}
// single option -> specific key; several -> group key
const keyForName = k => options(k).length === 1 ? specKey(options(k)[0]) : groupKey(k);
// Which same-named entry does the parent mean? Ask only when the parent's own text points to more than one.
function resolveName(k, parentKey) {
  const o = options(k);
  if (o.length === 1) return { key: specKey(o[0]) };
  const pr = parentKey && resolve(parentKey);
  if (!pr) return { key: groupKey(k) };
  const paras = parasMentioning(pr, k);
  const verses = new Set(paras.flatMap(p => extractRefs(p.t)));
  const chapters = new Set([...verses].map(refChapter));
  const parentName = keyName(parentKey);
  const scored = o.map(x => {
    let sc = 0;
    for (const p of sub(x).paras) for (const r of extractRefs(p.t)) { if (verses.has(r)) sc += 2; else if (chapters.has(refChapter(r))) sc += 1; }
    if ((IX.links[x[0]][x[1]] || {})[parentName]) sc += 4;           // that entry names the parent back
    if (x[0] === pr[0]) sc -= 100;                                   // never the parent itself
    return { x, sc };
  }).sort((a, b) => b.sc - a.sc);
  const top = scored[0];
  if (top.sc > 0) {
    const rivals = scored.filter(s => s.sc > 0 && s.sc >= top.sc * 0.6);
    if (rivals.length > 1) return { key: groupKey(k) };              // the parent really does involve several
    return { key: specKey(top.x), auto: true };
  }
  // no clues at all: take the most prominent entry, and let the user switch if needed
  const best = [...o].sort((a, b) => sub(b).paras.length - sub(a).paras.length)[0];
  return { key: specKey(best), auto: true, guess: true };
}
const parasMentioning = (r, k) => { const out = []; const m = IX.mentions[k] || []; for (const [ei, si, pi] of m) if (ei === r[0] && si === r[1]) out.push(sub(r).paras[pi]); return out; };

// ---------------------------------------------------------------- views
const VIEWS = ['vHome', 'vSearch', 'vTree', 'vSettings', 'vWelcome'];
let view = 'vHome', prevView = 'vHome';
function show(v) {
  if (v !== view) prevView = view;
  view = v;
  VIEWS.forEach(x => ($(x).hidden = x !== v));
  $('btnBack').hidden = v === 'vHome' || v === 'vWelcome';
  $('btnSave').hidden = v !== 'vTree';
  $('btnPanel').hidden = v !== 'vTree' || wide();
  $('btnSettings').hidden = v === 'vSettings';
  if (v === 'vHome') { $('title').textContent = 'Insight Research Tree'; renderSaved(); }
  if (v === 'vSearch') $('title').textContent = 'New search';
  if (v === 'vSettings') { $('title').textContent = 'Settings'; renderSource(); }
  if (v === 'vWelcome') $('title').textContent = 'Insight Research Tree';
  if (v !== 'vTree') $('panel').classList.remove('open');
  graph?.setRunning(v === 'vTree');
}
$('btnBack').onclick = () => {
  if (view === 'vSettings' && !SRC) return show('vWelcome');
  if (view === 'vSettings' && prevView === 'vTree' && T) return show('vTree');
  show('vHome');
};
$('btnSettings').onclick = () => show('vSettings');
$('btnNew').onclick = () => { $('q').value = ''; $('suggest').innerHTML = ''; $('pick').innerHTML = ''; $('searchErr').textContent = ''; show('vSearch'); setTimeout(() => $('q').focus(), 50); };

// ---------------------------------------------------------------- search
function suggestions(q) {
  const k = nameKey(q);
  if (!k) return [];
  const starts = [], contains = [];
  for (const n of IX.searchList) {
    if (n.startsWith(k)) starts.push(n); else if (k.length > 2 && n.includes(k)) contains.push(n);
    if (starts.length > 40) break;
  }
  const typeRank = n => ({ person: 0, place: 0, other: 1 }[nameType(n)]);
  starts.sort((a, b) => (a === k ? -1 : b === k ? 1 : 0) || typeRank(a) - typeRank(b) || a.length - b.length || a.localeCompare(b));
  return [...starts, ...contains].slice(0, 12);
}
function optionRows(list, attr, likely = new Map()) {
  return list.map(o => {
    const e = entry(o), s = sub(o);
    const sc = likely.get(o.join('.')) || 0;
    return `<button class="list-row" data-${attr}="${o.join('.')}"><span class="dot ${s.type}"></span><span class="grow"><span class="t">${esc(displayName(e))}${s.n ? ' ' + esc(s.n) : ''}${sc ? '<span class="badge">Likely</span>' : ''}</span><span class="s">${esc(s.desc)}</span></span><span class="meta">${esc(e.vol)} p. ${esc(s.paras[0].pg)}</span></button>`;
  }).join('');
}
$('q').addEventListener('input', () => {
  $('searchErr').textContent = ''; $('pick').innerHTML = '';
  const list = suggestions($('q').value);
  $('suggest').innerHTML = list.map(n => { const o = allOptions(n); const e = entry(o[0]); return `<button class="list-row" data-name="${esc(n)}"><span class="dot ${nameType(n)}"></span><span class="grow"><span class="t">${esc(displayName(e))}</span>${o.length > 1 ? `<span class="s">${o.length} entries</span>` : `<span class="s">${esc(sub(o[0]).desc)}</span>`}</span></button>`; }).join('');
});
$('suggest').addEventListener('click', ev => { const b = ev.target.closest('[data-name]'); if (b) chooseName(b.dataset.name); });
$('searchForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const v = $('q').value.trim();
  if (!v) { $('searchErr').textContent = 'Enter a name first'; return; }
  const k = nameKey(v);
  if (IX.byName.has(k)) return chooseName(k);
  const s = suggestions(v);
  if (s.length) return chooseName(s[0]);
  $('searchErr').textContent = `No entry named “${v}”. Check the spelling or try another name.`;
});
function chooseName(k) {
  const o = allOptions(k);
  if (o.length === 1) return startTree(specKey(o[0]));
  $('suggest').innerHTML = '';
  $('q').value = displayName(entry(o[0]));
  $('pick').innerHTML = `<p class="pick-title">Which ${esc(displayName(entry(o[0])))} do you mean?</p><div class="list">${optionRows(o, 'opt')}</div>`;
}
$('pick').addEventListener('click', ev => { const b = ev.target.closest('[data-opt]'); if (b) startTree(specKey(b.dataset.opt.split('.').map(Number))); });

// ---------------------------------------------------------------- tree state
// T.nodes[key] = { par, exp, off:{x,y}, rest:[...] }   (positions come from the layout)
let T = null;

const graph = createGraph($('graphCanvas'), {
  label: k => k.startsWith('M|') ? 'more' : nodeLabel(k),
  type: k => nodeType(k),
  flags: k => nodeFlags(k),
  bottomInset: () => ($('status').offsetHeight || 0) + 18,
  leftInset: () => $('legend').classList.contains('open') && wide() ? $('legend').offsetWidth + 18 : 0,
  onTapNode: k => tap(k),
  onDoubleTap: k => { if (!k.startsWith('M|') && !k.startsWith('G|')) branch(k); },
  onTapEdge: (a, b) => tapEdge(a, b),
  onDragEnd: () => autosave(),
  onCamera: c => backdrop?.parallax(c.x, c.y),
});
const backdrop = startBackdrop($('backdrop'));

function nodeFlags(key) {
  if (key.startsWith('M|')) return { more: (T.nodes[key]?.rest || []).length };
  const f = {};
  if (key.startsWith('G|')) f.group = true;
  else if (!resolve(key)) f.missing = true;
  else if (!T.nodes[key]?.exp || T.nodes[key]?.partial) f.avail = freshConnections(key).length || 0;
  return f;
}

function startTree(key) {
  T = { id: null, name: nodeLabel(key), root: key, nodes: {}, sel: key, saved: false, created: Date.now() };
  T.nodes[key] = { par: null, exp: false };
  $('title').textContent = T.name;
  show('vTree');
  graph.setTree(T);
  graph.relayout([key], false);
  graph.snapCamera(key);
  select(key);
  // the first branch-out happens on its own; after that the user decides
  setTimeout(() => branch(key), 650);
}

const childrenOf = key => Object.keys(T.nodes).filter(k => T.nodes[k].par === key);
function nodeForName(k) {
  for (const key in T.nodes) { if (!key.startsWith('M|') && keyName(key) === k) return key; }
  return null;
}

// candidate connections of a specific node: [{k, count, type}]
function connections(key) {
  const r = resolve(key);
  if (!r) return [];
  const links = IX.links[r[0]][r[1]] || {};
  const own = keyName(key);
  return Object.entries(links)
    .filter(([k]) => k !== own)
    .map(([k, count]) => ({ k, count, type: nameType(k) }))
    .filter(c => c.type !== 'other')
    .sort((a, b) => b.count - a.count || a.k.localeCompare(b.k));
}
const freshConnections = key => connections(key).filter(c => !nodeForName(c.k) && !T.nodes[keyForName(c.k)]);

// nodes already in the tree that this node's entry mentions (or that mention it), excluding parent/children
function crossLinksOf(key) {
  if (!resolve(key)) return [];
  const mine = new Set(connections(key).map(c => c.k));
  const own = keyName(key);
  const out = [];
  for (const o in T.nodes) {
    if (o === key || o.startsWith('M|') || T.nodes[o].par === key || T.nodes[key].par === o) continue;
    const ok = mine.has(keyName(o)) || (resolve(o) && (IX.links[resolve(o)[0]][resolve(o)[1]] || {})[own]);
    if (ok) out.push([key, o]);
  }
  return out;
}

function addConnections(key, list) {
  const keys = [], auto = {};
  for (const c of list) {
    if (nodeForName(c.k)) continue;
    const res = resolveName(c.k, key);
    const nk = res.key;
    if (T.nodes[nk] || keys.includes(nk)) continue;
    if (res.auto) auto[nk] = res.guess ? 'guess' : 'context';
    keys.push(nk);
  }
  const shown = keys.slice(0, BATCH), rest = keys.slice(BATCH);
  for (const k of shown) T.nodes[k] = { par: key, exp: false, ...(auto[k] ? { auto: auto[k] } : {}) };
  const moreKey = 'M|' + key;
  const prevRest = T.nodes[moreKey]?.rest || [];
  delete T.nodes[moreKey];
  const allRest = [...rest, ...prevRest.filter(k => !T.nodes[k] && !rest.includes(k))];
  if (allRest.length) T.nodes[moreKey] = { par: key, rest: allRest };
  T.nodes[key].exp = true;
  graph.relayout([...shown, ...(allRest.length ? [moreKey] : [])]);
  return shown.length;
}

function replaceKey(oldK, newK) {
  if (T.nodes[newK]) {
    for (const k in T.nodes) if (T.nodes[k].par === oldK) T.nodes[k].par = newK;
    delete T.nodes[oldK];
  } else {
    const n = T.nodes[oldK];
    const rebuilt = {};
    for (const k in T.nodes) rebuilt[k === oldK ? newK : k] = k === oldK ? n : T.nodes[k];
    T.nodes = rebuilt;
    for (const k in T.nodes) if (T.nodes[k].par === oldK) T.nodes[k].par = newK;
  }
  if (T.root === oldK) T.root = newK;
  if (T.sel === oldK) T.sel = newK;
  graph.rename(oldK, newK);
}

// ---------------------------------------------------------------- selecting and branching
function select(key, { keepCamera = false } = {}) {
  T.sel = key;
  graph.select(key, crossLinksOf(key));
  if (!keepCamera) setTimeout(() => graph.focus(key), 30);
  renderPanel(key);
  if (key.startsWith('G|')) return statusPicker(key);
  if (!resolve(key)) return status(`<b>${esc(nodeLabel(key))}</b> isn’t in the loaded source anymore. It may have been renamed or removed in this printing.`);
  statusInfo(key);
}

function tap(key) {
  if (!T.nodes[key]) return;
  if (key.startsWith('M|')) return tapMore(key);
  select(key);
}

function branch(key) {
  if (!resolve(key)) return;
  const fresh = freshConnections(key);
  if (!fresh.length) { T.nodes[key].exp = true; T.nodes[key].partial = false; return statusInfo(key, 'No other people or places from this entry are left to add.'); }
  if (fresh.length > BRANCH_LIMIT) return statusFocus(key, fresh);
  const added = addConnections(key, connections(key));
  T.nodes[key].partial = false;
  graph.select(key, crossLinksOf(key));
  setTimeout(() => graph.focus(key), 60);
  const moreLeft = T.nodes['M|' + key]?.rest?.length || 0;
  statusInfo(key, `Branched out to ${added} connection${added === 1 ? '' : 's'}${moreLeft ? `. ${moreLeft} more are waiting in the “+${moreLeft}” circle.` : '.'}`);
  autosave();
}

function tapMore(moreKey) {
  const parentKey = T.nodes[moreKey].par;
  const rest = T.nodes[moreKey].rest || [];
  const shown = rest.slice(0, BATCH), left = rest.slice(BATCH);
  delete T.nodes[moreKey];
  for (const k of shown) if (!T.nodes[k]) T.nodes[k] = { par: parentKey, exp: false };
  if (left.length) T.nodes[moreKey] = { par: parentKey, rest: left };
  graph.relayout([...shown, ...(left.length ? [moreKey] : [])]);
  T.sel = parentKey;
  graph.select(parentKey, crossLinksOf(parentKey));
  setTimeout(() => graph.focus(parentKey), 60);
  renderPanel(parentKey);
  statusInfo(parentKey, `Added ${shown.length} more.`);
  autosave();
}

function tapEdge(a, b) {
  T.sel = null;
  graph.selectEdge(a, b);
  graph.focusEdge(a, b);
  renderEdgePanel(a, b);
  status(`<b>${esc(nodeLabel(a))}</b> <span class="conn-arrow">⟷</span> <b>${esc(nodeLabel(b))}</b><div class="q">The Insight panel shows how these two are connected.</div><div class="acts">${readBtn('Read connection')}<button class="btn small" data-open-node="${esc(a)}">Open ${esc(nodeLabel(a))}</button><button class="btn small" data-open-node="${esc(b)}">Open ${esc(nodeLabel(b))}</button></div>`);
}

function status(html) { const el = $('status'); el.classList.remove('fade'); void el.offsetWidth; el.innerHTML = html; el.classList.add('fade'); }
function readBtn(label = 'Read in Insight') { return wide() ? '' : `<button class="btn small" data-act="read">${label}</button>`; }
function statusInfo(key, extra = '') {
  const r = resolve(key);
  const s = r && sub(r);
  const n = T.nodes[key];
  const fresh = r ? freshConnections(key) : [];
  const ppl = fresh.filter(c => c.type === 'person').length, plc = fresh.filter(c => c.type === 'place').length;
  // every node carries the same tools: branch out, focus on people or places, or look for something specific
  const tools = fresh.length ? `<div class="acts">
      <button class="btn small primary" data-act="branch">Branch out · ${fresh.length}</button>
      ${ppl ? `<button class="btn small" data-focus="person">People (${ppl})</button>` : ''}
      ${plc ? `<button class="btn small" data-focus="place">Places (${plc})</button>` : ''}
    </div>
    <form class="row spec" data-form="spec"><input type="text" id="specQ" placeholder="Something specific, like temple or king" aria-label="Something specific connected to ${esc(nodeLabel(key))}"><button class="btn small" type="submit">Find</button></form>
    <p class="err" id="specErr"></p>` : '';
  const guessNote = n?.auto === 'guess' && r ? `<div class="hint" style="margin:6px 0 0">Best match: ${esc(nodeLabel(T.nodes[key].par || T.root))} doesn’t say which ${esc(displayName(entry(r)))} this is.</div>` : '';
  status(`<b>${esc(nodeLabel(key))}</b>${s ? ' — ' + esc(s.desc) : ''}${guessNote}${extra ? `<div class="q">${esc(extra)}</div>` : ''}
    ${tools}
    <div class="acts">${readBtn()}${n?.auto && r && options(keyName(key)).length > 1 ? `<button class="btn small" data-act="other">Different ${esc(displayName(entry(r)))}?</button>` : ''}${n?.off ? `<button class="btn small" data-act="unmove">Put back</button>` : ''}${key !== T.root ? `<button class="btn small" data-act="prune">Remove branch</button>` : ''}</div>`);
  $('specQ')?.addEventListener('input', () => { $('specErr').textContent = ''; });
  autosave();
}
function statusFocus(key, fresh) {
  const ppl = fresh.filter(c => c.type === 'person').length, plc = fresh.filter(c => c.type === 'place').length;
  status(`<b>${esc(nodeLabel(key))}</b> — ${esc(sub(resolve(key)).desc)}
    <div class="q">Lots to learn about ${esc(nodeLabel(key))} (${fresh.length} connections). What would you like to focus on?</div>
    <div class="acts"><button class="btn small" data-focus="person">People (${ppl})</button><button class="btn small" data-focus="place">Places (${plc})</button>${readBtn()}</div>
    <form class="row" data-form="spec"><input type="text" id="specQ" placeholder="Something specific, like temple or king" aria-label="Something specific"><button class="btn small" type="submit">Go</button></form>
    <p class="err" id="specErr"></p>`);
  $('specQ').addEventListener('input', () => { $('specErr').textContent = ''; });
}
function statusPicker(key, nameK) {
  const k = nameK || key.slice(2);
  const parent = T.nodes[key].par;
  const likely = likelyScores(k, parent);
  const opts = [...options(k)].sort((a, b) => (likely.get(b.join('.')) || 0) - (likely.get(a.join('.')) || 0));
  const lead = key.startsWith('G|') && parent ? `The ${esc(nodeLabel(parent))} entry mentions more than one ${esc(nodeLabel(key))}. Which do you want to follow?` : `Which ${esc(nodeLabel(key).replace(/\s+\d.*$/, ''))} do you mean?`;
  status(`<div class="q">${lead}</div><div class="list">${optionRows(opts, 'resolve', likely)}</div>`);
}
function likelyScores(k, parentKey) {
  const out = new Map();
  const pr = parentKey && resolve(parentKey);
  if (!pr) return out;
  const chapters = new Set(parasMentioning(pr, k).flatMap(p => extractRefs(p.t).map(refChapter)));
  if (!chapters.size) return out;
  for (const o of options(k)) {
    const ch = new Set(sub(o).paras.flatMap(p => extractRefs(p.t).map(refChapter)));
    let n = 0; for (const c of ch) if (chapters.has(c)) n++;
    if (n) out.set(o.join('.'), n);
  }
  return out;
}

$('status').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b || !T) return;
  const key = T.sel;
  if (b.dataset.act === 'read') openPanel();
  else if (b.dataset.act === 'branch') branch(key);
  else if (b.dataset.act === 'prune') prune(key);
  else if (b.dataset.act === 'other') statusPicker(key, keyName(key));
  else if (b.dataset.act === 'unmove') { graph.resetOffsets(key); setTimeout(() => graph.focus(key), 60); statusInfo(key); }
  else if (b.dataset.openNode) select(b.dataset.openNode);
  else if (b.dataset.focus) {
    const list = connections(key).filter(c => c.type === b.dataset.focus);
    const added = addConnections(key, list);
    T.nodes[key].partial = true;
    graph.select(key, crossLinksOf(key)); setTimeout(() => graph.focus(key), 60);
    statusInfo(key, `Showing ${added} ${b.dataset.focus === 'person' ? 'people' : 'places'}. Branch out again to choose another focus.`);
  } else if (b.dataset.resolve) {
    const nk = specKey(b.dataset.resolve.split('.').map(Number));
    if (nk !== key) replaceKey(key, nk);
    if (T.nodes[nk]) delete T.nodes[nk].auto;
    graph.relayout();
    select(nk);
  }
});
$('status').addEventListener('submit', ev => {
  ev.preventDefault();
  const key = T.sel;
  const raw = ($('specQ')?.value || '').trim();
  if (!raw) { $('specErr').textContent = 'Enter what you’re looking for first'; return; }
  const term = raw.toLowerCase();
  const r = resolve(key);
  const list = connections(key).filter(c => c.k.includes(term) || parasMentioning(r, c.k).some(p => p.t.toLowerCase().includes(term)));
  const fresh = list.filter(c => !nodeForName(c.k));
  if (!fresh.length) { $('specErr').textContent = `No connections are mentioned with “${raw}”. Try another word.`; return; }
  const added = addConnections(key, list);
  T.nodes[key].partial = true;
  graph.select(key, crossLinksOf(key)); setTimeout(() => graph.focus(key), 60);
  renderPanel(key, raw);
  statusInfo(key, `Showing ${added} connection${added === 1 ? '' : 's'} mentioned with “${raw}”.`);
});

function prune(key) {
  const kill = new Set([key]);
  let grew = true;
  while (grew) { grew = false; for (const k in T.nodes) if (!kill.has(k) && kill.has(T.nodes[k].par)) { kill.add(k); grew = true; } }
  const par = T.nodes[key].par;
  for (const k of kill) delete T.nodes[k];
  if (par && T.nodes[par]) T.nodes[par].partial = true;
  graph.relayout();
  select(par || T.root);
  statusInfo(par || T.root, 'Branch removed.');
}

$('zIn').onclick = () => graph.zoomBy(1.3);
$('zOut').onclick = () => graph.zoomBy(1 / 1.3);
$('zFit').onclick = () => graph.fitAll();
$('btnLegend').onclick = () => { const o = $('legend').classList.toggle('open'); try { localStorage.setItem('legend', o ? '1' : '0'); } catch {} if (T) setTimeout(() => (T.sel ? graph.focus(T.sel) : graph.fitAll()), 50); };
window.addEventListener('resize', () => { if (view === 'vTree' && T) $('btnPanel').hidden = wide(); });

// ---------------------------------------------------------------- Insight panel
function openPanel() { $('panel').classList.add('open'); }
$('btnPanel').onclick = () => $('panel').classList.toggle('open');
$('btnPanelClose').onclick = () => $('panel').classList.remove('open');

function refChips(text) {
  const refs = [...new Set(extractRefs(text))];
  return refs.map(r => `<span class="ref">${esc(r)}</span>`).join('');
}
function highlight(text, names, term) {
  const h = esc(text);
  const words = [...names, term].filter(Boolean).map(w => esc(w)).sort((a, b) => b.length - a.length);
  if (!words.length) return h;
  const re = new RegExp('\\b(' + words.map(reEsc).join('|') + ')(?=\\b|’s)', 'gi');
  return h.replace(re, '<mark>$1</mark>');
}
const citeOf = (e, s, p) => `${esc(e.vol)} · ${esc(e.title)}${s.n ? ' No. ' + esc(s.n) : ''} · p. ${esc(p.pg)}`;

function fadePanel(html) {
  const body = $('panelBody');
  body.classList.remove('fade'); void body.offsetWidth;
  body.innerHTML = html; body.classList.add('fade');
}

// how two nodes are connected: passages in each entry that mention the other
function renderEdgePanel(a, b) {
  const sides = [[a, b], [b, a]];
  const nameA = nodeLabel(a), nameB = nodeLabel(b);
  let h = `<div class="conn-head"><span class="conn-node ${nodeType(a)}">${esc(nameA)}</span><span class="conn-line"></span><span class="conn-node ${nodeType(b)}">${esc(nameB)}</span></div>
    <p class="ip-name" style="font-size:19px">How they’re connected</p>`;
  let total = 0;
  for (const [x, y] of sides) {
    const rx = resolve(x);
    if (!rx) continue;
    const e = entry(rx), s = sub(rx);
    const yName = keyName(y);
    let paras = parasMentioning(rx, yName);
    if (!paras.length) {
      const dn = nodeLabel(y).replace(/\s+\d.*$/, '');
      const re = new RegExp('\\b' + reEsc(dn) + '\\b');
      paras = s.paras.filter(p => re.test(p.t));
    }
    if (!paras.length) continue;
    total += paras.length;
    h += `<div class="ip-sec">In the ${esc(displayName(e))}${s.n ? ' No. ' + esc(s.n) : ''} entry · ${paras.length} passage${paras.length === 1 ? '' : 's'}</div>`;
    for (const p of paras) {
      h += `<div class="mcard conn">${p.h ? `<div class="ip-h" style="margin-top:0">${esc(p.h)}</div>` : ''}<p>${highlight(p.t, [nodeLabel(y).replace(/\s+\d.*$/, ''), displayName(e)])}</p><div class="cite">${citeOf(e, s, p)} ${refChips(p.t)}</div></div>`;
    }
  }
  if (!total) h += `<p class="hint">Neither entry names the other directly. They may be linked through a shared name or a cross-reference.</p>`;
  h += `<div class="row wrap" style="margin-top:14px"><button class="btn small" data-open-node="${esc(a)}">Open ${esc(nameA)}</button><button class="btn small" data-open-node="${esc(b)}">Open ${esc(nameB)}</button></div>`;
  fadePanel(h);
  $('panelBody').scrollTop = 0;
}

let panelState = { key: null, shown: 15, term: '' };
function renderPanel(key, term = '') {
  panelState = { key, shown: 15, term };
  drawPanel(true);
  $('panelBody').scrollTop = 0;
}
function drawPanel(animate = false) {
  const { key, term } = panelState;
  const put = html => animate ? fadePanel(html) : ($('panelBody').innerHTML = html);
  if (key.startsWith('G|')) {
    const k = key.slice(2);
    const o = options(k);
    put(`<p class="ip-name">${esc(nodeLabel(key))}</p><p class="ip-sub">${o.length} entries share this name. Choose one below the tree to continue.</p><div class="ip-sec">Entries</div>` +
      o.map(x => { const e = entry(x), s = sub(x); return `<div class="mcard"><div class="mh"><span class="mt"><span class="ip-chip ${s.type}">${s.type}</span>${esc(displayName(e))} ${esc(s.n || '')}</span></div><p>${esc(s.desc)}</p><div class="cite">${citeOf(e, s, s.paras[0])}</div></div>`; }).join(''));
    return;
  }
  const r = resolve(key);
  if (!r) { put(`<p class="ip-name">${esc(nodeLabel(key))}</p><p class="ip-sub">This entry wasn’t found in the loaded printing.</p>`); return; }
  const e = entry(r), s = sub(r);
  const nk = nameKey(e.name);
  const name = displayName(e);
  let h = '';
  // when there's a parent, start with how this node connects to it
  const par = T?.nodes[key]?.par;
  if (par && !par.startsWith('M|') && resolve(par)) {
    const pr = resolve(par);
    const back = parasMentioning(pr, nk);
    if (back.length) {
      const pe = entry(pr), ps = sub(pr);
      h += `<div class="conn-mini"><div class="ip-sec" style="margin-top:0">Connected from ${esc(nodeLabel(par))}</div><p>${highlight(back[0].t, [name])}</p><div class="cite">${citeOf(pe, ps, back[0])} ${refChips(back[0].t)}</div>${back.length > 1 ? `<button class="link" data-edge="${esc(par)}|${esc(key)}">See all ${back.length} passages</button>` : ''}</div>`;
    }
  }
  h += `<p class="ip-name">${esc(name)}${s.n ? ' <span class="ip-no">No. ' + esc(s.n) + '</span>' : ''}</p>
    <p class="ip-sub"><span class="ip-chip ${s.type}">${s.type}</span>${esc(e.intro || '')}</p>
    <p class="cite">${citeOf(e, s, s.paras[0])}${e.subs.length > 1 ? ` · one of ${e.subs.length} under this heading` : ''}</p>
    <div class="ip-sec">Main entry</div>`;
  let lastH = null;
  for (const p of s.paras) {
    if (p.h && p.h !== lastH) h += `<div class="ip-h">${esc(p.h)}</div>`;
    lastH = p.h;
    h += `<div class="ip-para"><p>${term ? highlight(p.t, [], term) : esc(p.t)}</p><div class="cite">${esc(e.vol)} p. ${esc(p.pg)} ${refChips(p.t)}</div></div>`;
  }
  const ownCh = new Set(s.paras.flatMap(p => extractRefs(p.t).map(refChapter)));
  if (keyName(key).startsWith('#')) { put(h); return; }
  const ambiguous = options(nk).length > 1;
  const groups = new Map();
  for (const [ei, si, pi] of IX.mentions[nk] || []) {
    if (ei === r[0]) continue;
    const g = ei + '.' + si;
    if (!groups.has(g)) groups.set(g, { ei, si, paras: [], score: 0 });
    const para = IX.entries[ei].subs[si].paras[pi];
    const gg = groups.get(g);
    gg.paras.push(para);
    for (const ref of extractRefs(para.t)) if (ownCh.has(refChapter(ref))) gg.score++;
  }
  let list = [...groups.values()];
  if (term) list = list.filter(g => g.paras.some(p => p.t.toLowerCase().includes(term.toLowerCase())));
  list.sort((a, b) => b.score - a.score || a.ei - b.ei);
  h += `<div class="ip-sec">Also mentioned in ${list.length} other entr${list.length === 1 ? 'y' : 'ies'}${term ? ` · “${esc(term)}”` : ''}</div>`;
  if (ambiguous && list.length) h += `<p class="hint">Several people share the name ${esc(name)}. Passages that cite the same Bible chapters as this entry are marked and listed first.</p>`;
  for (const g of list.slice(0, panelState.shown)) {
    const ge = IX.entries[g.ei], gs = ge.subs[g.si];
    h += `<div class="mcard"><div class="mh"><span class="mt">${esc(displayName(ge))}${gs.n ? ' ' + esc(gs.n) : ''}${ambiguous && g.score ? '<span class="badge">Same chapters</span>' : ''}</span><button class="link" data-go="${g.ei}.${g.si}">Add to tree</button></div>`;
    for (const p of g.paras.slice(0, 3)) h += `<p>${highlight(p.t, [name], term)}</p><div class="cite">${citeOf(ge, gs, p)} ${refChips(p.t)}</div>`;
    if (g.paras.length > 3) h += `<div class="cite">${g.paras.length - 3} more passage${g.paras.length - 3 === 1 ? '' : 's'} in this entry</div>`;
    h += `</div>`;
  }
  if (list.length > panelState.shown) h += `<button class="btn more-btn" data-moreref="1">Show more (${list.length - panelState.shown} left)</button>`;
  put(h);
}
$('panelBody').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.moreref) { panelState.shown += 15; const st = $('panelBody').scrollTop; drawPanel(); $('panelBody').scrollTop = st; return; }
  if (b.dataset.openNode) { select(b.dataset.openNode); return; }
  if (b.dataset.edge) { const [a, c] = b.dataset.edge.split('|'); tapEdge(a, c); return; }
  if (b.dataset.go) {
    const o = b.dataset.go.split('.').map(Number);
    const nk = specKey(o);
    const from = T.sel;
    if (!T.nodes[nk]) { T.nodes[nk] = { par: from, exp: false }; graph.relayout([nk]); }
    if (!wide()) $('panel').classList.remove('open');
    select(nk);
    autosave();
  }
});

// ---------------------------------------------------------------- saving
function serialize() { return { id: T.id, name: T.name, root: T.root, sel: T.sel || T.root, nodes: T.nodes, created: T.created, updated: Date.now(), source: sourceStamp(), app: APP_VERSION }; }
async function saveTree() {
  if (!T.id) T.id = uid();
  T.saved = true;
  await DB.putTree(serialize());
  $('btnSave').classList.add('on');
}
let saveTimer = 0;
function autosave() { if (!T?.saved) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => DB.putTree(serialize()), 400); }
$('btnSave').onclick = async () => { await saveTree(); toast('Tree saved. Changes now save automatically.'); };
async function renderSaved() {
  const trees = (await DB.trees()).sort((a, b) => b.updated - a.updated);
  const el = $('savedList');
  if (!trees.length) { el.innerHTML = '<p class="empty">Trees you save show up here.</p>'; return; }
  el.innerHTML = trees.map((t, i) => {
    const n = Object.keys(t.nodes).filter(k => !k.startsWith('M|')).length;
    const d = new Date(t.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return `<div class="row saved-row" style="animation-delay:${i * 60}ms"><button class="list-row" data-open="${esc(t.id)}"><span class="dot ${IX ? nodeType(t.root) : 'other'}"></span><span class="grow"><span class="t">${esc(t.name)}</span><span class="s">${n} node${n === 1 ? '' : 's'} · ${d}</span></span></button><button class="del" data-del="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">✕</button></div>`;
  }).join('');
}
$('savedList').addEventListener('click', async ev => {
  const o = ev.target.closest('[data-open]'), d = ev.target.closest('[data-del]');
  if (d) { if (confirm('Delete this saved tree?')) { await DB.delTree(d.dataset.del); renderSaved(); } return; }
  if (o) {
    const t = (await DB.trees()).find(x => x.id === o.dataset.open);
    if (!t) return;
    // older saves stored positions and edges; the layout is computed now
    for (const k in t.nodes) { delete t.nodes[k].x; delete t.nodes[k].y; }
    T = { ...t, saved: true };
    delete T.edges;
    $('btnSave').classList.add('on');
    $('title').textContent = T.name;
    show('vTree');
    graph.setTree(T);
    graph.relayout([], true);
    const s = T.nodes[T.sel] ? T.sel : T.root;
    graph.snapCamera(s);
    select(s);
    const missing = Object.keys(T.nodes).filter(k => k.startsWith('S|') && !resolve(k)).length;
    if (!s.startsWith('G|')) statusInfo(s, missing ? `${missing} node${missing === 1 ? '' : 's'} couldn’t be found in the loaded printing and are shown with a red dashed ring.` : 'Restored exactly as you left it.');
  }
});

// export / import trees
$('btnExport').onclick = async () => {
  const trees = await DB.trees();
  if (!trees.length) return toast('No saved trees to export yet');
  const blob = new Blob([JSON.stringify({ app: 'insight-research-tree', format: 'itree', version: 1, trees }, null, 1)], { type: 'application/x-insight-tree' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Insight Trees ${new Date().toISOString().slice(0, 10)}.itree`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('fileTrees').onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'insight-research-tree' || !Array.isArray(data.trees)) throw new Error('bad');
    for (const t of data.trees) await DB.putTree(t);
    toast(`Imported ${data.trees.length} tree${data.trees.length === 1 ? '' : 's'}`);
  } catch { toast('That file isn’t an Insight Tree (.itree) export'); }
};

// ---------------------------------------------------------------- source import
function sourceStamp() { return SRC ? SRC.vols.map(v => `${v.vol} ${v.printing}`).join(', ') : ''; }
function renderSource() {
  const el = $('sourceInfo');
  if (!SRC) { el.innerHTML = '<p class="hint" style="margin:0">No source loaded yet.</p>'; return; }
  const total = SRC.vols.reduce((a, v) => a + v.entries.length, 0);
  el.innerHTML = SRC.vols.map(v => `<div style="display:flex;justify-content:space-between;gap:10px;padding:4px 0"><span><b>${esc(v.vol || '?')}</b> · ${esc(v.printing || 'printing unknown')}</span><span class="muted" style="margin:0;font-size:13px">${v.entries.length.toLocaleString()} entries</span></div>`).join('') +
    `<p class="hint" style="margin:8px 0 0">${total.toLocaleString()} entries · loaded ${new Date(SRC.importedAt).toLocaleDateString()}</p>`;
  $('appVersion').textContent = `Version ${APP_VERSION}`;
}
async function importPdfs(files, progEl) {
  files = [...files].filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (!files.length) return toast('Choose PDF files');
  const pdfjs = await import('./vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  const parsed = [];
  backdrop.pause();
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      progEl.innerHTML = progress(`Reading ${f.name}…`, 0);
      const data = new Uint8Array(await f.arrayBuffer());
      const task = pdfjs.getDocument({ data, verbosity: 0 });
      const doc = await task.promise;
      const v = await parseVolume(doc, (d, t) => { progEl.innerHTML = progress(`Reading ${f.name} — page ${d} of ${t} (file ${i + 1} of ${files.length})`, d / t); });
      try { await (doc.cleanup?.() ?? null); await task.destroy(); } catch {}
      if (!v.entries.length) throw new Error(`${f.name} doesn’t look like an Insight volume.`);
      v.file = f.name;
      if (!v.vol) v.vol = (f.name.match(/it-?\d/i) || ['it-' + (i + 1)])[0].toLowerCase().replace('it', 'it-').replace('--', '-');
      parsed.push(v);
    }
    progEl.innerHTML = progress('Building connections…', 1);
    await new Promise(r => setTimeout(r, 30));
    // keep volumes that weren't replaced
    const vols = [...(SRC?.vols || []).filter(o => !parsed.some(p => p.vol === o.vol)), ...parsed].sort((a, b) => a.vol.localeCompare(b.vol));
    vols.forEach(v => v.entries.forEach(e => (e.vol = v.vol)));
    const ix = buildIndex(vols.map(v => ({ vol: v.vol, entries: v.entries })));
    const src = { format: INDEX_FORMAT, vols, importedAt: Date.now() };
    await DB.set('source', src);
    const stored = { mentions: ix.mentions, links: ix.links, names: ix.names, aliases: ix.aliases };
    await DB.set('index', stored);
    SRC = src; IX = prepareIndex(SRC, stored);
    progEl.innerHTML = '';
    toast(`Loaded ${parsed.map(p => p.vol).join(' and ')}`);
    try { navigator.storage?.persist?.(); } catch {}
    show('vHome');
  } catch (err) {
    console.error(err);
    progEl.innerHTML = `<p class="err">${esc(err.message || 'Something went wrong reading the PDF.')}</p>`;
  } finally { backdrop.resume(); }
}
function progress(text, f) { return `<div class="prog"><div class="bar-o"><div class="bar-i" style="width:${Math.round(f * 100)}%"></div></div><div class="pt">${esc(text)}</div><div class="pt">Keep the app open until this finishes.</div></div>`; }
$('filePdf').onchange = ev => { const f = ev.target.files; importPdfs(f, $('importProgress')); ev.target.value = ''; };
$('filePdf2').onchange = ev => { const f = ev.target.files; importPdfs(f, $('importProgress2')); ev.target.value = ''; };

// ---------------------------------------------------------------- start
(async function boot() {
  try {
    const src = await DB.get('source');
    const ix = await DB.get('index');
    if (src && ix && src.format === INDEX_FORMAT) { SRC = src; IX = prepareIndex(SRC, ix); }
  } catch (e) { console.error(e); }
  let lg = null; try { lg = localStorage.getItem('legend'); } catch {}
  if (lg === '0' || (lg === null && !wide())) $('legend').classList.remove('open');
  window.__irt = { get T() { return T; }, graph, nodeLabel };
  show(SRC ? 'vHome' : 'vWelcome');
  // on this PC (localhost) skip the offline cache so every revision shows up right away
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    if (local) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    else navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
