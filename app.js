// Insight Research Tree — app
import { parseVolume, buildIndex, extractRefs, refChapter, nameKey, titleToName, INDEX_FORMAT } from './parser.js';
import { createGraph, startBackdrop } from './graph.js';
import { importGoodLand, buildLookup, matchPlaces, bestRef, mapForPage } from './goodland.js';
import { createMapView } from './mapui.js';
import { createTimeline } from './timeline.js';
import { PEOPLE } from './chronology.js';

const APP_VERSION = '1.8';
const BRANCH_LIMIT = 16;   // ask to focus when an entry has more new connections than this
const HUB_BATCH = 12;      // entries shown on a category branch before "+N more"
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
  applyCategories(entries);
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
  // "Jesus" in a passage may mean JESUS CHRIST: a person's first name also points to the full-name entry
  entries.forEach((e, ei) => e.subs.forEach((s, si) => {
    if (s.type !== 'person') return;
    const parts = nameKey(e.name).split(' ');
    if (parts.length < 2 || parts[0].length < 3 || /^(the|son|sons|house)$/.test(parts[0])) return;
    const list = ix.byName.get(parts[0]);
    if (list && !list.some(([a, b]) => a === ei && b === si)) list.push([ei, si]);
  }));
  ix.searchList = [...ix.byName.keys()].sort();
  return ix;
}
const sub = ([ei, si]) => IX.entries[ei].subs[si];
const entry = ([ei]) => IX.entries[ei];
const allOptions = k => IX.byName.get(k) || [];
// for branching, prefer people and places over books and topics that share the name
const PROPER = new Set(['person', 'place', 'peoples']);
const options = k => { const all = allOptions(k); const pp = all.filter(o => PROPER.has(sub(o).type)); return pp.length ? pp : all; };
// categories, in the order their branches appear
const CATS = [
  { id: 'family', label: 'Family' }, { id: 'person', label: 'People' }, { id: 'place', label: 'Places' },
  { id: 'peoples', label: 'Peoples & nations' }, { id: 'things', label: 'Things' },
  { id: 'time', label: 'Time & festivals' }, { id: 'teachings', label: 'Teachings & topics' },
];
const CAT = Object.fromEntries(CATS.map(c => [c.id, c]));
// sub-groups inside each category: [id, label, test on the entry's description]
const NEVER = /(?!)/;
const SUBS = {
  family: [['children', 'Children & descendants'], ['spouse', 'Spouses'], ['parents', 'Parents & ancestors'], ['siblings', 'Brothers & sisters'], ['inlaws', 'In-laws'], ['relatives', 'Other relatives']],
  // sub-branches marked /(?!)/ are filled from the built-in list only (reference.json "subs")
  person: [['god', 'God, Christ & angels', NEVER], ['patriarchs', 'Patriarchs & early families', NEVER], ['rulers', 'Kings, judges & rulers', /\b(king|queen|pharaoh|emperor|governor|ruler|prince|princess|chieftain|sheik|tetrarch|proconsul|judge)\b/i],
    ['prophets', 'Prophets', /\b(prophet|prophetess|seer)\b/i], ['priests', 'Priests & Levites', /\b(priest|priests|levite|levites)\b/i],
    ['apostles', 'Apostles & disciples', /\b(apostle|disciple|christian|evangelizer)\b/i],
    ['officials', 'Warriors & officials', /\b(warrior|mighty man|commander|captain|official|servant|scribe|steward|counselor|army chief)\b/i], ['others', 'Others']],
  place: [['cities', 'Cities & towns', /\b(city|cities|town|village|site|fortress|stronghold|capital|seaport|port)\b/i],
    ['regions', 'Regions & lands', /\b(land|region|territory|district|country|kingdom|province|empire|domain)\b/i],
    ['mountains', 'Mountains & hills', /\b(mountain|mount|hill|hills|ridge|range)\b/i],
    ['waters', 'Rivers, seas & springs', /\b(river|sea|lake|spring|well|pool|torrent|wadi|brook|stream|waters)\b/i],
    ['wilds', 'Valleys & wildernesses', /\b(valley|plain|wilderness|desert)\b/i], ['otherplaces', 'Other places']],
  peoples: [['tribes', 'Tribes of Israel', /\btribe of israel|\btribe that|\bisraelite tribe|\btribe descended from (?:the )?(?:son|sons) of jacob/i], ['families', 'Israelite families & clans', NEVER],
    ['locals', 'Home towns & designations', /^(an? |the )?(inhabitant|resident|native)\b/i], ['nations', 'Nations, peoples & groups']],
  things: [['animals', 'Animals', /\b(animal|bird|beast|insect|fish|reptile|serpent|snake|lizard|livestock|creature)(?:e?s)?\b/i],
    ['plants', 'Plants & food', /\b(plant|tree|herb|shrub|bush|flower|grain|cereal|crop|vine|fruit|nut|reed|grass|food|bread|wine|oil|spice|honey|milk|cake)(?:e?s)?\b/i],
    ['materials', 'Materials & gems', /\b(stone|gem|jewel|metal|mineral|wood|timber|cloth|fabric|linen|wool|leather|dye|color|resin|gum|salt|perfume|ointment|incense)(?:e?s)?\b/i],
    ['measures', 'Measures & money', /\b(measure|unit|weight|coin|money|currency)\b/i],
    ['nature', 'Nature, land & sky', NEVER], ['body', 'Body & health', NEVER],
    ['objects', 'Objects & buildings', /./]],
  time: [['months', 'Months', /\bmonth\b/i], ['festivals', 'Festivals', /\b(festival|feast|passover|pentecost|sabbath|jubilee|atonement)\b/i], ['othertime', 'Other times']],
  teachings: [['spirits', 'God, Christ & angels', NEVER], ['prophecy', 'Prophecy & the Kingdom', NEVER],
    ['scripture', 'Bible books & writing', /\b(BOOKS? OF|LETTERS? (TO|OF)|GOOD NEWS ACCORDING TO)\b|letter (of|in) the Hebrew alphabet/],
    ['laws', 'Customs, laws & daily life', /\b(custom|law|laws|practice|ceremony|rite|marriage|vow|covenant|legal|inheritance)\b/i],
    ['worship', 'Worship', /\b(worship|god|gods|sacrifice|offering|temple|prayer|idol|holy|sacred)\b/i],
    ['conduct', 'Qualities & conduct', /\b(quality|conduct|virtue|attitude|disposition|love|kindness|pride|sin|righteous|wicked|faith|humility|loyal|integrity|anger|fear)\b/i],
    ['roles', 'Offices & roles', /\b(office|position|title|overseer|older man|elder|ruler|servant)\b/i], ['othertopics', 'Other topics']],
};
function subOf(cat, target, rel) {
  const list = SUBS[cat]; if (!list) return null;
  if (cat === 'family') return kinCategory(rel || 'relative');
  // a name that several entries share ("G|…"): use the pinned sub-branch of the one in this category
  let pk = target && target.replace(/^S\|/, '');
  if (target?.startsWith('G|')) { const o = options(target.slice(2)).find(o => sub(o).type === cat); pk = o ? specKey(o).slice(2) : null; }
  const pin = pk && pinnedSub(pk);
  if (pin && list.some(s => s[0] === pin)) return pin;
  const r = resolve(target); const d = r ? (sub(r).desc || '') + ' ' + entry(r).title : '';
  for (const [id, , re] of list) if (!re || re.test(d)) return id;
  return list[list.length - 1][0];
}
const subLabel = (cat, id) => (SUBS[cat] || []).find(s => s[0] === id)?.[1] || id;
function nameType(k) {
  const c = {};
  for (const o of options(k)) { const t = sub(o).type; c[t] = (c[t] || 0) + 1; }
  return Object.entries(c).sort((x, y) => y[1] - x[1] || (PROPER.has(y[0]) - PROPER.has(x[0])))[0]?.[0] || 'teachings';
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
const isQuery = k => k.startsWith('Q|');
const isCat = k => k.startsWith('C|');
const isHub = k => isQuery(k) || isCat(k);
// the entry a node really hangs from (category and search branches sit between a node and its results)
const realParent = k => { let p = T?.nodes[k]?.par; while (p && isHub(p)) p = T.nodes[p]?.par; return p; };
function nodeLabel(key) {
  if (key.startsWith('M|')) return '';
  if (isQuery(key)) return '“' + (T?.nodes[key]?.query || key.split('|').pop()) + '”';
  if (isCat(key)) { const n = T?.nodes[key]; if (n?.subcat) return subLabel(n.cat, n.subcat); return CAT[n?.cat || key.split('|').pop()]?.label || 'Group'; }
  const r = resolve(key);
  if (r) { const e = entry(r), s = sub(r); return displayName(e) + (s.n ? ' ' + s.n.replace(/\s/g, '') : ''); }
  if (key.startsWith('G|')) { const o = options(key.slice(2))[0]; return o ? displayName(entry(o)) : key.slice(2); }
  return key.split('|')[1] || '?';
}
function nodeType(key) {
  if (isQuery(key)) return 'query';
  if (isCat(key)) return T?.nodes[key]?.cat || key.split('|').pop();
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
const VIEWS = ['vHome', 'vSearch', 'vTree', 'vSettings', 'vWelcome', 'vMap', 'vTimeline'];
let view = 'vHome', prevView = 'vHome';
function show(v) {
  if (v !== view) prevView = view;
  view = v;
  VIEWS.forEach(x => ($(x).hidden = x !== v));
  $('btnBack').hidden = v === 'vHome' || v === 'vWelcome';
  $('btnSave').hidden = v !== 'vTree';
  $('btnPanel').hidden = (v !== 'vTree' && v !== 'vMap') || wide();
  $('btnSettings').hidden = v === 'vSettings';
  if (v === 'vHome') { $('title').textContent = 'Insight Research Tree'; renderSaved(); }
  if (v === 'vSearch') $('title').textContent = 'New search';
  if (v === 'vSettings') { $('title').textContent = 'Settings'; renderSource(); renderGl(); renderCorr(); }
  if (v === 'vWelcome') $('title').textContent = 'Insight Research Tree';
  if (v === 'vMap') { $('title').textContent = 'See the Good Land'; setTimeout(() => mapView.start(), 30); }
  if (v === 'vTimeline') $('title').textContent = 'Timeline';
  if (v !== 'vTree') $('panel').classList.remove('open');
  if (v !== 'vMap') $('mapPanel').classList.remove('open');
  graph?.setRunning(v === 'vTree');
  // the docked timeline comes back the way it was left
  if (v === 'vTree') setTimeout(() => { let want = false; try { want = !!localStorage.getItem('irt-dock'); } catch {} if (want && !dockOn()) setDock(true); else refreshDock(); }, 60);
}
$('btnBack').onclick = () => {
  if (view === 'vMap' && prevView === 'vTree' && T) return show('vTree');
  if (view === 'vTimeline' && T) return show('vTree');
  if (view === 'vSettings' && prevView === 'vMap' && GL) return show('vMap');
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
  const typeRank = n => (PROPER.has(nameType(n)) ? 0 : 1);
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

// ---------------------------------------------------------------- family and concept search
const KIN_WORDS = {
  children: ['son', 'sons', 'daughter', 'daughters', 'child', 'children', 'offspring', 'firstborn', 'grandson', 'grandsons', 'granddaughter', 'descendant', 'descendants', 'heir'],
  spouse: ['wife', 'wives', 'husband', 'concubine', 'concubines', 'widow', 'married', 'bride', 'spouse'],
  parents: ['father', 'mother', 'parents', 'forefather', 'forefathers', 'ancestor', 'ancestors', 'ancestress', 'grandfather', 'grandmother', 'progenitor'],
  siblings: ['brother', 'brothers', 'sister', 'sisters', 'twin', 'half brother', 'half sister'],
  inlaws: ['father-in-law', 'mother-in-law', 'son-in-law', 'daughter-in-law', 'brother-in-law', 'sister-in-law', 'daughters-in-law', 'sons-in-law'],
  relatives: ['uncle', 'aunt', 'nephew', 'niece', 'cousin', 'kinsman', 'relative', 'relatives', 'repurchaser'],
};
const KIN_ALL = Object.values(KIN_WORDS).flat();
const KIN_RE = new RegExp('\\b(' + [...KIN_ALL].sort((x, y) => y.length - x.length).map(w => w.replace(/[-\s]/g, '[-\\s]')).join('|') + ')\\b', 'i');
const KIN_LABEL_CAT = { parent: 'parents', child: 'children', spouse: 'spouse', sibling: 'siblings', 'in-law': 'inlaws', relative: 'relatives',
  grandparent: 'parents', grandchild: 'children', 'great-grandson': 'children', 'great-granddaughter': 'children', 'great-grandchild': 'children', 'great-grandparent': 'parents',
  'firstborn son': 'children', 'adoptive son': 'children', 'adoptive child': 'children', 'adoptive father': 'parents', 'adoptive mother': 'parents', 'adoptive parent': 'parents',
  'child-in-law': 'inlaws', 'parent-in-law': 'inlaws', 'sibling-in-law': 'inlaws', 'stepdaughter': 'children', 'stepfather': 'parents' };
const kinCategory = w => KIN_LABEL_CAT[w] || Object.entries(KIN_WORDS).find(([, l]) => l.includes(w.toLowerCase().replace(/\s+/, ' ')))?.[0] || 'relatives';
const sentencesOf = t => t.split(/(?<=[.!?”])\s+(?=[A-Z“(])/);
const nameRe = n => new RegExp('\\b' + reEsc(n) + '(?:’s|\'s)?\\b');

// Is this person family to the parent? Only tight phrasings count:
// "her mother-in-law Naomi", "Naomi, her mother-in-law", "married Mahlon", "Mother-in-law of Ruth".
const INVERSE = { children: 'parent', parents: 'child', spouse: 'spouse', siblings: 'sibling', inlaws: 'in-law', relatives: 'relative' };
const KIN_ALT = [...KIN_ALL].sort((x, y) => y.length - x.length).map(w => w.replace(/[-\s]/g, '[-\\s]')).join('|');
const isGroup = s => /^(the|all the|an?)?\s*(tribe|descendants|nation|people|family|families|clan|inhabitants)\b/i.test(s.desc || '');
// ---- built-in reference list and your corrections -----------------------------------------
// reference.json: a category for every Insight entry, family links and whether a person is a man or a woman.
// Corrections made in the app sit on top of it and are kept on this device (Settings → Corrections).
let REF = null, CORR = { v: 1, cats: {}, subs: {}, fam: {}, g: {}, log: [] };
// sub-branch chosen in a correction (or pinned in the built-in list): 'conduct', 'objects', …
const pinnedSub = k => CORR.subs?.[k] || REF?.subs?.[k] || null;
const CAT_LETTER = { p: 'person', l: 'place', n: 'peoples', t: 'things', d: 'time', k: 'teachings' };
const refKey = (e, s) => e.title + '|' + (s.n || '');
function applyCategories(entries = IX?.entries) {
  if (!entries) return;
  for (const e of entries) for (const s of e.subs) {
    if (s._t0 === undefined) s._t0 = s.type;
    const k = refKey(e, s);
    s.type = CORR.cats[k] || (REF && CAT_LETTER[REF.cats[k]]) || s._t0;
  }
}
const REL_INV = {
  son: 'parent', daughter: 'parent', 'firstborn son': 'parent', firstborn: 'parent', child: 'parent', father: 'child', mother: 'child', parent: 'child',
  husband: 'spouse', wife: 'spouse', concubine: 'spouse', spouse: 'spouse', brother: 'sibling', sister: 'sibling', sibling: 'sibling',
  grandson: 'grandparent', granddaughter: 'grandparent', grandchild: 'grandparent', grandfather: 'grandchild', grandmother: 'grandchild', grandparent: 'grandchild',
  nephew: 'uncle', niece: 'uncle', uncle: 'nephew', aunt: 'nephew',
  'father-in-law': 'child-in-law', 'mother-in-law': 'child-in-law', 'son-in-law': 'parent-in-law', 'daughter-in-law': 'parent-in-law',
  'brother-in-law': 'sibling-in-law', 'sister-in-law': 'sibling-in-law', 'in-law': 'in-law',
  ancestor: 'descendant', descendant: 'ancestor', 'great-grandson': 'great-grandparent', 'great-granddaughter': 'great-grandparent', 'great-grandparent': 'great-grandchild', relative: 'relative', 'adoptive son': 'adoptive parent', 'adoptive father': 'adoptive child',
};
const REL_GEN = { parent: ['father', 'mother'], child: ['son', 'daughter'], spouse: ['husband', 'wife'], sibling: ['brother', 'sister'], grandparent: ['grandfather', 'grandmother'],
  grandchild: ['grandson', 'granddaughter'], uncle: ['uncle', 'aunt'], nephew: ['nephew', 'niece'], 'child-in-law': ['son-in-law', 'daughter-in-law'],
  'parent-in-law': ['father-in-law', 'mother-in-law'], 'great-grandparent': ['great-grandfather', 'great-grandmother'], 'great-grandchild': ['great-grandson', 'great-granddaughter'], 'sibling-in-law': ['brother-in-law', 'sister-in-law'], 'adoptive parent': ['adoptive father', 'adoptive mother'], 'adoptive child': ['adoptive son', 'adoptive daughter'] };
const genderOf = k => CORR.g[k] || REF?.g?.[k] || null;
// "X is Y's son" turned around: what Y is to X, by Y's gender
function relInverse(label, whoKey) {
  const inv = REL_INV[label]; if (!inv) return 'relative';
  const g = genderOf(whoKey), pair = REL_GEN[inv];
  return pair ? (g === 'm' ? pair[0] : g === 'f' ? pair[1] : inv) : inv;
}
// what childKey is to parentKey (keys without "S|"), or null; undefined when the lists say nothing
function famLabel(p, c) {
  const cp = CORR.fam[p]; if (cp && c in cp) return cp[c];
  const cc = CORR.fam[c]; if (cc && p in cc) return cc[p] === null ? null : relInverse(cc[p], c);
  const rp = REF?.fam?.[p]; if (rp && rp[c]) return rp[c];
  const rc = REF?.fam?.[c]; if (rc && rc[p]) return relInverse(rc[p], c);
  return undefined;
}
function familyOf(p) {
  // every relative of p from the reference list and corrections, both directions
  const out = new Map();
  for (const [c, l] of Object.entries(REF?.fam?.[p] || {})) out.set(c, l);
  for (const [o, v] of Object.entries(REF?.fam || {})) if (v[p] && !out.has(o)) out.set(o, relInverse(v[p], o));
  for (const [o, v] of Object.entries(CORR.fam)) if (o !== p && p in v) { if (v[p] === null) out.delete(o); else out.set(o, relInverse(v[p], o)); }
  for (const [c, l] of Object.entries(CORR.fam[p] || {})) { if (l === null) out.delete(c); else out.set(c, l); }
  return out;
}
function kinship(parentKey, childKey) {
  if (REF) { const l = famLabel(parentKey.replace(/^S\|/, ''), childKey.replace(/^S\|/, '')); return l || null; }
  return kinshipGuess(parentKey, childKey);
}
function kinshipGuess(parentKey, childKey) {
  const pr = resolve(parentKey), cr = resolve(childKey);
  if (!pr || !cr || sub(pr).type !== 'person' || sub(cr).type !== 'person') return null;
  if (isGroup(sub(pr)) || isGroup(sub(cr))) return null;
  const variants = r => { const n = displayName(entry(r)); const f = n.split(' ')[0]; return f !== n && f.length > 2 && !/^(The|Son|House)$/.test(f) ? `(?:${reEsc(n)}|${reEsc(f)})` : reEsc(n); };
  const C = variants(cr), P = variants(pr);
  // "her" only points back to a woman, "his" to a man
  const female = /\b(woman|wife|daughter|mother|sister|widow|prostitute|harlot|queen|princess|prophetess|moabitess|jewess|she|her)\b/i.test(sub(pr).desc || '');
  const POS = `(?:${female ? 'her' : 'his'}|${P}’s|${P}'s)`;
  const END = `(?![-\\w])(?!\\s+of\\b)(?!,?\\s+(?:and\\s+)?[A-Z])`;
  const R = (src) => new RegExp(src, 'i');
  const tests = [
    // most reliable first: what each entry's opening line says ("Mother-in-law of Ruth")
    // (skip "…Mahlon the husband of Ruth": there the kinship belongs to Mahlon)
    // "son of David’s sister Zeruiah" is a nephew, not a son
    { re: R(`\\b(?:sons?|daughters?)\\s+of\\s+${P}(?:’s|'s)\\s+(?:half\\s+)?(?:sister|brother)\\b`), where: 'cdesc', dir: 1, fixed: 'nephew' },
    { re: R(`\\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|youngest|eldest|oldest|one|last)\\s+of\\s+${P}(?:’s|'s)\\s+(?:[\\w-]+\\s+){0,2}?(sons|daughters|wives|brothers|sisters)\\b`), where: 'cdesc', dir: 1, plural: true },
    { re: R(`(?<!\\bof\\s)\\b${P}(?:’s|'s)\\s+(?:(?!(?:sons?|daughters?|child|by|his|her|of)\\b)[a-z]+\\s+){0,4}?(wife|husband|concubine)\\b`), where: 'cdesc', dir: 1 },
    { re: R(`\\b(sons?|daughters?|children)\\s+born\\s+to\\s+${P}\\b`), where: 'cdesc', dir: 1, plural: true },
    { re: R(`^(?:(?:The|A|An|King|Queen)\\s+)*${P}(?:’s|'s)\\s+(?:[a-z]+\\s+)?(${KIN_ALT})(?![-\\w])`), where: 'cdesc', dir: 1 },
    { re: R(`\\b(?:later\\s+|then\\s+)?married\\s+to\\s+${P}\\b`), where: 'c', dir: 1, fixed: 'spouse', subject: true },
    { re: R(`\\b(${KIN_ALT})\\s+of\\s+(?:King\\s+|Queen\\s+)?${P}\\b(?![’']s)`), where: 'cdesc', dir: 1, owner: true },
    { re: R(`\\b(${KIN_ALT})\\s+of\\s+${C}\\b(?![’']s)`), where: 'pdesc', dir: -1, owner: true },
    { re: R(`\\b(married|wife of|husband of|widow of)\\s+${C}\\b`), where: 'pdesc', dir: 1, fixed: 'spouse', owner: true },
    { re: R(`\\b(married|wife of|husband of|widow of)\\s+${P}\\b`), where: 'cdesc', dir: 1, fixed: 'spouse', owner: true },
    // "Boaz … married Ruth", "Ruth … married Mahlon"
    // (case-sensitive, and no other name may sit between the two)
    { re: new RegExp(`\\b${P}\\b(?:(?![A-Z][a-z])(?!\\b(?:she|he|his|her|widow|wife|husband)\\b)[^.;]){0,70}?\\b(?:married|marries|marry|took as (?:his|her) (?:wife|husband))\\s+${C}\\b`), where: 'p', dir: 1, fixed: 'spouse' },
    { re: new RegExp(`\\b${C}\\b(?:(?![A-Z][a-z])(?!\\b(?:she|he|his|her|widow|wife|husband)\\b)[^.;]){0,70}?\\b(?:married|marries|marry)\\s+${P}\\b`), where: 'pc', dir: 1, fixed: 'spouse' },
    { re: new RegExp(`\\b${C}\\b(?:(?![A-Z][a-z])[^.;]){0,40}?\\bbecame\\s+(?:the\\s+)?(?:wife|husband)\\s+of\\s+${P}\\b`), where: 'pc', dir: 1, fixed: 'spouse' },
    { re: new RegExp(`\\b${C}\\b(?:(?![A-Z][a-z])[^.;]){0,40}?\\bbecame\\s+${P}(?:’s|'s)\\s+(?:wife|husband)\\b`), where: 'pc', dir: 1, fixed: 'spouse' },
    { re: new RegExp(`\\b${C}\\b(?:(?![A-Z][a-z])[^.;]){0,30}?\\bbecame\\s+(?:his|her)\\s+(?:wife|husband)\\b`), where: 'p', dir: 1, fixed: 'spouse' },
    // then tight phrasings inside the parent's entry
    { re: R(`\\b${POS}\\s+(?:[a-z]+\\s+)?(${KIN_ALT})(?![-\\w]),?\\s+${C}\\b`), where: 'p', dir: 1 },
    { re: R(`\\b${C},\\s+${POS}\\s+(${KIN_ALT})${END}`), where: 'p', dir: 1 },
    { re: R(`\\b${C}(?:’s|'s)\\s+(${KIN_ALT})(?![-\\w]),?\\s+${P}\\b`), where: 'p', dir: -1 },
    // and inside the child's entry ("David’s son Solomon", "Solomon, David’s son")
    { re: R(`\\b${P}(?:’s|'s)\\s+(?:[a-z]+\\s+)?(${KIN_ALT})(?![-\\w]),?\\s+${C}\\b`), where: 'c', dir: 1 },
    { re: R(`\\b${C},\\s+${P}(?:’s|'s)\\s+(${KIN_ALT})${END}`), where: 'c', dir: 1 },
  ];
  const texts = {
    p: parasMentioning(pr, keyName(childKey)).map(p => p.t),
    pdesc: [sub(pr).desc || ''],
    cdesc: [sub(cr).desc || ''],
    c: sub(cr).paras.slice(0, 2).map(p => p.t),
  };
  texts.pc = [...texts.p, ...texts.c];
  const pName = displayName(entry(pr));
  const cFemale = /\b(woman|wife|daughter|mother|sister|widow|prostitute|harlot|queen|princess|prophetess|moabitess|jewess|she|her)\b/i.test(sub(cr).desc || '');
  const inverse = w => {
    if (/^(ancestor|ancestors|ancestress|forefather|forefathers|progenitor)$/.test(w)) return 'descendant';
    if (/^(descendant|descendants|grandson|grandsons|granddaughter|offspring)$/.test(w)) return /grand/.test(w) ? (cFemale ? 'grandmother' : 'grandfather') : 'ancestor';
    const c = kinCategory(w);
    return { children: cFemale ? 'mother' : 'father', parents: cFemale ? 'daughter' : 'son', spouse: cFemale ? 'wife' : 'husband', siblings: cFemale ? 'sister' : 'brother' }[c] || INVERSE[c];
  };
  const found = [];
  const pick = () => { const f = found.find(f => kinCategory(f) === 'spouse') || found[0] || null; return f === 'spouse' ? (cFemale ? 'wife' : 'husband') : f; };
  for (const t of tests) for (const text of texts[t.where]) {
    const m = text.match(t.re); if (!m) continue;
    // "…Mahlon the husband of Ruth": a name right before the kinship word owns it
    if (t.owner && m.index > 0) {
      const w = (text.slice(0, m.index).match(/\b([A-Z][a-z]+(?:-[a-z]+)?),?\s(?:the\s)?$/) || [])[1];
      const own = displayName(entry(t.where === 'cdesc' ? cr : pr)).split(' ');
      if (w && !own.includes(w) && (IX.byName.get(nameKey(w)) || []).some(o => sub(o).type === 'person')) continue;
    }
    // "her"/"his" must point back to the parent: no other name may stand between them in the sentence
    if (t.where === 'p' && !t.fixed && /^(?:his|her)\b/i.test(m[0].replace(/^\W+/, '')) ) {
      const before = text.slice(0, m.index); const sent = before.slice(Math.max(before.lastIndexOf('. '), before.lastIndexOf('; ')) + 1);
      const names = (sent.match(/\b[A-Z][a-z]+\b/g) || []).filter(w => !/^(The|A|An|In|On|At|When|After|Then|While|But|And|As|With|So|Later|This|That|However|Since|Because|Although|Her|His|She|He)$/.test(w));
      if (names.length && names[names.length - 1] !== pName && names[names.length - 1] !== pName.split(' ')[0]) continue;
    }
    // "…later married to David": the sentence must be about the child, with no other name before it
    if (t.subject) {
      const before = text.slice(0, m.index); const sent = before.slice(Math.max(before.lastIndexOf('. '), before.lastIndexOf('; ')) + 1);
      if (/\b(she|he|his|her|widow|wife|daughter|son)\b/i.test(sent) || (sent.match(/\b[A-Z][a-z]+\b/g) || []).some(w => !displayName(entry(cr)).split(' ').includes(w) && !/^(The|First|Later|Then|After|She|He)$/.test(w))) continue;
    }
    if (t.fixed) { found.push(t.fixed === 'nephew' && /^\W*(?:a\s+|the\s+)?daughter/i.test(sub(cr).desc || '') ? 'niece' : t.fixed); break; }
    let w = m[1].toLowerCase().replace(/\s+/g, ' ');
    if (t.plural) w = { sons: 'son', daughters: 'daughter', wives: 'wife', brothers: 'brother', sisters: 'sister', children: 'child' }[w] || w;
    found.push(t.dir > 0 ? w : inverse(w));
    break;
  }
  return pick();
}

// Concepts the "something specific" search understands, beyond the literal word
const CONCEPTS = [
  { keys: ['family', 'families', 'relatives', 'relative', 'kin', 'kinsman', 'relations', 'household'], kin: Object.keys(KIN_WORDS) },
  { keys: ['son', 'sons', 'child', 'children', 'offspring', 'descendant', 'descendants', 'daughter', 'daughters', 'heir', 'heirs'], kin: ['children'] },
  { keys: ['wife', 'wives', 'husband', 'husbands', 'spouse', 'married', 'marriage', 'marry', 'concubine'], kin: ['spouse'] },
  { keys: ['father', 'fathers', 'mother', 'mothers', 'parent', 'parents', 'ancestor', 'ancestors', 'forefather', 'forefathers'], kin: ['parents'] },
  { keys: ['brother', 'brothers', 'sister', 'sisters', 'sibling', 'siblings', 'twin'], kin: ['siblings'] },
  { keys: ['in-law', 'in-laws', 'inlaws', 'inlaw'], kin: ['inlaws'] },
  { keys: ['home', 'hometown', 'house', 'lived', 'live', 'dwelt', 'dwelling', 'birthplace', 'born', 'native', 'resided', 'settled'], words: ['home', 'hometown', 'house', 'household', 'lived', 'living', 'dwelt', 'dwelling', 'resided', 'settled', 'born', 'birthplace', 'native', 'from'], prefer: 'place' },
  { keys: ['death', 'died', 'die', 'dead', 'burial', 'buried', 'tomb', 'grave', 'killed', 'murder'], words: ['died', 'death', 'dead', 'buried', 'burial', 'tomb', 'grave', 'killed', 'slain', 'put to death', 'executed', 'murdered'] },
  { keys: ['war', 'battle', 'fight', 'fought', 'army', 'enemy', 'enemies', 'conquest', 'defeat'], words: ['war', 'battle', 'fought', 'fight', 'army', 'armies', 'defeated', 'struck down', 'captured', 'conquered', 'besieged', 'enemy', 'enemies', 'warriors'] },
  { keys: ['king', 'kings', 'rule', 'ruler', 'reign', 'kingdom', 'throne', 'royal'], words: ['king', 'kings', 'reign', 'reigned', 'ruled', 'ruler', 'kingdom', 'throne', 'royal', 'kingship'] },
  { keys: ['worship', 'temple', 'altar', 'sacrifice', 'idol', 'idols', 'god', 'gods', 'priest', 'priests'], words: ['temple', 'worship', 'altar', 'sacrifice', 'sacrifices', 'idol', 'idols', 'idolatry', 'priest', 'priests', 'sanctuary', 'tabernacle', 'offering'] },
  { keys: ['travel', 'journey', 'trip', 'route', 'went', 'fled', 'flee', 'exile'], words: ['journey', 'journeyed', 'traveled', 'went', 'fled', 'returned', 'came to', 'set out', 'exile', 'route', 'moved'] },
  { keys: ['prophecy', 'prophet', 'prophecies', 'prophesied', 'vision', 'dream'], words: ['prophecy', 'prophesied', 'prophet', 'prophets', 'vision', 'dream', 'foretold', 'fulfilled', 'fulfillment'] },
];
// simple word forms: harvest -> harvests/harvested/harvesting
const wordForms = w => { const b = w.replace(/(ies|es|s|ed|ing)$/, ''); return [...new Set([w, b, b + 's', b + 'es', b + 'ed', b + 'ing', b.replace(/y$/, 'ies')])].filter(x => x.length > 1); };
function parseQuery(raw) {
  const words = raw.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const kin = new Set(), terms = new Set(); let prefer = null;
  for (const w of words) {
    const c = CONCEPTS.find(c => c.keys.includes(w));
    if (c) { (c.kin || []).forEach(k => kin.add(k)); (c.words || []).forEach(x => terms.add(x)); if (c.prefer) prefer = c.prefer; if (c.kin) KIN_WORDS[c.kin[0]] && c.kin.forEach(k => KIN_WORDS[k].forEach(x => terms.add(x))); }
    wordForms(w).forEach(x => terms.add(x));
  }
  // a query made only of family words ("family", "sons") looks for people only
  const onlyKin = words.every(w => CONCEPTS.some(c => c.kin && c.keys.includes(w)));
  return { kin, terms: [...terms], prefer, onlyKin };
}
// connections of a node that match the query, with the sentences that show why
function findSpecific(key, raw) {
  const r = resolve(key); if (!r) return [];
  const q = parseQuery(raw);
  const termRe = q.terms.length ? new RegExp('\\b(' + q.terms.map(reEsc).sort((x, y) => y.length - x.length).join('|') + ')\\b', 'i') : null;
  const out = [];
  for (const c of connections(key)) {
    const target = resolveName(c.k, key).key;
    const name = nodeLabel(target).replace(/\s+\d.*$/, '');
    let score = 0, hits = [], why = '';
    if (q.kin.size && c.type === 'person') {
      const k = resolve(target) ? kinship(key, target) : null;
      if (k && q.kin.has(kinCategory(k))) { score += 5; why = k; }
    }
    const kinOnly = q.kin.size && q.onlyKin;
    if (kinOnly && c.type !== 'person') continue;
    if (termRe) for (const p of parasMentioning(r, c.k)) for (const s of sentencesOf(p.t)) {
      const m = s.match(nameRe(name)); if (!m) continue;
      // for family words, the word has to sit right beside the name; other words anywhere in the sentence
      const zone = kinOnly ? s.slice(Math.max(0, m.index - 45), m.index + name.length + 45) : s;
      if (termRe.test(zone)) { score += 2; if (hits.length < 3) hits.push({ s, p }); }
    }
    if (c.k.includes(raw.toLowerCase())) score += 3;
    if (q.prefer && c.type === q.prefer) score += score ? 1 : 0;
    if (score > 0) out.push({ k: c.k, target, score, hits, why });
  }
  return out.sort((x, y) => y.score - x.score);
}

const graph = createGraph($('graphCanvas'), {
  label: k => k.startsWith('M|') ? 'more' : nodeLabel(k),
  type: k => nodeType(k),
  flags: k => nodeFlags(k),
  bottomInset: () => dockH() + ($('status').classList.contains('down') ? 56 : ($('status').offsetHeight || 0) + 18),
  leftInset: () => $('legend').classList.contains('open') && wide() ? $('legend').offsetWidth + 18 : 0,
  onTapNode: k => tap(k),
  onDoubleTap: k => { if (!k.startsWith('M|') && !k.startsWith('G|')) branch(k); },
  onTapEdge: (a, b) => tapEdge(a, b),
  onDragEnd: () => autosave(),
  onCamera: c => backdrop?.parallax(c.x, c.y),
  // family first, so relatives sit together around their person
  group: k => T?.nodes[k]?.rel ? 0 : isQuery(k) ? 2 : k.startsWith('M|') ? 3 : 1,
  // when a search branch is selected, everything else steps back
  isolate: k => {
    let q = k; while (q && !isQuery(q)) q = T?.nodes[q]?.par;
    if (!q) return null;
    const keep = new Set(); let p = q; while (p) { keep.add(p); p = T.nodes[p]?.par; }
    const stack = [q]; while (stack.length) { const c = stack.pop(); keep.add(c); for (const x in T.nodes) if (T.nodes[x].par === c) stack.push(x); }
    for (const l of T.nodes[q].links || []) keep.add(l);
    return keep;
  },
});
const backdrop = startBackdrop($('backdrop'));

function nodeFlags(key) {
  if (key.startsWith('M|')) return { more: (T.nodes[key]?.rest || []).length };
  if (isQuery(key)) return { query: true };
  if (isCat(key)) {
    const p = T.nodes[key].pending;
    return { hub: true, sub: !!T.nodes[key].subcat, closed: !!p, count: p ? p.length : hubEntries(key).length + ((T.nodes['M|' + key]?.rest || []).length) };
  }
  const f = {};
  if (T.nodes[key]?.rel) f.family = true;
  if (key.startsWith('G|')) f.group = true;
  else if (!resolve(key)) f.missing = true;
  else if (!T.nodes[key]?.exp || T.nodes[key]?.partial) f.avail = freshConnections(key).length || 0;
  if (GL && !f.missing && !f.group && glMatches(key).length) f.pin = true;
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
  setTimeout(() => branch(key), 650); // only the category dots: the user chooses what to open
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
    // rank by how often this entry mentions it, weighted toward names that aren't mentioned everywhere
    .map(([k, count]) => ({ k, count, type: nameType(k), score: count * Math.log(6500 / ((IX.df || {})[k] || 30)) }))
    .sort((a, b) => b.score - a.score || a.k.localeCompare(b.k));
}
// connections not yet in the tree (and not already waiting in a "+N more" circle)
const freshConnections = key => {
  const waiting = new Set();
  for (const k in T.nodes) {
    if (k.startsWith('M|')) for (const r of T.nodes[k].rest || []) waiting.add(r);
    if (isCat(k)) for (const p of T.nodes[k].pending || []) waiting.add(p.target);
  }
  return connections(key).filter(c => !nodeForName(c.k) && !T.nodes[keyForName(c.k)] && !waiting.has(keyForName(c.k)) && !waiting.has(resolveName(c.k, key).key));
};

// nodes already in the tree that this node's entry mentions (or that mention it), excluding parent/children
function crossLinksOf(key) {
  if (isCat(key)) return [];
  if (isQuery(key)) return (T.nodes[key].links || []).filter(l => T.nodes[l]).map(l => [key, l]);
  if (!resolve(key)) return [];
  const mine = new Set(connections(key).map(c => c.k));
  const own = keyName(key);
  const out = [];
  for (const o in T.nodes) {
    if (o === key || o.startsWith('M|') || isHub(o) || T.nodes[o].par === key || T.nodes[key].par === o || realParent(o) === key || realParent(key) === o) continue;
    const ok = mine.has(keyName(o)) || (resolve(o) && (IX.links[resolve(o)[0]][resolve(o)[1]] || {})[own]);
    if (ok) out.push([key, o]);
  }
  return out;
}

function addConnections(key, list, ctx = key, quiet = false) {
  const keys = [], auto = {};
  for (const c of list) {
    if (nodeForName(c.k)) continue;
    const res = c.target ? { key: c.target } : resolveName(c.k, ctx);
    const nk = res.key;
    if (T.nodes[nk] || keys.includes(nk)) continue;
    if (res.auto) auto[nk] = res.guess ? 'guess' : 'context';
    keys.push(nk);
  }
  const per = isCat(key) ? HUB_BATCH : BATCH;
  const shown = keys.slice(0, per), rest = keys.slice(per);
  for (const k of shown) {
    T.nodes[k] = { par: key, exp: false, ...(auto[k] ? { auto: auto[k] } : {}) };
    const rel = kinship(ctx, k);
    if (rel) T.nodes[k].rel = rel;
  }
  const moreKey = 'M|' + key;
  const prevRest = T.nodes[moreKey]?.rest || [];
  delete T.nodes[moreKey];
  const allRest = [...rest, ...prevRest.filter(k => !T.nodes[k] && !rest.includes(k))];
  if (allRest.length) T.nodes[moreKey] = { par: key, rest: allRest, ctx };
  T.nodes[key].exp = true;
  if (quiet) { for (const k of [...shown, ...(allRest.length ? [moreKey] : [])]) T.nodes[k]._born = true; }
  else graph.relayout([...shown, ...(allRest.length ? [moreKey] : [])]);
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
  if (isQuery(key)) return statusQuery(key);
  if (isCat(key)) return statusHub(key);
  if (!resolve(key)) return status(`<b>${esc(nodeLabel(key))}</b> isn’t in the loaded source anymore. It may have been renamed or removed in this printing.`);
  statusInfo(key);
}

function tap(key) {
  if (!T.nodes[key]) return;
  if (key.startsWith('M|')) return tapMore(key);
  if (isCat(key) && T.nodes[key].pending) return expandHub(key);
  select(key);
}

// Which category does a candidate fall in? Family is a person who is kin to this node.
function categorize(key, c) {
  const target = resolveName(c.k, key).key;
  // use the entry it actually resolved to: "Moab" in Ruth is the land (Moab 2), not Lot's son
  const tr = resolve(target);
  let cat = tr ? sub(tr).type : c.type;
  if (cat === 'person' && kinship(key, target)) cat = 'family';
  return { ...c, target, cat };
}
// the same entry can be reached by two names ("Jesus" and "Jesus Christ"): keep it once
function freshCats(key) { const seen = new Set(); return freshConnections(key).map(c => categorize(key, c)).filter(c => !seen.has(c.target) && seen.add(c.target)); }
const catCounts = list => { const n = {}; for (const c of list) n[c.cat] = (n[c.cat] || 0) + 1; return n; };

// Branch out: lay out one dot per category (Family 4, Places 3…). Nothing else grows until
// the user picks a category; a category button on the card fills that one in straight away.
function branch(key, only = null) {
  if (!resolve(key)) return;
  const fresh = freshCats(key);
  const want = fresh.filter(c => !only || only.includes(c.cat));
  if (!want.length) { T.nodes[key].exp = true; T.nodes[key].partial = false; return statusInfo(key, 'Nothing left to add from this entry.'); }
  const born = [];
  let added = 0, cats = 0;
  for (const cat of CATS.map(c => c.id)) {
    const items = want.filter(c => c.cat === cat);
    if (!items.length) continue;
    cats++;
    const hub = 'C|' + key + '|' + cat;
    if (!T.nodes[hub]) { T.nodes[hub] = { par: key, cat, exp: false }; born.push(hub); }
    const h = T.nodes[hub];
    if (only) { delete h.pending; added += addConnections(hub, items, key, true); h.exp = true; }
    else if (!h.exp) h.pending = [...(h.pending || []), ...items.filter(i => !(h.pending || []).some(p => p.target === i.target))].map(({ k, target, cat, count, type, score }) => ({ k, target, cat, count, type, score }));
    else added += addConnections(hub, items, key, true);
  }
  T.nodes[key].exp = true;
  T.nodes[key].partial = !!only && want.length < fresh.length;
  const newOnes = Object.keys(T.nodes).filter(k => T.nodes[k]._born);
  newOnes.forEach(k => delete T.nodes[k]._born);
  graph.relayout(born.concat(newOnes));
  graph.select(key, crossLinksOf(key));
  setTimeout(() => graph.focus(key), 60);
  statusInfo(key, only ? `Added ${added} ${added === 1 ? 'entry' : 'entries'} in ${only.map(c => CAT[c].label).join(', ')}.`
    : `${cats} categor${cats === 1 ? 'y' : 'ies'} found. Tap a colored dot to open that category.`);
  autosave();
}

// open a category dot: its entries grow out of it
function expandHub(hk) {
  const h = T.nodes[hk];
  const par = realParent(hk);
  const items = (h.pending || []).filter(i => !T.nodes[i.target] && !nodeForName(i.k));
  delete h.pending;
  h.exp = true;
  let added = 0;
  // split a bigger category into sub-branches (children, spouses, parents…; cities, regions, waters…)
  const groups = new Map();
  if (!h.subcat && items.length >= 5 && SUBS[h.cat]) {
    for (const i of items) {
      const rel = h.cat === 'family' ? kinship(par, i.target) : null;
      const s = subOf(h.cat, i.target, rel);
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(i);
    }
  }
  // outside family, a sub-branch of one is just clutter: it joins the catch-all group
  if (h.cat !== 'family' && groups.size) {
    const other = SUBS[h.cat][SUBS[h.cat].length - 1][0];
    for (const [id, list] of [...groups]) if (id !== other && list.length < 2) {
      groups.delete(id);
      if (!groups.has(other)) groups.set(other, []);
      groups.get(other).push(...list);
    }
  }
  if (groups.size >= 2) {
    const born = [];
    for (const [id] of SUBS[h.cat]) {
      const list = groups.get(id); if (!list) continue;
      const sk = hk + '|' + id;
      // each sub-branch starts closed: the user opens one level at a time
      T.nodes[sk] = { par: hk, cat: h.cat, subcat: id, exp: false, pending: list.map(i => ({ ...i, target: i.target || resolveName(i.k, par).key })) };
      born.push(sk);
      added += list.length;
    }
    graph.relayout(born);
  } else added = items.length ? addConnections(hk, items, par) : 0;
  T.sel = hk;
  graph.select(hk, []);
  setTimeout(() => graph.focus(hk), 60);
  renderPanel(hk);
  statusHub(hk, added ? '' : 'These are already elsewhere in your tree.');
  autosave();
}

function tapMore(moreKey) {
  const parentKey = T.nodes[moreKey].par;
  const rest = T.nodes[moreKey].rest || [];
  const per = isCat(parentKey) ? HUB_BATCH : BATCH;
  const shown = rest.slice(0, per), left = rest.slice(per);
  const ctx = T.nodes[moreKey]?.ctx || realParent(moreKey) || parentKey;
  delete T.nodes[moreKey];
  for (const k of shown) if (!T.nodes[k]) { T.nodes[k] = { par: parentKey, exp: false }; const rel = kinship(ctx, k); if (rel) T.nodes[k].rel = rel; }
  if (left.length) T.nodes[moreKey] = { par: parentKey, rest: left, ctx };
  graph.relayout([...shown, ...(left.length ? [moreKey] : [])]);
  T.sel = parentKey;
  graph.select(parentKey, crossLinksOf(parentKey));
  setTimeout(() => graph.focus(parentKey), 60);
  renderPanel(parentKey);
  statusInfo(parentKey, `Added ${shown.length} more.`);
  autosave();
}

function tapEdge(a0, b0) {
  // the line from a node to its category branch just opens that branch
  if (isCat(b0) && T.nodes[b0]?.par === a0) return select(b0);
  if (isCat(a0) && T.nodes[a0]?.par === b0) return select(a0);
  const a = isCat(a0) ? T.nodes[a0].par : a0, b = isCat(b0) ? T.nodes[b0].par : b0;
  if (a === b) return;
  T.sel = null;
  graph.selectEdge(a0, b0);
  graph.focusEdge(a, b);
  renderEdgePanel(a, b);
  status(`<b>${esc(nodeLabel(a))}</b> <span class="conn-arrow">⟷</span> <b>${esc(nodeLabel(b))}</b><div class="q">The Insight panel shows how these two are connected.</div><div class="acts">${readBtn('Read connection')}<button class="btn small" data-open-node="${esc(a)}">Open ${esc(nodeLabel(a))}</button><button class="btn small" data-open-node="${esc(b)}">Open ${esc(nodeLabel(b))}</button></div>`);
}

function status(html) {
  const el = $('statusBody'); const box = $('status');
  box.classList.remove('fade'); void box.offsetWidth;
  el.innerHTML = html; box.classList.add('fade');
  $('statusTabLabel').textContent = T?.sel ? nodeLabel(T.sel) : 'Tools';
}
function readBtn(label = 'Read in Insight') { return wide() ? '' : `<button class="btn small" data-act="read">${label}</button>`; }
function statusInfo(key, extra = '') {
  const r = resolve(key);
  const s = r && sub(r);
  const n = T.nodes[key];
  const fresh = r ? freshCats(key) : [];
  const counts = catCounts(fresh);
  const chips = CATS.filter(c => counts[c.id]).map(c => `<button class="btn small chip-cat" data-focus="${c.id}"><span class="cdot ${c.id}"></span>${esc(c.label)} ${counts[c.id]}</button>`).join('');
  const famNote = n?.rel ? `<span class="fam-tag">Family · ${esc(n.rel)}</span>` : '';
  const guessNote = n?.auto === 'guess' && r ? `<div class="st-note">Best match: ${esc(nodeLabel(realParent(key) || T.root))} doesn’t say which ${esc(displayName(entry(r)))} this is.</div>` : '';
  // one compact row: branch out / people / places, then a "something specific" search
  const tools = r ? `<div class="acts">
      ${fresh.length ? `<button class="btn small primary" data-act="branch">Branch out · ${fresh.length}</button>` : ''}
      ${chips}
      <form class="spec" data-form="spec"><input type="text" id="specQ" placeholder="Find: family, sons, home, war…" aria-label="Find something specific connected to ${esc(nodeLabel(key))}"><button class="btn small" type="submit">Find</button></form>
      ${readBtn()}
      <button class="btn small ghost" data-act="correct" title="Fix this entry's category or family">Correct</button>
      ${spanOf(key) ? `<button class="btn small map-act" data-act="timeline"><svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M3 18h18M6 18v-3M12 18v-6M18 18v-4M5 9h6M10 5h8"/></svg>Timeline</button>` : ''}
      ${glMatches(key).length ? `<button class="btn small map-act" data-act="map"><svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg>Map</button>` : ''}
      ${n?.auto && options(keyName(key)).length > 1 ? `<button class="btn small ghost" data-act="other">Different ${esc(displayName(entry(r)))}?</button>` : ''}
      ${childrenOf(key).length ? `<button class="btn small ghost" data-act="close">Close branch</button>` : ''}
      ${n?.off ? `<button class="btn small ghost" data-act="unmove">Put back</button>` : ''}
      ${key !== T.root ? `<button class="btn small ghost" data-act="prune">Remove</button>` : ''}
    </div><p class="err" id="specErr"></p>` : '';
  status(`<div class="st-head"><b>${esc(nodeLabel(key))}</b>${famNote}<span class="st-desc">${s ? esc(s.desc) : ''}</span></div>${guessNote}${extra ? `<div class="st-note">${esc(extra)}</div>` : ''}${tools}`);
  $('specQ')?.addEventListener('input', () => { $('specErr').textContent = ''; });
  autosave();
}
function statusFocus(key, fresh) {
  const ppl = fresh.filter(c => c.type === 'person').length, plc = fresh.filter(c => c.type === 'place').length;
  status(`<b>${esc(nodeLabel(key))}</b>: ${esc(sub(resolve(key)).desc)}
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
  else if (b.dataset.act === 'map') openMapFor(key);
  else if (b.dataset.act === 'timeline') openTimeline(key);
  else if (b.dataset.act === 'correct') openCorrect(key);
  else if (b.dataset.act === 'branch') branch(key);
  else if (b.dataset.act === 'openhub') expandHub(key);
  else if (b.dataset.act === 'close') closeBranch(key);
  else if (b.dataset.act === 'prune') prune(key);
  else if (b.dataset.act === 'other') statusPicker(key, keyName(key));
  else if (b.dataset.act === 'unmove') { graph.resetOffsets(key); setTimeout(() => graph.focus(key), 60); statusInfo(key); }
  else if (b.dataset.openNode) select(b.dataset.openNode);
  else if (b.dataset.focus) branch(key, [b.dataset.focus]); else if (b.dataset.resolve) {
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
  searchBranch(key, raw);
});

// "Something specific" grows its own branch: a search node with only the matching connections under it
function searchBranch(key, raw) {
  const found = findSpecific(key, raw);
  if (!found.length) { $('specErr').textContent = `Nothing connected to ${nodeLabel(key)} matches “${raw}”. Try another word, like family, sons, home, or war.`; return; }
  const qk = 'Q|' + key + '|' + raw.toLowerCase();
  if (T.nodes[qk]) { select(qk); return; }
  T.nodes[qk] = { par: key, exp: true, query: raw, hits: {}, links: [] };
  const fresh = [];
  for (const f of found) {
    const existing = nodeForName(f.k) || (T.nodes[f.target] ? f.target : null);
    if (existing) { T.nodes[qk].links.push(existing); continue; }
    fresh.push(f);
    T.nodes[qk].hits[f.target] = { why: f.why, n: f.hits.length };
  }
  if (fresh.length) addConnections(qk, fresh, key);
  else graph.relayout([qk]);
  T.nodes[qk].exp = true;
  select(qk);
  autosave();
}

function statusHub(hk, note = '') {
  const h = T.nodes[hk], par = h.par;
  if (h.pending) {
    status(`<div class="st-head"><b>${esc(nodeLabel(hk))}</b><span class="st-desc">of ${esc(nodeLabel(realParent(hk)))} · ${h.pending.length} ${h.pending.length === 1 ? 'entry' : 'entries'}</span></div>
      <div class="acts"><button class="btn small primary" data-act="openhub">Show ${esc(nodeLabel(hk))} · ${h.pending.length}</button>${readBtn('Preview')}<button class="btn small ghost" data-act="prune">Remove</button></div>`);
    return;
  }
  const kids = hubEntries(hk);
  const more = (T.nodes['M|' + hk]?.rest || []).length;
  status(`<div class="st-head"><b>${esc(nodeLabel(hk))}</b><span class="st-desc">of ${esc(nodeLabel(realParent(hk)))} · ${kids.length + more} ${kids.length + more === 1 ? 'entry' : 'entries'}${more ? ` (${more} in the “+${more}” circle)` : ''}</span></div>${note ? `<div class="st-note">${esc(note)}</div>` : ''}
    <div class="acts"><button class="btn small" data-act="close">Close branch</button>${readBtn('List them')}<button class="btn small ghost" data-act="prune">Remove this branch</button><button class="btn small ghost" data-open-node="${esc(par)}">Back to ${esc(nodeLabel(par))}</button></div>`);
}

function statusQuery(qk) {
  const q = T.nodes[qk], par = q.par;
  const kids = childrenOf(qk).filter(k => !k.startsWith('M|')).length;
  const linked = (q.links || []).filter(l => T.nodes[l]).length;
  status(`<b>${esc(nodeLabel(qk))}</b> in ${esc(nodeLabel(par))}: ${kids} result${kids === 1 ? '' : 's'}${linked ? `, plus ${linked} already in your tree (dashed arrows)` : ''}.
    <div class="acts">${readBtn('Read matches')}<button class="btn small" data-act="prune">Remove search</button><button class="btn small" data-open-node="${esc(par)}">Back to ${esc(nodeLabel(par))}</button></div>`);
}

function closeBranch(key) {
  const kids = childrenOf(key);
  if (isCat(key)) {
    // a category (or sub-branch) folds back into one closed dot holding its entries
    const items = [];
    const take = k => {
      for (const c of childrenOf(k)) {
        if (c.startsWith('M|')) { for (const r of T.nodes[c].rest || []) items.push({ k: keyName(r), target: r, cat: T.nodes[key].cat }); continue; }
        if (isCat(c)) { if (T.nodes[c].pending) items.push(...T.nodes[c].pending); else take(c); continue; }
        items.push({ k: keyName(c), target: c, cat: T.nodes[key].cat });
      }
    };
    take(key);
    removeSubtree(key, true);
    T.nodes[key].pending = items; T.nodes[key].exp = false;
  } else {
    // an entry: each of its category branches folds into its dot; search branches go away
    for (const c of kids) { if (isCat(c)) closeBranch(c); else removeSubtree(c, false); }
  }
  graph.relayout();
  select(key);
  autosave();
}
function removeSubtree(key, keepSelf) {
  const kill = new Set([key]);
  let grew = true;
  while (grew) { grew = false; for (const k in T.nodes) if (!kill.has(k) && kill.has(T.nodes[k].par)) { kill.add(k); grew = true; } }
  if (keepSelf) kill.delete(key);
  for (const k of kill) delete T.nodes[k];
}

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
// hide / show the bottom tools and the Insight text (remembered between visits)
function setStatusHidden(v) {
  $('status').classList.toggle('down', v); $('btnStatusShow').hidden = !v;
  try { localStorage.setItem('statusHidden', v ? '1' : '0'); } catch {}
  if (T) setTimeout(() => graph.focus(T.sel || T.root), 420);
}
function setPanelHidden(v) {
  $('panel').classList.toggle('hidden', v); $('btnPanelShow').hidden = !v || !wide();
  try { localStorage.setItem('panelHidden', v ? '1' : '0'); } catch {}
  if (T) setTimeout(() => graph.focus(T.sel || T.root), 520);
}
$('btnStatusHide').onclick = () => setStatusHidden(true);
$('btnStatusShow').onclick = () => setStatusHidden(false);
$('btnPanelHide').onclick = () => setPanelHidden(true);
$('btnPanelShow').onclick = () => setPanelHidden(false);
try { if (localStorage.getItem('statusHidden') === '1') setStatusHidden(true); if (localStorage.getItem('panelHidden') === '1') setPanelHidden(true); } catch {}
$('btnLegend').onclick = () => { const o = $('legend').classList.toggle('open'); try { localStorage.setItem('legend', o ? '1' : '0'); } catch {} if (T) setTimeout(() => (T.sel ? graph.focus(T.sel) : graph.fitAll()), 50); };
window.addEventListener('resize', () => { if ((view === 'vTree' && T) || view === 'vMap') $('btnPanel').hidden = wide(); });

// ---------------------------------------------------------------- Insight panel
function openPanel() { $('panel').classList.add('open'); }
$('btnPanel').onclick = () => $(view === 'vMap' ? 'mapPanel' : 'panel').classList.toggle('open');
$('btnMapPanelClose').onclick = () => $('mapPanel').classList.remove('open');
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
  if (isCat(a)) a = T.nodes[a].par;
  if (isCat(b)) b = T.nodes[b].par;
  if (a === b) return renderHubPanel(T.sel && isCat(T.sel) ? T.sel : a);
  if (isQuery(a)) return renderQueryPanel(a, b);
  if (isQuery(b)) return renderQueryPanel(b, a);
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

// a category branch: its entries with a one-line description, and the passage that links each one
function hubEntries(hk) {
  const out = [];
  const walk = k => { for (const c of childrenOf(k)) { if (c.startsWith('M|')) continue; if (isCat(c)) { if (T.nodes[c].pending) out.push(...T.nodes[c].pending.map(p => p.target)); else walk(c); } else out.push(c); } };
  walk(hk);
  return out;
}
function renderHubPanel(hk) {
  const h = T.nodes[hk], par = realParent(hk), pr = resolve(par);
  const kids = h.pending ? h.pending.map(p => p.target) : hubEntries(hk);
  let html = `<p class="ip-name">${esc(nodeLabel(hk))}</p><p class="ip-sub">connected to ${esc(nodeLabel(par))} · ${kids.length} ${h.pending ? 'to show' : 'shown'}</p>${h.pending ? '<p class="hint">Tap the dot, or “Show” below the tree, to add these to the tree.</p>' : ''}`;
  for (const k of kids) {
    const r = resolve(k); const s = r && sub(r);
    const rel = T.nodes[k]?.rel || (h.pending && h.cat === 'family' ? kinship(par, k) : null);
    html += `<div class="mcard"><div class="mh"><span class="mt">${esc(nodeLabel(k))}${rel ? ` <span class="fam-tag">${esc(rel)}</span>` : ''}</span>${T.nodes[k] ? `<button class="link" data-open-node="${esc(k)}">Open</button>` : ''}</div>${s ? `<p>${esc(s.desc)}</p>` : ''}`;
    if (pr) { const p = parasMentioning(pr, keyName(k))[0]; if (p) { const name = nodeLabel(k).replace(/\s+\d.*$/, ''); const sent = sentencesOf(p.t).find(x => nameRe(name).test(x) || x.toLowerCase().includes(keyName(k))) || ''; if (sent) html += `<p class="link-sent">${highlight(sent, [name, keyName(k)], '')}</p><div class="cite">${citeOf(entry(pr), sub(pr), p)}</div>`; } }
    html += `</div>`;
  }
  fadePanel(html);
  $('panelBody').scrollTop = 0;
}

// matches for a search branch: the sentences in the parent entry that tie each result to the search
function renderQueryPanel(qk, only) {
  const q = T.nodes[qk]; const par = q.par; const pr = resolve(par);
  const parsed = parseQuery(q.query);
  const termRe = parsed.terms.length ? new RegExp('\\b(' + parsed.terms.map(reEsc).sort((x, y) => y.length - x.length).join('|') + ')\\b', 'gi') : null;
  const results = (only ? [only] : [...childrenOf(qk), ...(q.links || [])]).filter(k => !k.startsWith('M|') && T.nodes[k]);
  let h = `<p class="ip-name">${esc(nodeLabel(qk))}</p><p class="ip-sub">Search in ${esc(nodeLabel(par))} · ${results.length} result${results.length === 1 ? '' : 's'}</p>`;
  if (parsed.kin.size) h += `<p class="hint">“${esc(q.query)}” also looks for family words such as ${esc([...parsed.kin].flatMap(k => KIN_WORDS[k]).slice(0, 6).join(', '))}.</p>`;
  for (const k of results) {
    const name = nodeLabel(k).replace(/\s+\d.*$/, '');
    const rel = T.nodes[k]?.rel || q.hits?.[k]?.why;
    h += `<div class="mcard conn"><div class="mh"><span class="mt">${esc(nodeLabel(k))}${rel ? ` <span class="fam-tag">${esc(rel)}</span>` : ''}</span><button class="link" data-open-node="${esc(k)}">Open</button></div>`;
    let shown = 0;
    if (pr) for (const p of parasMentioning(pr, keyName(k))) for (const s of sentencesOf(p.t)) {
      if (shown >= 3 || !nameRe(name).test(s)) continue;
      if (termRe && !termRe.test(s) && !(rel && s.toLowerCase().includes(rel))) { termRe.lastIndex = 0; continue; }
      termRe && (termRe.lastIndex = 0);
      let html = highlight(s, [name], '');
      if (termRe) html = html.replace(termRe, '<mark class="term">$1</mark>');
      h += `<p>${html}</p><div class="cite">${citeOf(entry(pr), sub(pr), p)} ${refChips(s)}</div>`;
      shown++;
    }
    if (!shown && rel) h += `<p class="hint">Family: ${esc(rel)}.</p>`;
    h += `</div>`;
  }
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
  if (isQuery(key)) return renderQueryPanel(key);
  if (isCat(key)) return renderHubPanel(key);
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
  const par = realParent(key);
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
    ${glPanelSection(key)}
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
  if (b.dataset.glp) { const [pi, page, cell] = b.dataset.glp.split('|'); openPlace(GL.places[+pi], { page: +page, cell: cell || null }); return; }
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
function autosave() { refreshDock(); if (!T?.saved) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => DB.putTree(serialize()), 400); }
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
    // entries filed under an older category (before a correction or a newer built-in list) move to their branch now
    try { relocateAll(); } catch (e) { console.warn(e); }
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
    const stored = { mentions: ix.mentions, links: ix.links, names: ix.names, aliases: ix.aliases, df: ix.df };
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

// ---------------------------------------------------------------- timeline
// Dates come from a basic Bible chronology for the main people, from the dates printed in each Insight entry,
// and, for people Insight gives no dates for, an estimate from the dated people their entry mentions.
const DATE_RE = /\b(\d{1,4})(?:\s*[–-]\s*(\d{1,4}))?\s*(B\.\s?C\.\s?E|C\.\s?E)\b/g;
let CHRON = null;
const spanCache = new Map();
function datesOf(r) {
  const out = [];
  for (const p of sub(r).paras) {
    const t = p.t;
    for (const m of t.matchAll(DATE_RE)) {
      const bce = m[3].startsWith('B');
      const ys = [+m[1], m[2] ? +m[2] : null].filter(n => n != null && n > 0);
      // the clause around the date, for the timeline's dated moments
      const a = Math.max(t.lastIndexOf('. ', m.index - 1) + 2, m.index - 110), b = Math.min(t.length, m.index + m[0].length + 70);
      let text = t.slice(a, b).replace(/^\S*\s/, a > 0 && t[a - 1] !== ' ' ? '' : '$&').trim();
      if (b < t.length) text = text.replace(/\s+\S*$/, '') + '…';
      for (const y0 of ys) { const y = bce ? -y0 : y0; if (y >= -4100 && y <= 150) out.push({ y, text }); }
    }
  }
  return out;
}
function curatedFor(r) {
  if (!CHRON) { CHRON = new Map(); for (const p of PEOPLE) { const k = p[0].toLowerCase(); if (!CHRON.has(k)) CHRON.set(k, []); CHRON.get(k).push(p); } }
  const e = entry(r), s = sub(r), name = displayName(e).toLowerCase();
  const list = CHRON.get(name); if (!list) return null;
  const text = ((s.desc || '') + ' ' + (s.paras[0]?.t || '')).slice(0, 500);
  const hinted = list.find(p => p[4] && new RegExp(p[4], 'i').test(text));
  if (hinted) return hinted;
  const plain = list.find(p => !p[4]); if (!plain) return null;
  // without a hint, only the best-known person of that name (the longest entry) gets these dates
  const same = (IX.byName.get(nameKey(name)) || []).filter(o => sub(o).type === 'person');
  const size = o => sub(o).paras.reduce((n, p) => n + p.t.length, 0);
  const main = same.sort((x, y) => size(y) - size(x))[0];
  return main && main[0] === r[0] && main[1] === r[1] ? plain : null;
}
function spanOf(key, allowEstimate = true) {
  const ck = key + (allowEstimate ? '' : '|direct');
  if (spanCache.has(ck)) return spanCache.get(ck);
  const r = resolve(key);
  let out = null;
  if (r && IX) {
    const s = sub(r), type = s.type, cur = type === 'person' ? curatedFor(r) : null;
    const dates = datesOf(r);
    const base = { key, label: displayName(entry(r)), desc: s.desc, type };
    if (cur) out = { ...base, from: cur[1], to: cur[2], approx: (cur[3] || '').includes('a'), kind: (cur[3] || '').includes('r') ? 'reign' : 'life' };
    else if (dates.length) {
      const ys = dates.map(d => d.y).sort((x, y) => x - y);
      let from, to;
      if (type === 'place' || type === 'peoples') {
        const lo = ys.length >= 5 ? ys[Math.floor(ys.length * 0.1)] : ys[0], hi = ys.length >= 5 ? ys[Math.ceil(ys.length * 0.9) - 1] : ys[ys.length - 1];
        from = lo; to = hi;
      } else {
        // the busiest stretch of dates (a person's entry also mentions dates far from their own life)
        const win = type === 'person' ? 130 : 300;
        let best = [0, 0];
        for (let i = 0, j = 0; i < ys.length; i++) { while (ys[j] - ys[i] <= win && j < ys.length) j++; if (j - i > best[1] - best[0]) best = [i, j]; }
        from = ys[best[0]]; to = ys[best[1] - 1];
      }
      out = { ...base, from, to, approx: type === 'person', kind: from === to ? 'point' : 'span' };
    } else if (allowEstimate && type === 'person') {
      // no dates: take the middle of the dated people this entry mentions most
      const mids = [];
      for (const c of connections(key).slice(0, 25)) {
        if (nameType(c.k) !== 'person') continue;
        const t = resolveName(c.k, key)?.key; if (!t || !t.startsWith('S|')) continue;
        const sp = spanOf(t, false); if (!sp || sp.type !== 'person') continue;
        mids.push((sp.from + sp.to) / 2);
        if (mids.length >= 6) break;
      }
      mids.sort((x, y) => x - y);
      // people from very different eras (an angel, a title like "Judge") can't be placed this way
      const spirit = /\b(angel|spirit|Devil|cherub|seraph|archangel)\b/i.test(s.desc || '');
      if (mids.length && !spirit && mids[mids.length - 1] - mids[0] <= 400) {
        const m = Math.round(mids[Math.floor(mids.length / 2)]);
        out = { ...base, from: m - 35, to: m + 35, approx: true, estimated: true, kind: 'life' };
      }
    }
    if (out) out.ticks = [...new Map(dates.map(d => [d.y, d])).values()].sort((x, y) => x.y - y.y).slice(0, 40);
  }
  spanCache.set(ck, out);
  return out;
}
const CAT_OF_TYPE = { person: 'person', place: 'place', peoples: 'peoples', things: 'things', time: 'time', teachings: 'teachings' };
function timelineFor(key) {
  const subj = spanOf(key);
  if (!subj) return null;
  const items = [], seen = new Set([key]);
  for (const c of connections(key).slice(0, 160)) {
    const cc = categorize(key, c);
    const t = cc.target; if (!t || !t.startsWith('S|') || seen.has(t)) continue;
    seen.add(t);
    const sp = spanOf(t); if (!sp) continue;
    items.push({ ...sp, cat: cc.cat, rel: cc.rel });
  }
  return { subject: { ...subj, cat: CAT_OF_TYPE[subj.type] || 'teachings' }, items };
}
const timeline = createTimeline({ stage: $('tlStage'), canvas: $('tlCanvas'), chips: $('tlChips'), info: $('tlInfo') }, {
  catLabel: id => CAT[id]?.label || id,
  makeSubject: it => openTimeline(it.key),
  showInTree: it => {
    if (T && T.nodes[it.key]) { show('vTree'); select(it.key); graph.focus(it.key); }
    else startTree(it.key);
  },
});
// ---- the timeline docked under the tree: it shows what's in the tree, and selecting in one selects in the other
const dockOn = () => !$('tlDock').hidden;
const dockH = () => (dockOn() ? $('tlDock').offsetHeight : 0);
const dock = createTimeline({ stage: $('tlDockStage'), canvas: $('tlDockCanvas') }, {
  compact: true,
  catLabel: id => CAT[id]?.label || id,
  onSelect: it => { if (T?.nodes[it.key]) { select(it.key); graph.focus(it.key); } },
});
function treeCat(k) {
  // the category limb a node hangs on, so the timeline uses the same color as the tree
  const n = T.nodes[k];
  if (n?.rel) return 'family';
  let p = n?.par;
  while (p) { const pn = T.nodes[p]; if (isCat(p)) return pn.cat || 'teachings'; if (isQuery(p)) break; p = pn?.par; }
  const r = resolve(k); return r ? (CAT_OF_TYPE[sub(r).type] || 'teachings') : 'teachings';
}
function dockData() {
  if (!T || !T.root) return null;
  const subj = spanOf(T.root);
  const items = [];
  for (const k in T.nodes) {
    if (k === T.root || !k.startsWith('S|')) continue;
    const sp = spanOf(k); if (sp) items.push({ ...sp, cat: treeCat(k) });
  }
  const rootR = resolve(T.root);
  // a root with no dates still gets a place: the middle of what's dated in its tree
  const subject = subj ? { ...subj, cat: CAT_OF_TYPE[subj.type] || 'teachings' }
    : items.length ? (() => { const m = Math.round(items.map(i => (i.from + i.to) / 2).sort((x, y) => x - y)[Math.floor(items.length / 2)]); return { key: T.root, label: rootR ? displayName(entry(rootR)) : nodeLabel(T.root), from: m, to: m, approx: true, estimated: true, kind: 'point', cat: 'teachings', ticks: [] }; })()
    : null;
  return subject ? { subject, items } : null;
}
let dockTimer = 0;
function refreshDock() {
  if (!dockOn()) return;
  clearTimeout(dockTimer);
  dockTimer = setTimeout(() => {
    const d = dockData();
    $('tlDockSub').textContent = d ? `${d.items.length + 1} dated in this tree` : 'Nothing in this tree has dates yet';
    if (d) { dock.update(d.subject, d.items); if (T.sel) dock.focusKey(T.sel); }
  }, 120);
}
function setDock(on) {
  const main = $('tlDock').parentElement;
  if (on) {
    const saved = +(localStorage.getItem('irt-dock-h') || 0);
    const h = saved || Math.round(Math.min(420, Math.max(250, main.clientHeight * 0.4)));
    main.style.setProperty('--dock-h', h + 'px');
  } else main.style.setProperty('--dock-h', '0px');
  $('tlDock').hidden = !on; main.classList.toggle('docked', on);
  $('btnDock').classList.toggle('on', on);
  try { localStorage.setItem('irt-dock', on ? '1' : ''); } catch {}
  if (on) { const d = dockData(); if (d) { dock.set(d.subject, d.items); $('tlDockSub').textContent = `${d.items.length + 1} dated in this tree`; } else $('tlDockSub').textContent = 'Nothing in this tree has dates yet'; }
  requestAnimationFrame(() => { if (T?.sel) graph.focus(T.sel); });
}
$('btnDock').onclick = () => setDock(!dockOn());
$('tlDockClose').onclick = () => setDock(false);
$('tlDockFull').onclick = () => openTimeline(T?.sel && spanOf(T.sel) ? T.sel : T.root, true);
$('tlDockFit').onclick = () => dock.fitAll();
$('tlDockEvents').onclick = () => $('tlDockEvents').classList.toggle('on', dock.toggleEvents());
// drag the grip to make the timeline taller or shorter
(() => {
  const grip = $('tlDockGrip'); let st = null;
  grip.addEventListener('pointerdown', ev => { grip.setPointerCapture(ev.pointerId); st = { y: ev.clientY, h: $('tlDock').offsetHeight }; });
  grip.addEventListener('pointermove', ev => {
    if (!st) return;
    const main = $('tlDock').parentElement, h = Math.round(Math.min(main.clientHeight - 140, Math.max(180, st.h - (ev.clientY - st.y))));
    main.style.setProperty('--dock-h', h + 'px');
  });
  const end = () => { if (!st) return; st = null; try { localStorage.setItem('irt-dock-h', String($('tlDock').offsetHeight)); } catch {} if (T?.sel) graph.focus(T.sel); };
  grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
})();

function openTimeline(key, full = false) {
  // from the tree, the timeline opens under it; "Full screen" opens the explorer with everything connected
  if (!full && view === 'vTree' && T?.nodes[key]) { if (!dockOn()) setDock(true); dock.focusKey(key); return; }
  const d = timelineFor(key);
  if (!d) return toast('Insight gives no dates for this entry');
  show('vTimeline');
  requestAnimationFrame(() => timeline.set(d.subject, d.items));
}
$('tzIn').onclick = () => timeline.zoomIn();
$('tzOut').onclick = () => timeline.zoomOut();
$('tzFit').onclick = () => timeline.fitAll();


// ---------------------------------------------------------------- corrections
const REL_CHOICES = ['father', 'mother', 'son', 'daughter', 'husband', 'wife', 'concubine', 'brother', 'sister', 'grandfather', 'grandmother', 'grandson', 'granddaughter',
  'uncle', 'aunt', 'nephew', 'niece', 'father-in-law', 'mother-in-law', 'son-in-law', 'daughter-in-law', 'brother-in-law', 'sister-in-law', 'adoptive father', 'adoptive son', 'ancestor', 'descendant', 'relative'];
const relSelect = (v, attrs = '') => `<select ${attrs}>${(REL_CHOICES.includes(v) || !v ? REL_CHOICES : [v, ...REL_CHOICES]).map(r => `<option${r === v ? ' selected' : ''}>${r}</option>`).join('')}</select>`;
function openCorrect(key) {
  const r = resolve(key); if (!r) return;
  const e = entry(r), s = sub(r), k = refKey(e, s);
  const fam = familyOf(k);
  const label = c => { const rr = resolve('S|' + c); return rr ? nodeLabel('S|' + c) : c.replace(/\|$/, '').replace('|', ' '); };
  // people this entry mentions, to add as relatives
  const people = [], seen = new Set([k, ...fam.keys()]);
  for (const c of connections(key).slice(0, 120)) {
    const t = resolveName(c.k, key)?.key; if (!t || !t.startsWith('S|')) continue;
    const tk = t.slice(2); if (seen.has(tk)) continue; seen.add(tk);
    const rr = resolve(t); if (rr && sub(rr).type === 'person') people.push(tk);
  }
  people.sort((x, y) => label(x).localeCompare(label(y)));
  const g = genderOf(k) || '';
  const box = document.createElement('div');
  box.className = 'modal-back';
  box.innerHTML = `<div class="modal glass" role="dialog" aria-label="Correct ${esc(nodeLabel(key))}">
    <div class="modal-head"><b>Correct ${esc(nodeLabel(key))}</b><span class="muted">${esc(s.desc || '').slice(0, 120)}</span></div>
    <div class="ip-sec">Category</div>
    <div class="row wrap" id="cxCats">${CATS.filter(c => c.id !== 'family').map(c => `<button class="btn small tl-chip${s.type === c.id ? ' on' : ''}" data-cat="${c.id}"><span class="cdot ${c.id}"></span>${esc(c.label)}</button>`).join('')}</div>
    <div class="ip-sec">Sub-branch</div>
    <div class="row wrap" id="cxSubs"></div>
    <div id="cxPerson"${s.type === 'person' ? '' : ' hidden'}>
      <div class="ip-sec">Man or woman</div>
      <div class="row wrap" id="cxGender">${[['m', 'Man'], ['f', 'Woman'], ['', 'Not sure']].map(([v, l]) => `<button class="btn small tl-chip${g === v ? ' on' : ''}" data-g="${v}">${l}</button>`).join('')}</div>
      <div class="ip-sec">Family</div>
      <div id="cxFam">${[...fam].map(([c, l]) => `<div class="cx-row" data-k="${esc(c)}"><span class="cx-name">${esc(label(c))}</span>${relSelect(l, 'class="cx-rel"')}<button class="icon-btn small cx-del" aria-label="Not family" title="Not family"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('') || '<p class="hint">No family listed yet.</p>'}</div>
      ${people.length ? `<div class="cx-add"><select id="cxWho"><option value="">Add someone this entry mentions…</option>${people.map(p => `<option value="${esc(p)}">${esc(label(p))}</option>`).join('')}</select>${relSelect('son', 'id="cxWhat"')}<button class="btn small" id="cxAdd">Add</button></div>` : ''}
    </div>
    <p class="hint">Corrections are saved on this device. Settings → Corrections exports them as a file you can send in.</p>
    <div class="acts"><button class="btn small primary" id="cxSave">Save</button><button class="btn small ghost" id="cxCancel">Cancel</button>${(CORR.cats[k] || CORR.subs[k] || CORR.fam[k] || CORR.g[k] || Object.values(CORR.fam).some(v => k in v)) ? '<button class="btn small ghost" id="cxReset">Undo my corrections here</button>' : ''}</div>
  </div>`;
  document.body.appendChild(box);
  let cat = s.type, gen = g;
  const sub0 = subOf(s.type, key);
  let subc = sub0;
  const drawSubs = () => {
    const list = SUBS[cat] || [];
    if (!list.some(x => x[0] === subc)) subc = cat === s.type ? sub0 : subOf(cat, key);
    box.querySelector('#cxSubs').innerHTML = list.map(([id, l]) => `<button class="btn small tl-chip${id === subc ? ' on' : ''}" data-sub="${id}">${esc(l)}</button>`).join('');
  };
  drawSubs();
  const close = () => box.remove();
  box.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (ev.target === box) return close(); if (!b) return;
    if (b.dataset.cat) { cat = b.dataset.cat; box.querySelectorAll('#cxCats button').forEach(x => x.classList.toggle('on', x === b)); box.querySelector('#cxPerson').hidden = cat !== 'person'; drawSubs(); }
    else if (b.dataset.sub) { subc = b.dataset.sub; box.querySelectorAll('#cxSubs button').forEach(x => x.classList.toggle('on', x === b)); }
    else if (b.dataset.g !== undefined) { gen = b.dataset.g; box.querySelectorAll('#cxGender button').forEach(x => x.classList.toggle('on', x === b)); }
    else if (b.classList.contains('cx-del')) { const row = b.closest('.cx-row'); row.classList.toggle('gone'); }
    else if (b.id === 'cxAdd') {
      const who = box.querySelector('#cxWho').value; if (!who) return;
      const what = box.querySelector('#cxWhat').value;
      const list = box.querySelector('#cxFam'); list.querySelector('.hint')?.remove();
      list.insertAdjacentHTML('beforeend', `<div class="cx-row new" data-k="${esc(who)}"><span class="cx-name">${esc(label(who))}</span>${relSelect(what, 'class="cx-rel"')}<button class="icon-btn small cx-del" aria-label="Not family"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`);
      box.querySelector(`#cxWho option[value="${CSS.escape(who)}"]`)?.remove(); box.querySelector('#cxWho').value = '';
    }
    else if (b.id === 'cxCancel') close();
    else if (b.id === 'cxReset') {
      delete CORR.cats[k]; delete CORR.subs[k]; delete CORR.fam[k]; delete CORR.g[k];
      for (const v of Object.values(CORR.fam)) delete v[k];
      CORR.log.push({ t: Date.now(), k, what: 'undo' });
      saveCorrections(); close(); toast('Back to the built-in list for this entry');
    }
    else if (b.id === 'cxSave') {
      const changes = [];
      const baseCat = (REF && CAT_LETTER[REF.cats[k]]) || s._t0;
      if (cat !== s.type) { if (cat === baseCat) delete CORR.cats[k]; else CORR.cats[k] = cat; changes.push('category → ' + cat); }
      if (cat !== s.type || subc !== sub0) {
        // keep the sub-branch only when it differs from what the app would pick by itself
        const keep = CORR.subs[k]; delete CORR.subs[k];
        const auto = subOf(cat, key);
        if (subc !== auto) CORR.subs[k] = subc; else if (keep && keep !== subc && !REF?.subs?.[k]) { /* back to automatic */ }
        if (subc !== sub0) changes.push('sub-branch → ' + subLabel(cat, subc));
      }
      if (gen !== g) { if (gen) CORR.g[k] = gen; else delete CORR.g[k]; changes.push('gender'); }
      if (cat === 'person') for (const row of box.querySelectorAll('.cx-row')) {
        const c = row.dataset.k, was = fam.get(c), now = row.classList.contains('gone') ? null : row.querySelector('.cx-rel').value;
        if ((was ?? null) === now) continue;
        (CORR.fam[k] ||= {})[c] = now;
        // the other side's own correction no longer applies
        if (CORR.fam[c]) delete CORR.fam[c][k];
        changes.push(`${label(c)}: ${now || 'not family'}`);
      }
      if (changes.length) { CORR.log.push({ t: Date.now(), k, what: changes.join('; ') }); saveCorrections(key); toast('Saved. Exports from Settings → Corrections.'); }
      close();
    }
  });
}
async function saveCorrections(changedKey) {
  for (const [k, v] of Object.entries(CORR.fam)) if (!Object.keys(v).length) delete CORR.fam[k];
  try { await DB.set('corrections', CORR); } catch (e) { console.error(e); }
  applyCategories();
  spanCache.clear(); glCache.clear();
  if (T?.nodes) {
    const moved = relocateAll();
    if (moved.length) { graph.relayout(moved); autosave(); if (changedKey && moved.includes(changedKey)) setTimeout(() => graph.focus(changedKey), 350); }
  }
  if (view === 'vTree' && T?.sel) select(T.sel, { keepCamera: true });
  refreshDock(); renderCorr();
}
// After a correction, move entries in the open tree to the branch they now belong in
// (Paul › Things › Objects & buildings › Righteousness → Paul › Teachings & topics › Qualities & conduct).
function wantedPlace(parent, key) {
  const r = resolve(key); if (!r) return null;
  let cat = sub(r).type, rel = null;
  if (cat === 'person') { rel = kinship(parent, key); if (rel) cat = 'family'; }
  return { cat, subcat: subOf(cat, key, rel), rel };
}
function hubFor(parent, cat, subcat, born) {
  const ck = 'C|' + parent + '|' + cat;
  if (!T.nodes[ck]) { T.nodes[ck] = { par: parent, cat, exp: true }; born.push(ck); return ck; }
  const split = Object.values(T.nodes).some(n => n.par === ck && n.subcat);
  if (!split || !subcat) return ck;
  const sk = ck + '|' + subcat;
  if (!T.nodes[sk]) { T.nodes[sk] = { par: ck, cat, subcat, exp: true }; born.push(sk); }
  return sk;
}
function pruneHub(hk) {
  while (hk && isCat(hk) && T.nodes[hk]) {
    const h = T.nodes[hk];
    if ((h.pending || []).length || Object.values(T.nodes).some(n => n.par === hk)) return;
    const up = h.par; delete T.nodes[hk]; hk = up;
  }
}
function relocateAll(onlyKey) {
  const born = [];
  for (const [k, n] of Object.entries({ ...T.nodes })) {
    if (onlyKey && k !== onlyKey) continue;
    if (!n || !n.par || !isCat(n.par) || !T.nodes[n.par]) continue;
    const parent = realParent(k); if (!parent) continue;
    const w = wantedPlace(parent, k); if (!w) continue;
    const h = T.nodes[n.par];
    if (h.cat === w.cat && (!h.subcat || h.subcat === w.subcat)) { if (w.rel) n.rel = w.rel; continue; }
    const old = n.par;
    n.par = hubFor(parent, w.cat, w.subcat, born);
    if (w.rel) n.rel = w.rel; else delete n.rel;
    delete n.off;
    born.push(k);
    pruneHub(old);
  }
  // entries still waiting inside a closed branch
  for (const [hk, h] of Object.entries(T.nodes)) {
    if (!isCat(hk) || !h.pending?.length) continue;
    const parent = realParent(hk);
    h.pending = h.pending.filter(i => {
      if (onlyKey && i.target !== onlyKey) return true;
      const w = i.target && wantedPlace(parent, i.target);
      if (!w || (h.cat === w.cat && (!h.subcat || h.subcat === w.subcat))) return true;
      const dest = 'C|' + parent + '|' + w.cat, dn = T.nodes[dest];
      if (dn && !dn.exp) (dn.pending ||= []).push({ ...i, cat: w.cat });
      return false;
    });
  }
  for (const hk of Object.keys(T.nodes)) if (isCat(hk) && T.nodes[hk] && T.nodes[hk].pending && !T.nodes[hk].pending.length) { delete T.nodes[hk].pending; if (T.nodes[hk].exp || !Object.values(T.nodes).some(n => n.par === hk)) pruneHub(hk); }
  return born;
}
const corrCount = () => Object.keys(CORR.cats).length + Object.keys(CORR.subs).length + Object.keys(CORR.g).length + Object.values(CORR.fam).reduce((n, v) => n + Object.keys(v).length, 0);
function renderCorr() {
  const n = corrCount();
  $('corrInfo').innerHTML = `<p style="margin:0"><b>${n}</b> correction${n === 1 ? '' : 's'} on this device${REF ? ` · built-in list from ${esc(REF.built)}: ${Object.keys(REF.cats).length.toLocaleString()} entries, ${Object.values(REF.fam).reduce((s, v) => s + Object.keys(v).length, 0).toLocaleString()} family links` : ' · the built-in list didn’t load'}</p>
    ${CORR.log.length ? `<p class="hint" style="margin:6px 0 0">Latest: ${esc(CORR.log.slice(-3).reverse().map(l => `${l.k.replace(/\|$/, '').replace('|', ' ')} (${l.what})`).join(' · '))}</p>` : ''}`;
}
$('btnCorrExport').onclick = () => {
  if (!corrCount()) return toast('No corrections to export yet');
  const data = { app: 'Insight Tree', kind: 'corrections', v: 1, version: APP_VERSION, exported: new Date().toISOString(), cats: CORR.cats, subs: CORR.subs, fam: CORR.fam, g: CORR.g, log: CORR.log };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `Insight Tree corrections ${new Date().toISOString().slice(0, 10)}.itfix`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
};
$('fileCorr').onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.kind !== 'corrections') throw new Error('not corrections');
    Object.assign(CORR.cats, d.cats || {}); Object.assign(CORR.subs, d.subs || {}); Object.assign(CORR.g, d.g || {});
    for (const [k, v] of Object.entries(d.fam || {})) Object.assign(CORR.fam[k] ||= {}, v);
    CORR.log.push(...(d.log || []).filter(l => !CORR.log.some(m => m.t === l.t && m.k === l.k)));
    CORR.log.sort((x, y) => x.t - y.t);
    await saveCorrections(); toast(`Imported corrections from ${f.name}`);
  } catch { toast('That file isn’t an Insight Tree corrections file (.itfix)'); }
};
$('btnCorrClear').onclick = async () => {
  if (!corrCount()) return;
  if (!confirm(`Remove all ${corrCount()} corrections on this device? Export them first if you want to keep them.`)) return;
  CORR = { v: 1, cats: {}, subs: {}, fam: {}, g: {}, log: [] }; await saveCorrections(); toast('Corrections cleared');
};

// ---------------------------------------------------------------- Good Land maps
let GL = null, GLX = null, GL_OLD = false;   // map data and name lookup
const glCache = new Map();
function glMatches(key) {
  if (!GL || !IX) return [];
  if (glCache.has(key)) return glCache.get(key);
  const r = resolve(key);
  let out = [];
  if (r) {
    const s = sub(r), e = entry(r);
    if (s.type === 'place' || s.type === 'peoples') {
      const ctx = (s.desc || '') + ' ' + s.paras.slice(0, 4).map(p => p.t).join(' ');
      out = matchPlaces(GL, GLX, e.name.replace(/\s*,\s*[IVX]+$/, ''), ctx);
      if (!out.length) { const dn = displayName(e); if (dn !== e.name) out = matchPlaces(GL, GLX, dn, ctx); }
    }
  }
  glCache.set(key, out);
  return out;
}
function glPanelSection(key) {
  const ms = glMatches(key);
  if (!ms.length) return '';
  return `<div class="ip-sec">On the maps · See the Good Land</div><div class="map-pins">` + ms.flatMap(p => p.refs.map(r => {
    const m = mapForPage(GL, r.page, !!r.cell);
    return m ? `<button class="btn small" data-glp="${GL.places.indexOf(p)}|${r.page}|${r.cell || ''}">📍 ${esc(m.alt || m.title)} · p. ${r.page}${r.cell ? ' ' + r.cell : ''}</button>` : '';
  })).join('') + `</div>`;
}
async function openPlace(place, ref) {
  if (!GL) return;
  show('vMap');
  await mapView.showPlace(place, ref && ref.page ? ref : bestRef(GL, place));
}
function openMapFor(key) {
  const ms = glMatches(key);
  if (!ms.length) return toast('Not on the maps');
  openPlace(ms[0], null);
}
// Insight entries that match a place on the maps (for "Open in Insight")
function insightMatchesFor(place) {
  if (!IX) return [];
  const names = [place.base, ...place.alts];
  const out = [], seen = new Set();
  for (const nm of names) for (const o of IX.byName.get(nameKey(nm)) || []) {
    const s = sub(o); const k = specKey(o);
    if (seen.has(k)) continue; seen.add(k);
    if (s.type !== 'place' && s.type !== 'peoples' && names.length && nm === place.base && IX.byName.get(nameKey(nm)).some(x => ['place', 'peoples'].includes(sub(x).type))) continue;
    out.push({ key: k, label: nodeLabel(k) || displayName(entry(o)), desc: s.desc, type: s.type });
  }
  // the entry whose text names the place's region first
  if (place.note && out.length > 1) out.sort((x, y) => (y.desc.includes(place.note) ? 1 : 0) - (x.desc.includes(place.note) ? 1 : 0));
  return out.slice(0, 6);
}
const mapView = createMapView({
  stage: $('mapStage'), canvas: $('atlasCanvas'), select: $('mapSelect'),
  search: $('mapSearch'), results: $('mapResults'), status: $('mapStatus'), panelBody: $('mapPanelBody'),
  measureBtn: $('btnMeasure'), origBtn: $('btnOrig'), zoomIn: $('mzIn'), zoomOut: $('mzOut'), zoomFit: $('mzFit'),
  statusH: () => ($('mapStatus').offsetHeight || 0) + 16,
}, {
  insightMatches: insightMatchesFor,
  // how a place is drawn: a town dot, a region name, a sea or river name, or a mountain
  placeKind: place => {
    // the first telling word in the matching Insight entry decides; otherwise a name with no town symbol is an area
    const KINDS = [['water', /\b(rivers?|sea|lake|gulf|springs?|brook|torrent|waters|pool)\b/i], ['mountain', /\b(mountains?|mount|range|peak|hill)\b/i],
      ['region', /\b(territory|district|land|region|island|wilderness|peninsula|kingdom|country|plain|valley|province|desert|empire)\b/i], ['city', /\b(city|cities|town|village|site|seaport|port|fortress)\b/i]];
    const ms = insightMatchesFor(place).filter(m => m.type === 'place' || m.type === 'peoples');
    const pi = GL.places.indexOf(place);
    const printed = GL.maps.some(m => (m.marks || []).some(x => x.pi === pi && x.q === 2)); // a town symbol on some map
    for (const m of ms) {
      if (m.type === 'peoples') return 'region';
      const head = (m.desc || '').split(/\s+/).slice(0, 16).join(' ');
      let best = null, at = 1e9;
      for (const [k, re] of KINDS) { const i = head.search(re); if (i >= 0 && i < at) { at = i; best = k; } }
      if (best) return best === 'region' && printed && !/\b(island|wilderness|desert|plain|empire|kingdom)\b/i.test(head) ? 'city' : best;
    }
    if (/\b(sea|river|lake|gulf)\b/i.test(place.name)) return 'water';
    if (/^(mount|mt\.?)\s/i.test(place.base)) return 'mountain';
    const marks = GL.maps.flatMap(m => (m.marks || []).filter(x => x.pi === pi));
    return marks.length && marks.every(x => x.q === 0) ? 'region' : 'city';
  },
  openInsight: key => {
    if (!IX) return toast('Load the Insight PDFs first (Settings)');
    if (T && T.nodes[key]) { show('vTree'); select(key); graph.focus(key); return; }
    startTree(key);
  },
  readBtn: () => wide() ? '' : '<button class="btn small" data-act="read">Details</button>',
  openPanel: () => $('mapPanel').classList.add('open'),
});
async function loadGoodLand() {
  try {
    const d = await DB.get('goodland');
    if (d && d.format !== 3) GL_OLD = true;
    if (d && d.format === 3 && d.atlas) { GL = d; GLX = buildLookup(GL); glCache.clear(); mapView.setData(GL, id => DB.get('gl-img:' + id)); }
  } catch (e) { console.error(e); }
}
function renderGl() {
  const el = $('glInfo');
  if (!GL) { el.innerHTML = `<p class="hint" style="margin:0">${GL_OLD ? 'This version rebuilds the maps as one atlas. Load your “See the Good Land” EPUB again to build it.' : 'Not loaded yet. Load your copy of “See the Good Land” (EPUB) to add the maps.'}</p>`; return; }
  const grid = GL.maps.filter(m => !m.nogrid).length, cal = GL.maps.filter(m => m.cal).length;
  el.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px"><span><b>See the Good Land</b></span><span class="muted" style="margin:0;font-size:13px">${GL.maps.length} maps · ${GL.places.length.toLocaleString()} places</span></div>
    <p class="hint" style="margin:8px 0 0">${grid} maps lined up with the real world · atlas rebuilt with ${GL.atlas.places.filter(Boolean).length} places and ${GL.atlas.roadLayers.reduce((s, L) => s + L.roads.length, 0)} road lines · loaded ${new Date(GL.importedAt).toLocaleDateString()}</p>`;
}
$('fileGl').onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  const pe = $('glProgress');
  try {
    if (!('DecompressionStream' in window)) throw new Error('This browser is too old to open EPUB files. Update it and try again.');
    const { data, images } = await importGoodLand(f, (t, x) => { pe.innerHTML = progress(t, x); });
    for (const [id, blob] of Object.entries(images)) await DB.set('gl-img:' + id, blob);
    await DB.set('goodland', data);
    GL = data; GLX = buildLookup(GL); glCache.clear(); mapView.setData(GL, id => DB.get('gl-img:' + id));
    pe.innerHTML = ''; renderGl();
    toast(`Loaded ${data.maps.length} maps and ${data.places.length.toLocaleString()} places`);
    try { navigator.storage?.persist?.(); } catch {}
  } catch (err) { console.error(err); pe.innerHTML = `<p class="err">${esc(err.message || 'Something went wrong reading the EPUB.')}</p>`; }
};
$('btnMaps').onclick = () => {
  if (!GL) { show('vSettings'); toast('Load your “See the Good Land” EPUB first', 3200); setTimeout(() => $('glInfo').scrollIntoView({ behavior: 'smooth', block: 'center' }), 80); return; }
  show('vMap');
};

// ---------------------------------------------------------------- start
(async function boot() {
  try { REF = await (await fetch('reference.json')).json(); } catch (e) { console.warn('reference list not loaded', e); }
  try { const c = await DB.get('corrections'); if (c && c.v === 1) CORR = { cats: {}, subs: {}, fam: {}, g: {}, log: [], ...c }; } catch {}
  try {
    const src = await DB.get('source');
    const ix = await DB.get('index');
    if (src && ix && src.format === INDEX_FORMAT) { SRC = src; IX = prepareIndex(SRC, ix); }
  } catch (e) { console.error(e); }
  await loadGoodLand();
  let lg = null; try { lg = localStorage.getItem('legend'); } catch {}
  if (lg === '0' || (lg === null && window.innerWidth < 1280)) $('legend').classList.remove('open');
  window.__irt = { get T() { return T; }, graph, nodeLabel, get GL() { return GL; }, mapView, glMatches, spanOf, timelineFor, timeline, connections, nameType, get IX() { return IX; }, specKey, kinship, resolve, sub, entry: r => entry(r), categorize, freshConnections, resolveName, startTree, options, famLabel, familyOf, select, expandHub, branch, relocateAll, openCorrect, subOf, get CORR() { return CORR; } };
  show(SRC ? 'vHome' : 'vWelcome');
  // on this PC (localhost) skip the offline cache so every revision shows up right away
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    if (local) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    else navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
