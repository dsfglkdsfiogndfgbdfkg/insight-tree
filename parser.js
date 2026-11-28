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
// Person or place? Weigh the evidence in the opening of the entry instead of trusting the first keyword.
const PL_FIRST = /\b(domain|realm|city|cities|town|towns|village|villages|region|district|territory|land|country|kingdom|empire|home|inhabitants|homeland|mountain|mount|mountains|hill|hills|river|stream|watercourse|valley|torrent valley|wadi|sea|lake|spring|springs|well|wilderness|desert|plain|plains|island|site|seaport|port|harbor|province|area|place|settlement|fortress|stronghold|location|encampment|camping site|capital|ford|pool|cave|forest|gate)\b/gi;
const PE_FIRST = /\b(son|sons|daughter|daughters|wife|husband|father|mother|brother|sister|grandson|granddaughter|grandfather|king|kings|queen|prince|princess|priest|priests|levite|prophet|prophets|prophetess|apostles|judges|chieftain|sheik|descendant|ancestor|ancestress|forefather|progenitor|judge|official|servant|apostle|disciple|christian|warrior|mighty man|gatekeeper|singer|trumpeter|musician|leader|governor|ruler|scribe|benjamite|reubenite|gadite|danite|ephraimite|manassite|simeonite|kohathite|merarite|gershonite|korahite|judean|pharaoh|emperor|seer|nethinim|nephew|uncle|cousin|slave|eunuch|steward|commander|captain|firstborn|twin|man|woman|person|individual|concubine|widow|maidservant|mother-in-law|father-in-law|son-in-law|nobleman|centurion|tetrarch|proconsul|high priest|craftsman|physician|virgin|youth|boy|girl|child|angel|archangel|successor|founder|conqueror|harlot|prostitute|orphan|giant|giants|spy|spies|sorcerer|magician|deacon|elder|overseer|jewess|jew|horite|cushite|gileadite|hivite|edomite|moabite|ammonite|philistine|hittite|amorite|family head|headman|tribe|tribes|people|nation|descendants)\b/gi;
const PL_FACTS = /\b(identified with|located|situated|lies (?:about|some|near|on|in|at)|\d+\s?km\b|\bmi\)|elevation|khirbet|tell? [a-z]|ruins|modern [A-Z]|(?:north|south|east|west|[NSEW]{1,3}) of\b|on the border|in the territory of|boundary|inhabited|seaport|caravan route)\b/gi;
const PE_KIN = /\b((?:son|daughter|wife|father|mother|brother|sister|husband|grandson|descendant|forefather|ancestor)s? of|was born|died|married|reigned|prophesied|fathered|became father|begot)\b/gi;
const PE_PRON = /\b(he|his|him|she|her|himself|herself)\b/gi;
const count = (re, t, cap) => Math.min(cap, (t.match(re) || []).length);
export function classifyScore(desc) {
  const t = (desc || '').replace(/^\s*[(\[][^)\]]*[)\]]\.?\s*/, '');
  const first = firstSentence(t);
  const win = t.slice(0, 900);
  let pl = 0, pe = 0;
  const fp = first.match(PL_FIRST), fe = first.match(PE_FIRST);
  if (fp) pl += 4 + Math.min(2, fp.length - 1);
  if (fe) pe += 3 + Math.min(2, fe.length - 1);
  // whichever kind of word the opening sentence leads with counts a little more
  const ip = first.search(PL_FIRST), ie = first.search(PE_FIRST);
  if (ip >= 0 && (ie < 0 || ip < ie)) pl += 1.5; else if (ie >= 0) pe += 1.5;
  // what the entry says it IS in its first few words weighs most ("Son of…", "A city…", "The giant…")
  const head = first.replace(/[“”‘’"]/g, '').split(/\s+/).slice(0, 6).join(' ');
  const hp = head.search(PL_FIRST), he = head.search(PE_FIRST.source.includes('giant') ? PE_FIRST : PE_FIRST);
  if (hp >= 0 && (he < 0 || hp < he)) pl += 3; else if (he >= 0) pe += 3;
  pl += 1.5 * count(PL_FACTS, win, 4);
  pe += 1.2 * count(PE_KIN, win, 4) + 0.35 * count(PE_PRON, win, 6);
  return { pl, pe };
}
export function classify(desc, proper = false) {
  const t = (desc || '');
  const wordy = /^(the|a|an)?\s*(hebrew|greek|aramaic|latin)\s+(word|term|noun|verb|expression)|^(the|this)\s+(word|term|expression)/i.test(t);
  if (wordy && !proper) return 'other';
  // an entry that opens by discussing the word itself: judge by what follows
  const { pl, pe } = wordy ? classifyScore(t.replace(/^[^.]*\.\s*/, '')) : classifyScore(t);
  if (Math.max(pl, pe) < 2.5) return proper ? (pl > pe ? 'place' : 'person') : 'other';
  return pl > pe ? 'place' : 'person';
}

// ---------- categories beyond people and places
const MONTHS = new Set(['ABIB', 'NISAN', 'ZIV', 'IYYAR', 'SIVAN', 'TAMMUZ', 'AB', 'ELUL', 'ETHANIM', 'TISHRI', 'BUL', 'HESHVAN', 'CHISLEV', 'KISLEV', 'TEBETH', 'SHEBAT', 'ADAR', 'VEADAR']);
const TIME_RE = /\b(month|months|festival|feast|week|weeks|calendar|day of|days of|year|years|hour|hours|season|seasons|sabbath|jubilee|new moon|watch of the night|era|age)\b/i;
const THING_RE = /\b(crop|crops|cereal|animals|bird|birds|beast|beasts|insect|insects|fish|reptile|serpent|snake|lizard|tree|trees|plant|plants|herb|herbs|shrub|bush|flower|flowers|grain|grains|cereal|vine|fruit|fruits|nut|reed|grass|thorn|stone|stones|gem|gems|jewel|metal|metals|mineral|wood|timber|cloth|fabric|linen|wool|leather|dye|color|vessel|vessels|instrument|instruments|weapon|weapons|tool|tools|utensil|implement|garment|garments|clothing|robe|headdress|building|structure|container|jar|lamp|chest|box|measure|measures|unit|weight|weights|coin|coins|money|food|bread|wine|oil|spice|spices|perfume|ointment|incense|ornament|jewelry|vehicle|chariot|ship|boat|furniture|musical|gum|resin|salt|honey|milk|cake|dish|bowl|cup|basket|net|rope|sword|spear|shield|bow|arrow|armor|helmet|seal|ring|crown|throne|altar|pillar|gate|wall|tower|well|cistern|pit)\b/i;
const GROUP_RE = /^(the|all the|an?)?\s*(arab\s+)?(descendants|people|peoples|tribe|tribes|nation|nations|inhabitants|race|family|families|clan|clans)\b/i;
function refineCategory(e, s) {
  const lead = (s.desc || '') + ' ' + (s.paras[0]?.t || '').slice(0, 260);
  const first = s.desc || '';
  const base0 = e.title.replace(/,.*$/, '');
  if (MONTHS.has(base0) || /\b(PASSOVER|PENTECOST|FESTIVAL|FEAST|SABBATH|JUBILEE|NEW MOON|ATONEMENT DAY|PURIM|CALENDAR)\b/.test(e.title)) return 'time';
  if (s.type === 'person' || s.type === 'place') {
    if (GROUP_RE.test(first)) return 'peoples';
    if (/ITES?$|ITESS$|IANS?$/.test(e.title.replace(/,.*$/, '')) && s.type === 'person' && /\bdescendants?\b|\bpeople\b|\bnation\b|\binhabitants?\b/i.test(first)) return 'peoples';
    return s.type;
  }
  // the old catch-all "other"
  const base = e.title.replace(/,.*$/, '');
  if (/\b(BOOKS? OF|LETTERS? (TO|OF)|GOOD NEWS|ACCORDING TO)\b/.test(e.title)) return 'teachings';
  if (MONTHS.has(base) || /\b(PASSOVER|PENTECOST|FESTIVAL|FEAST|SABBATH|JUBILEE|NEW MOON|ATONEMENT|DEDICATION|PURIM|BOOTHS|CALENDAR|MONTH|WEEK)\b/.test(e.title)) return 'time';
  if (GROUP_RE.test(first) || /ITES$|ITE$/.test(base) && /\b(descendants?|people|nation|tribe|inhabitants?)\b/i.test(lead)) return 'peoples';
  // time only when the entry says so up front: "A day set apart…", "The seventh month…"
  const head7 = first.split(/\s+/).slice(0, 7).join(' ');
  if (TIME_RE.test(head7) && !THING_RE.test(head7)) return 'time';
  // "The Hebrew word … refers to a tree": judge by the first two sentences
  const two = lead.slice(0, 320);
  if (THING_RE.test(first) || (/^(the|a)\s+(hebrew|greek|aramaic)\s+(word|term)/i.test(first) && THING_RE.test(two))) return 'things';
  return 'teachings';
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
      let lead = (s.paras[0]?.t || '').replace(/^[\s.,;:]+/, '');
      // numbered entries can open with their own meaning in brackets: "[Light]. ‘Father’ of Eliphal…"
      if (s.n && /^[\[(]/.test(lead)) { const [, rest] = splitIntro(lead); if (rest) lead = rest; }
      const body = s.paras.slice(0, 3).map(p => p.t).join(' ');
      s.desc = firstSentence(lead) || firstSentence(body);
      const proper = /^\([A-Z]/.test(e.intro) || !!s.n;
      s.type = classify(lead.length > 60 ? lead : body, proper);
      const sc = classifyScore(lead.length > 60 ? lead : body);
      s.margin = Math.abs(sc.pl - sc.pe);
    }
    if (/LOCATIONS ON MAP|^MAP\b|^(OF|AND|THE|IN|TO) /.test(e.title)) continue;
    // a proper name is written with a capital inside sentences; topics ("ark", "brother-in-law marriage") are not
    if (!/^\([A-Z]/.test(e.intro) && e.subs.every(s => !s.n)) {
      const all = e.subs.flatMap(s => s.paras.map(p => p.t)).join(' ').slice(0, 6000);
      const nm = e.name.split(' ')[0];
      const re = new RegExp('[a-z,;:’)]\\s+' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
      const esc = nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const lower = (all.match(new RegExp('\\b' + esc.toLowerCase() + '\\b', 'g')) || []).length;
      const upper = (all.match(new RegExp('[a-z,;:’)]\\s+' + esc + '\\b', 'g')) || []).length;
      if (!re.test(all) || lower > upper) e.subs.forEach(s => (s.type = 'other'));
    }
    const fix = { SATAN: 'person', ARK: 'other', BEHEMOTH: 'other', LEVIATHAN: 'other' }[e.title];
    if (fix) e.subs.forEach(s => (s.type = fix));
    if (/\b(BOOKS? OF|LETTERS? (TO|OF)|GOOD NEWS|ACCORDING TO)\b/.test(e.title)) e.subs.forEach(s => (s.type = 'other')); // "RUTH, BOOK OF" etc.
    // finer categories: peoples and nations, things, time and festivals, teachings and topics
    for (const s of e.subs) s.type = refineCategory(e, s);
    out.push(e);
  }
  return { vol, printing, code, entries: out };
}

// ---------- building the search index ----------
export const INDEX_FORMAT = 6;
// everyday words that are also Insight topics: too common to be useful as branches
const TOPIC_STOP = new Set(['well', 'still', 'even', 'last', 'like', 'mark', 'rest', 'present', 'number', 'time', 'times', 'day', 'days', 'year', 'years', 'name', 'names', 'word', 'words', 'people', 'land', 'house', 'life', 'way', 'place', 'part', 'end', 'number', 'man', 'men', 'woman', 'women', 'son', 'sons', 'daughter', 'father', 'mother', 'king', 'kings', 'earth', 'world', 'heaven', 'heavens', 'hand', 'hands', 'head', 'heart', 'eye', 'eyes', 'body', 'water', 'city', 'work', 'works', 'power', 'account', 'record', 'book', 'books', 'letter', 'line', 'family', 'kingdom', 'nation', 'nations', 'right', 'left', 'face', 'mouth', 'voice', 'spirit', 'soul', 'flesh', 'blood', 'ground', 'field', 'door', 'river', 'mountain', 'mountains', 'sea', 'gate', 'gates', 'wall', 'walls', 'road', 'thing', 'things', 'first', 'second', 'third', 'one', 'two', 'three', 'seven', 'twelve', 'forty', 'hundred', 'thousand', 'month', 'week', 'hour', 'morning', 'evening', 'night', 'light', 'darkness', 'fire', 'south', 'north', 'east', 'west', 'side', 'back', 'foot', 'feet', 'child', 'children', 'brother', 'brothers', 'sister', 'wife', 'husband', 'servant', 'servants', 'master', 'lord', 'nature', 'form', 'order', 'truth', 'will', 'mind', 'see', 'come', 'came', 'give', 'gave', 'make', 'made', 'take', 'took', 'call', 'called', 'tell', 'told', 'note', 'mean', 'means', 'meaning', 'term', 'expression', 'sense', 'case', 'example', 'evidence', 'view', 'point', 'fact', 'basis', 'reason', 'result', 'purpose', 'manner', 'kind', 'group', 'member', 'members', 'head', 'heads', 'office', 'army', 'war', 'house', 'tent', 'camp', 'city', 'town', 'village', 'stone', 'stones', 'tree', 'trees', 'gold', 'silver', 'bread', 'wine', 'oil', 'food', 'clothing', 'garment', 'garments']);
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
    if (!types.has('person') && !types.has('place') && !types.has('peoples')) return;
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
    if ((tt === 'person' || tt === 'place' || tt === 'peoples') && !names.has(k) && k.length > 1 && !STOP.has(k)) names.set(k, [ti]);
  });
  // Settle unclear person/place calls by how the rest of Insight uses the name:
  // "in Gath", "the city of Gath", "king of Gath" read as a place; "Gath’s son", "Gath said" as a person.
  const weak = new Map();
  entries.forEach((e, i) => {
    if (e.subs.length !== 1 || e.subs[0].n) return;
    const s0 = e.subs[0];
    if (['SATAN', 'BEHEMOTH', 'LEVIATHAN'].includes(e.title)) return;
    if ((s0.type === 'person' || s0.type === 'place') && (s0.margin ?? 99) < 3.5 && !GROUP_RE.test(s0.desc || '')) weak.set(nameKey(e.name), { i, pl: 0, pe: 0 });
  });
  if (weak.size) {
    const PREP = new Set(['in', 'at', 'to', 'from', 'near', 'toward', 'into', 'through', 'around', 'across', 'via', 'within', 'outside', 'reached', 'entered', 'left', 'inhabitants', 'out']);
    const PLOF = new Set(['city', 'land', 'region', 'territory', 'mountains', 'mountain', 'wilderness', 'king', 'kings', 'plains', 'people', 'men', 'gate', 'walls', 'district', 'vicinity', 'ruins', 'site']);
    const PEOF = new Set(['son', 'sons', 'daughter', 'daughters', 'wife', 'father', 'mother', 'brother', 'sister', 'house', 'descendants', 'servant', 'husband']);
    const VERB = new Set(['said', 'went', 'answered', 'replied', 'told', 'asked', 'married', 'died', 'reigned', 'became', 'fathered', 'prayed', 'prophesied', 'wept', 'sent', 'fled', 'returned', 'took', 'gave']);
    for (const e of entries) for (const s of e.subs) for (const p of s.paras) {
      const w = p.t.replace(/[,;:.!?()\[\]—–“”"]/g, ' | ').match(/\||[A-Za-z][A-Za-z’'\-]*/g) || [];
      for (let i = 0; i < w.length; i++) {
        if (!/^[A-Z]/.test(w[i])) continue;
        const base = w[i].replace(/’s$|'s$/, '');
        const v = weak.get(nameKey(base)); if (!v) continue;
        const p1 = (w[i - 1] || '').toLowerCase(), p2 = (w[i - 2] || '').toLowerCase(), n1 = (w[i + 1] || '').toLowerCase();
        if (PREP.has(p1)) v.pl++;
        if (p1 === 'of' && PLOF.has(p2)) v.pl += 1.5;
        if (p1 === 'of' && PEOF.has(p2)) v.pe += 1.5;
        if (/’s$|'s$/.test(w[i]) && PEOF.has(n1)) v.pe += 1.5;
        if (VERB.has(n1)) v.pe++;
        if (['king', 'prophet', 'priest', 'apostle', 'governor'].includes(p1)) v.pe++;
      }
    }
    for (const v of weak.values()) {
      const tot = v.pl + v.pe, s0 = entries[v.i].subs[0];
      if (tot >= 4 && v.pl / tot >= 0.75 && s0.type === 'person') s0.type = 'place';
      else if (tot >= 4 && v.pe / tot >= 0.75 && s0.type === 'place') s0.type = 'person';
    }
  }
  const maxWords = Math.max(...[...names.keys()].map(k => k.split(' ').length));
  // things, time and teachings are written in lowercase in running text ("the barley harvest", "gleaning")
  const topics = new Map();
  entries.forEach((e, i) => {
    if (!e.subs.every(s => s.type === 'things' || s.type === 'time' || s.type === 'teachings')) return;
    if (/\b(BOOKS? OF|LETTERS? (TO|OF)|GOOD NEWS|ACCORDING TO)\b/.test(e.title)) return;
    if (e.subs.length === 1 && /^See [A-Z]/.test(e.subs[0].paras[0]?.t || '')) return;
    const k = nameKey(e.name);
    if (k.length < 4 || k.split(' ').length > 3 || TOPIC_STOP.has(k) || names.has(k)) return;
    if (!topics.has(k)) topics.set(k, []);
    topics.get(k).push(i);
  });
  for (const [k, v] of topics) names.set(k, v); // so the app can look them up like any other name
  const singular = w => w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('es') && topics.has(w.slice(0, -2)) ? w.slice(0, -2) : w.endsWith('s') ? w.slice(0, -1) : w;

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
        // lowercase topic words
        const low = clean.toLowerCase().replace(/[,;:.!?()\[\]—–“”"]/g, ' | ').match(/\||[a-z][a-z\-]*/g) || [];
        for (let i = 0; i < low.length; i++) {
          if (low[i] === '|' || low[i].length < 4 && !(low[i + 1] && low[i + 1] !== '|')) continue;
          for (const n of [3, 2, 1]) {
            if (i + n > low.length || low.slice(i, i + n).includes('|')) continue;
            const parts = low.slice(i, i + n); parts[n - 1] = singular(parts[n - 1]);
            const k = parts.join(' ');
            const k2 = low.slice(i, i + n).join(' ');
            const hit = topics.has(k2) ? k2 : topics.has(k) ? k : null;
            if (hit) { seen.add(hit); i += n - 1; break; }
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
  // how common each name is across Insight: everyday topics mentioned everywhere make poor branches
  const df = {};
  for (const [k, arr] of Object.entries(mentions)) df[k] = arr.length;
  for (const [k] of topics) if ((df[k] || 0) > 1400) {
    delete nameList[k];
    for (const per of links) for (const l of per) delete l[k];
  }
  return { entries, names: nameList, mentions, links, aliases, df };
}
