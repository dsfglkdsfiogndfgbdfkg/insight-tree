// Insight Research Tree — PDF parser
// Turns the two "Insight on the Scriptures" PDFs into a searchable index.
// Runs on-device (browser) and in Node (for testing). Needs a pdf.js document.

export const BOOKS = ['Ge','Ex','Le','Nu','De','Jos','Jg','Ru','1Sa','2Sa','1Ki','2Ki','1Ch','2Ch','Ezr','Ne','Es','Job','Ps','Pr','Ec','Ca','Isa','Jer','La','Eze','Da','Ho','Joe','Am','Ob','Jon','Mic','Na','Hab','Zep','Hag','Zec','Mal','Mt','Mr','Lu','Joh','Ac','Ro','1Co','2Co','Ga','Eph','Php','Col','1Th','2Th','1Ti','2Ti','Tit','Phm','Heb','Jas','1Pe','2Pe','1Jo','2Jo','3Jo','Jude','Re'];
const BOOKSET = new Set(BOOKS);
const SOFT = '­';

// ---------- scripture references ----------
// "(Ge 30:20; 35:23; Ex 1:1-3)" -> ["Ge 30:20","Ge 35:23","Ex 1:1-3"]
const REF_RE = new RegExp('\\b(' + BOOKS.map(b => b.replace(/\d/, '\\d')).sort((a, b) => b.length - a.length).join('|') + ')\\s+(\\d+:\\d+(?:[-–]\\d+(?::\\d+)?)?(?:\\s*,\\s*\\d+(?:[-–]\\d+)?(?!:))*(?:\\s*;\\s*\\d+:\\d+(?:[-–]\\d+(?::\\d+)?)?(?:\\s*,\\s*\\d+(?:[-–]\\d+)?(?!:))*)*)', 'g');
export function extractRefs(text) {
  const out = [];
  let m;
  REF_RE.lastIndex = 0;
  while ((m = REF_RE.exec(text))) {
    const book = m[1];
    if (!BOOKSET.has(book)) continue;
    for (const part of m[2].split(/\s*;\s*/)) {
      const p = part.replace(/\s+/g, ' ').replace(/–/g, '-').trim();
      if (p) out.push(book + ' ' + p);
    }
  }
  return out;
}
// chapter key for "likely the same person" matching: "Zec 1:1, 7" -> "Zec 1"
export const refChapter = r => r.replace(/:.*/, '');

// ---------- name helpers ----------
export function titleToName(title) {
  // "BEER-SHEBA" -> "Beer-sheba", "SALT SEA" -> "Salt Sea"
  return title.toLowerCase().split(' ').map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(' ');
}
export const nameKey = s => s.toLowerCase().replace(/[·’'`]/g, '').replace(/\s+/g, ' ').trim();

export function entryName(title) {
  const m = title.match(/^([^,]+),\s*(SEA|MOUNT|WILDERNESS|VALLEY|PLAINS?|WATERS|LAND|TOWER|POOL|GATE|BROOK|TORRENT VALLEY|DESERT|ROCK|HILL|CITY) OF$/);
  if (m) return titleToName(m[2] + ' OF ' + m[1]).replace(/ Of /, ' of ');
  return titleToName(title.replace(/,.*$/, ''));
}

// ---------- classification ----------
const PLACE_WORDS = /\b(city|cities|town|towns|village|villages|region|district|territory|mountain|mount|mountains|hill|hills|river|stream|valley|torrent valley|wadi|land|sea|lake|plain|wilderness|desert|island|site|place|country|kingdom|empire|province|spring|springs|well|location|encampment|camping site|port|harbor|fortress|nation|capital|settlement|area|border|boundary|inhabitants|inhabited|rivers|altar|pillar|pillars|pool|tower|gate)\b/i;
const PERSON_WORDS = /\b(son|sons|daughter|daughters|wife|husband|father|mother|brother|sister|king|queen|prince|princess|priest|priests|levite|prophet|prophetess|chieftain|head of|descendant|descendants|grandson|granddaughter|ancestor|judge|official|servant|apostle|disciple|christian|warrior|mighty man|gatekeeper|singer|trumpeter|musician|leader|governor|ruler|scribe|benjamite|reubenite|gadite|danite|ephraimite|manassite|simeonite|levite|kohathite|merarite|gershonite|korahite|pharaoh|emperor|seer|nethinim|nephew|uncle|cousin|slave|eunuch|steward|commander|captain|firstborn|twin|man of|woman|man who|person|individual|ancestress|concubine|widow|maidservant|mother-in-law|father-in-law|son-in-law|nobleman|centurion|tetrarch|proconsul|high priest|craftsman|physician|inhabitant|virgin|youth|boy|girl|child)\b/i;
export function classify(desc, proper = false) {
  const d = proper ? (desc || '').slice(0, 700) : firstSentence(desc || '').slice(0, 240);
  if (/^(the|a|an)?\s*(hebrew|greek|aramaic|latin)\s+(word|term|noun|verb|expression)|^(the|this)\s+(word|term|expression)/i.test(d)) return 'other';
  const pl = d.match(PLACE_WORDS), pe = d.match(PERSON_WORDS);
  if (pl && pe) return pl.index < pe.index ? 'place' : 'person';
  if (pl) return 'place';
  if (pe) return 'person';
  return proper ? 'person' : 'other';
}

// strip the pronunciation/meaning lead-in: "(Zech·a·ri·ah) [Jehovah Has Remembered]." / "(Gal·i·lee) [District], GALILEAN (Gal·i·le·an)."
export function splitIntro(t) {
  let i = 0;
  const n = t.length;
  const skipWs = () => { while (i < n && /\s/.test(t[i])) i++; };
  const group = () => {
    const open = t[i], close = open === '(' ? ')' : ']';
    let depth = 0;
    for (; i < n; i++) { if (t[i] === '(' || t[i] === '[') depth++; else if (t[i] === ')' || t[i] === ']') { depth--; if (depth === 0) { i++; return true; } } }
    return false;
    void close;
  };
  let took = false;
  for (let guard = 0; guard < 8; guard++) {
    skipWs();
    if (t[i] === '(' || t[i] === '[') { if (!group()) break; took = true; continue; }
    const m = t.slice(i).match(/^(?:,|;|or)\s*[A-Z][A-Z’'\- ]+(?=\s*[(\[,.])/);
    if (took && m) { i += m[0].length; continue; }
    if (took && /^[.,;:]/.test(t[i])) { i++; continue; }
    break;
  }
  if (!took) return ['', t];
  return [t.slice(0, i).trim(), t.slice(i).replace(/^[\s.,;:]+/, '')];
}

function firstSentence(t) {
  t = t.replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.{20,}?[.!?])(?:\s|—|$)(?=[A-Z“(—]|$)/);
  let s = m ? m[1] : t;
  if (s.length > 160) s = s.slice(0, 157).replace(/\s+\S*$/, '') + '…';
  return s;
}

// ---------- page text assembly ----------
function groupLines(items) {
  // items: {str,x,y,font,size,w}
  const lines = [];
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  for (const it of items) {
    let ln = lines.find(l => Math.abs(l.y - it.y) < 2.2 && l.col === it.col);
    if (!ln) { ln = { y: it.y, col: it.col, items: [] }; lines.push(ln); }
    ln.items.push(it);
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.x = l.items[0].x;
  }
  lines.sort((a, b) => a.col - b.col || b.y - a.y);
  return lines;
}

function joinItems(items) {
  let s = '';
  let prevEnd = null;
  for (const it of items) {
    if (prevEnd != null && it.x - prevEnd > 1.2 && !/\s$/.test(s) && !/^\s/.test(it.str)) s += ' ';
    s += it.str;
    prevEnd = it.x + it.w;
  }
  return s.replace(/\s+/g, ' ');
}

/**
 * Parse one Insight volume.
 * @param {object} doc pdf.js PDFDocumentProxy
 * @param {(done:number,total:number)=>void} onProgress
 * @returns {Promise<{vol:string, printing:string, code:string, entries:Array}>}
 */
export async function parseVolume(doc, onProgress = () => {}) {
  const total = doc.numPages;
  let vol = '', printing = '', code = '';
  const entries = [];
  let cur = null, sub = null, para = null, subhead = null;
  let started = false, stopped = false, lastPrinted = 0, pending = null;
  const midHyphen = new Set();

  const newPara = (page, text) => { para = { pg: page, h: subhead, t: text }; sub.paras.push(para); };
  const addText = (page, text, startPara) => {
    if (!cur) return;
    if (!sub) { sub = { n: null, paras: [] }; cur.subs.push(sub); }
    if (startPara || !para) { newPara(page, text); return; }
    if (/[a-z]-$/.test(para.t) && /^[a-z]/.test(text)) para.t = para.t.slice(0, -1) + SOFT + text;
    else para.t += (para.t.endsWith('—') || text.startsWith('—') ? '' : ' ') + text;
  };

  // read one page into lines + metadata
  async function readPage(pn) {
    const page = await doc.getPage(pn);
    const tc = await page.getTextContent();
    page.cleanup();
    const raw = [];
    for (const it of tc.items) {
      if (!it.str) continue;
      const str = it.str.replace(/\u0002/g, '·').replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
      if (!str) continue;
      raw.push({ str, x: it.transform[4], y: it.transform[5], size: Math.abs(it.transform[0]) || Math.abs(it.transform[3]), font: it.fontName, w: it.width || 0 });
    }
    if (!raw.length) return null;
    const pageText = raw.map(r => r.str).join('');
    const topY = Math.max(...raw.map(r => r.y));
    const head = raw.filter(r => topY - r.y < 2);
    const headNum = head.map(r => r.str.trim()).find(s => /^\d{1,4}$/.test(s)) || null;
    const headWords = head.map(r => r.str).join('').replace(/\d+/g, '').trim();
    const headIsEntry = !!headWords && headWords === headWords.toUpperCase() && /[A-Z]/.test(headWords);
    const body = headNum ? raw.filter(r => !(topY - r.y < 2)) : raw;
    if (!body.length) return { pn, pageText, headNum, headIsEntry, lines: [] };
    const fc = {};
    for (const r of body) fc[r.font] = (fc[r.font] || 0) + r.str.length;
    const bodyFont = Object.entries(fc).sort((a, b) => b[1] - a[1])[0][0];
    const sc = {};
    for (const r of body) if (r.font === bodyFont) { const k = r.size.toFixed(1); sc[k] = (sc[k] || 0) + r.str.length; }
    const bodySize = parseFloat(Object.entries(sc).sort((a, b) => b[1] - a[1])[0][0]);
    // bold font: the running head's font, else the font of large all-caps text
    let boldFont = headNum ? (head.find(r => /[A-Z]/.test(r.str))?.font || head[0].font) : null;
    if (!boldFont) { const big = body.find(r => r.size > bodySize + 0.35 && /^[A-Z]{2,}/.test(r.str)); boldFont = big ? big.font : '__none__'; }
    const minX = Math.min(...body.map(r => r.x)), maxX = Math.max(...body.map(r => r.x + r.w));
    const mid = (minX + maxX) / 2;
    for (const r of body) r.col = r.x < mid ? 0 : 1;
    const lines = groupLines(body);
    // a big single letter ("S") starts a new letter section mid-page: text above it is read
    // (left column, then right) before the text below it
    const breaks = lines.filter(l => l.items.length <= 2 && /^[A-Z]$/.test(joinItems(l.items).trim()) && l.items[0].size > bodySize + 4).map(l => l.y);
    if (breaks.length) {
      const band = l => breaks.filter(b => l.y < b - 1).length;
      lines.forEach(l => { l.band = band(l); });
      lines.sort((a, b) => a.band - b.band || a.col - b.col || b.y - a.y);
    }
    const colLeft = [0, 1].map(c => {
      const cnt = {};
      for (const l of lines) if (l.col === c) { const k = Math.round(l.x); cnt[k] = (cnt[k] || 0) + 1; }
      const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
      return best ? +best[0] : 0;
    });
    return { pn, pageText, headNum, headIsEntry, lines, bodyFont, bodySize, boldFont, colLeft };
  }

  function headingOf(l, P) {
    const its = l.items, first = its[0];
    if (first.font !== P.boldFont || first.size <= P.bodySize + 0.35 || l.x - P.colLeft[l.col] >= 3) return null;
    let k = 0; const hb = [];
    while (k < its.length && its[k].font === P.boldFont && its[k].size > P.bodySize + 0.35) hb.push(its[k++]);
    const title = joinItems(hb).trim().replace(/\s+/g, ' ');
    if (!/^[A-Z][A-Z0-9 ,.’'()–\-]*$/.test(title) || title.length < 2) return null;
    // real headings end with "." or are followed by a pronunciation "(…)" / meaning "[…]"
    const rest = joinItems(its.slice(k)).trim();
    if (!/\.$/.test(title) && rest && !/^[(\[]/.test(rest)) return null;
    return { title: title.replace(/[,.]\s*$/, ''), k };
  }

  function processPage(P, printed) {
    for (const l of P.lines) {
      const its = l.items;
      const first = its[0];
      const indent = l.x - P.colLeft[l.col];
      if (its.every(i => i.font !== P.bodyFont && i.font !== P.boldFont && i.size > P.bodySize + 0.3)) continue; // box titles
      const text = joinItems(its).trim();
      if (!text || /^[_\s]+$/.test(text)) continue;

      const h = headingOf(l, P);
      if (h) {
        started = true;
        const rest = joinItems(its.slice(h.k)).trim();
        cur = { title: h.title, name: entryName(h.title), vol: vol || '', pg: printed, intro: '', subs: [] };
        entries.push(cur);
        sub = { n: null, paras: [] }; cur.subs.push(sub);
        subhead = null;
        para = { pg: printed, h: null, t: rest };
        sub.paras.push(para);
        continue;
      }
      if (!started || !cur) continue;

      // numbered sub-entry: "1." "10." "26, 27." in a distinct font at paragraph start (may be split into pieces)
      if (first.font !== P.bodyFont && first.font !== P.boldFont && indent > 2) {
        let k = 0, num = '';
        while (k < its.length && its[k].font === first.font && /^[\d,.\s]*$/.test(its[k].str)) num += its[k++].str;
        num = num.trim();
        if (/^\d+(\s*,\s*\d+)*\.$/.test(num)) {
          const n = num.replace(/\.$/, '');
          if (cur.subs.length === 1 && cur.subs[0].n === null) {
            cur.intro = cur.subs[0].paras.map(p => p.t).join(' ');
            cur.subs = [];
          }
          sub = { n, paras: [] }; cur.subs.push(sub); subhead = null;
          para = { pg: printed, h: null, t: joinItems(its.slice(k)).trim() };
          sub.paras.push(para);
          continue;
        }
      }

      // subheading at paragraph start: bold, body size
      if (first.font === P.boldFont && indent > 2 && Math.abs(first.size - P.bodySize) < 0.4) {
        let k = 0; const hb = [];
        while (k < its.length && its[k].font === P.boldFont) hb.push(its[k++]);
        const hs = joinItems(hb).trim();
        if (hs.length > 2 && hs.length < 80) {
          subhead = hs.replace(/\.$/, '');
          if (!sub) { sub = { n: null, paras: [] }; cur.subs.push(sub); }
          newPara(printed, joinItems(its.slice(k)).trim());
          continue;
        }
      }
      for (const m of text.matchAll(/\b([a-z]+-[a-z]+)\b/gi)) midHyphen.add(m[1].toLowerCase());
      addText(printed, text, indent > 3);
    }
  }

  for (let pn = 1; pn <= total && !stopped; pn++) {
    if (pn % 10 === 0 || pn === total) onProgress(pn, total);
    const P = await readPage(pn);
    if (!P) continue;
    if (pn <= 16) {
      const v = P.pageText.match(/Volume\s+(\d)/); if (v && !vol) vol = 'it-' + v[1];
      const pr = P.pageText.match(/([A-Z][a-z]+\s+\d{4})\s+Printing/); if (pr && !printing) printing = pr[1].replace(/\s+/, ' ') + ' Printing';
      const c = P.pageText.match(/\((it-\d-[A-Z]+)\)/); if (c && !code) code = c[1];
    }
    if (/Subject\s*Index|Picture\s*Credits|Index\s*to\s*Scriptures/i.test(P.pageText) && (P.bodySize < 8.2 || !P.headNum)) { if (started) { stopped = true; break; } else continue; }
    if (!started) {
      if (P.headNum) {
        // the first entry page usually has no running head: process the page before this one
        if (pending) processPage(pending, String(+P.headNum - 1));
        pending = null;
        processPage(P, P.headNum);
        lastPrinted = +P.headNum;
        started = started || entries.length > 0;
      } else {
        pending = P.lines.some(l => headingOf(l, P)) ? P : null;
      }
      continue;
    }
    if (P.headNum) {
      const n = +P.headNum;
      if (!P.headIsEntry) { para = null; continue; } // picture, map, or chart page inside the volume
      lastPrinted = n;
      processPage(P, P.headNum);
    } else {
      // pages without a running head: only the first page of a letter section matters
      if (!P.lines.some(l => headingOf(l, P))) { continue; }
      lastPrinted += 1;
      processPage(P, String(lastPrinted));
    }
  }

  // finish: de-hyphenate, describe, classify
  const fixHy = t => t.replace(/(\w+)­(\w+)/g, (all, a, b) => midHyphen.has((a + '-' + b).toLowerCase()) ? a + '-' + b : a + b);
  const out = [];
  for (const e of entries) {
    e.intro = fixHy(e.intro || '').replace(/\s+/g, ' ').trim();
    for (const s of e.subs) {
      for (const p of s.paras) p.t = fixHy(p.t).replace(/\s+/g, ' ').trim();
      s.paras = s.paras.filter(p => p.t);
    }
    e.subs = e.subs.filter(s => s.paras.length);
    if (!e.subs.length) continue;
    if (e.subs[0].n === null && !e.intro) {
      const p0 = e.subs[0].paras[0];
      const [intro, rest] = splitIntro(p0.t);
      if (intro) { e.intro = intro; p0.t = rest; if (!p0.t) e.subs[0].paras.shift(); }
      if (!e.subs[0].paras.length) e.subs.shift();
      if (!e.subs.length) continue;
    }
    for (const s of e.subs) {
      const lead = (s.paras[0]?.t || '').replace(/^[\s.,;:]+/, '');
      s.desc = firstSentence(lead);
      s.type = classify(lead);
      if (s.type === 'other' && (/^\(/.test(e.intro) || s.n)) s.type = classify(lead, true);
    }
    if (/LOCATIONS ON MAP|^MAP\b/.test(e.title)) continue;
    // a proper name is written with a capital inside sentences; topics ("ark", "brother-in-law marriage") are not
    if (!/^\(/.test(e.intro) && e.subs.every(s => !s.n)) {
      const all = e.subs.flatMap(s => s.paras.map(p => p.t)).join(' ').slice(0, 6000);
      const nm = e.name.split(' ')[0];
      const re = new RegExp('[a-z,;:’)]\\s+' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
      const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const lower = (all.match(new RegExp('\\b' + esc.toLowerCase() + '\\b', 'g')) || []).length;
      const upper = (all.match(new RegExp('[a-z,;:’)]\\s+' + esc + '\\b', 'g')) || []).length;
      if (!re.test(all) || lower > upper) e.subs.forEach(s => (s.type = 'other'));
    }
    const fix = { SATAN: 'person', ARK: 'other' }[e.title];
    if (fix) e.subs.forEach(s => (s.type = fix));
    if (/\b(BOOKS? OF|LETTERS? (TO|OF)|GOOD NEWS|ACCORDING TO)\b/.test(e.title)) e.subs.forEach(s => (s.type = 'other')); // "RUTH, BOOK OF" etc.
    out.push(e);
  }
  return { vol, printing, code, entries: out };
}

// ---------- building the search index ----------
export const INDEX_FORMAT = 4;
const GEO_NEXT = new Set(['River', 'Valley', 'Sea', 'Mountains', 'Mountain', 'Desert', 'Wilderness', 'Gate', 'Plain', 'Plains', 'Brook', 'Pool', 'Region', 'Basin', 'Rift', 'Range', 'Lake', 'Gulf', 'Bay', 'Road', 'Highway', 'Valley’s', 'Christ', 'Scriptures']);
const GEO_PREV = new Set(['Mount', 'Lake', 'Sea', 'River', 'King', 'Queen']);
const STOP = new Set(['greek', 'christian', 'christians', 'father', 'mother', 'brother', 'sister', 'roman', 'romans', 'kingdom', 'revelation', 'sea', 'river', 'valley', 'exodus', 'messiah', 'high priest', 'pentecost', 'christian greek scriptures', 'greek scriptures', 'christ', 'jehovah', 'book', 'god', 'hebrew scriptures', 'spirit', 'heaven', 'earth', 'temple', 'angel', 'devil', 'prophet', 'priest', 'woman', 'name', 'word', 'bible', 'scriptures', 'hebrew', 'aramaic', 'latin', 'gentile', 'gentiles', 'jew', 'jews', 'friend', 'servant', 'slave', 'city', 'land', 'mount', 'mountain', 'wilderness', 'desert', 'on', 'so', 'no', 'in', 'at', 'he', 'me', 'am', 'as', 'be', 'is', 'it', 'or', 'the', 'will', 'hope', 'joy', 'love', 'life', 'god', 'man', 'king', 'lord', 'son', 'law', 'all', 'one', 'see', 'this', 'that', 'then', 'they', 'there', 'thus', 'but', 'when', 'what', 'some', 'while', 'how', 'here', 'heb', 'gr', 'lat', 'compare']);

/**
 * Build the cross-linked index from parsed volumes.
 * Node ids: "e<entryIndex>.<subIndex>".
 */
export function buildIndex(volumes) {
  const entries = [];
  for (const v of volumes) for (const e of v.entries) { e.vol = e.vol || v.vol; entries.push(e); }
  // name -> entry indices (person/place only)
  const names = new Map();
  entries.forEach((e, i) => {
    const types = new Set(e.subs.map(s => s.type));
    if (!types.has('person') && !types.has('place')) return;
    const k = nameKey(e.name);
    if (k.length < 2 || STOP.has(k)) return;
    if (!names.has(k)) names.set(k, []);
    names.get(k).push(i);
  });
  // cross-reference stubs ("ABRAM. See ABRAHAM.") become aliases of their target
  const byTitle = new Map(entries.map((e, i) => [e.title, i]));
  const aliases = {};
  entries.forEach(e => {
    if (e.subs.length !== 1 || e.subs[0].paras.length !== 1) return;
    const m = e.subs[0].paras[0].t.match(/^See ([A-Z][A-Z’'\- ,]+?)(?:\s+No\.\s*(\d+))?\.?$/);
    if (!m) return;
    const ti = byTitle.get(m[1].trim());
    if (ti === undefined) return;
    const si = m[2] ? entries[ti].subs.findIndex(s => s.n === m[2]) : -1;
    const k = nameKey(e.name);
    if (k === nameKey(entries[ti].name)) return;
    aliases[k] = [ti, si];
    const tt = si >= 0 ? entries[ti].subs[si].type : entries[ti].subs[0].type;
    if ((tt === 'person' || tt === 'place') && !names.has(k) && k.length > 1 && !STOP.has(k)) names.set(k, [ti]);
  });
  const maxWords = Math.max(...[...names.keys()].map(k => k.split(' ').length));

  // scan paragraphs for names
  const mentions = {}; // nameKey -> [[e,s,p], ...]
  const links = entries.map(e => e.subs.map(() => ({}))); // per sub: nameKey -> count
  entries.forEach((e, ei) => {
    // an entry only skips its own name when it IS that person or place ("RUTH, BOOK OF" still links to Ruth)
    const selfKey = names.get(nameKey(e.name))?.includes(ei) ? nameKey(e.name) : null;
    e.subs.forEach((s, si) => {
      s.paras.forEach((p, pi) => {
        const seen = new Set();
        REF_RE.lastIndex = 0;
        const clean = p.t.replace(REF_RE, ' ').replace(/\b(?:[1-3]\s)?[A-Z][a-z]+\s+\d+:\d+(?:[-–,]\s*\d+)*/g, ' ').replace(/\b(?:See|Compare)\s+(?=[A-Z]{2})/g, ' ');
        // punctuation becomes a "|" token so we know which capitalized words truly sit side by side
        const words = clean.replace(/\b([A-Z])([A-Z’'\-]{2,})\b/g, (a, b, c) => b + c.toLowerCase()).replace(/[,;:.!?()\[\]—–“”"]/g, ' | ').match(/\||[A-Za-z][A-Za-z·’'\-]*/g) || [];
        for (let i = 0; i < words.length; i++) {
          if (!/^[A-Z]/.test(words[i])) continue;
          for (let n = Math.min(maxWords, words.length - i); n >= 1; n--) {
            if (words.slice(i, i + n).includes('|')) continue;
            const k = nameKey(words.slice(i, i + n).join(' ').replace(/’s$|'s$/, ''));
            if (!names.has(k)) continue;
            // "Paulus Cassel": a name glued to an unknown capitalized word is someone else
            const next = words[i + n] || '';
            const glued = /^[A-Z][a-z]/.test(next) && !GEO_NEXT.has(next) && !names.has(nameKey(next)) && !/’s$|'s$/.test(words[i + n - 1]);
            const prev = words[i - 1] || '';
            const gluedBefore = /^[A-Z][a-z]/.test(prev) && !GEO_PREV.has(prev) && !names.has(nameKey(prev)) && i > 0 && !/^(The|A|An|In|On|At|By|For|From|To|With|And|But|When|Then|After|Before|While|As|Of|King|Queen|Prince|Judge|Prophet|High|Priest|Apostle|Father|Mother|Son|Daughter|Brother|Sister|Lord|God|Pharaoh|Emperor|Governor|Mount|Saint|Herod|Jesus|Like|Later|Here|There|This|That|Since|Because|Although|Though|If|So|Yet|Both|Even|Only|Also|Thus|Hence|Moreover|However|Meanwhile|Again|Now|Once|Christian|Hebrew|Greek|Jewish|Roman|Egyptian|Assyrian|Babylonian|Persian|Israelite|Judean|Moabite|Levite)$/.test(prev);
            if (!glued && !gluedBefore) seen.add(k);
            i += n - 1; break;
          }
        }
        for (const k of seen) {
          (mentions[k] = mentions[k] || []).push([ei, si, pi]);
          if (k !== selfKey) links[ei][si][k] = (links[ei][si][k] || 0) + 1;
        }
      });
    });
  });
  const nameList = {};
  for (const [k, arr] of names) nameList[k] = arr;
  return { entries, names: nameList, mentions, links, aliases };
}
