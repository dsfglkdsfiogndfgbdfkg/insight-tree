// Insight Tree — Bible book, chapter and verse search.
// Finds every place the Insight volumes cite a book, a chapter or a verse ("Ge 22:2", "1Sa 17:4-7; 18:1",
// "Esther 2:3"), so a search for "John 3:16" or "Ruth 2" lists the entries that discuss it.

// [Insight abbreviation, name, chapters, other ways people type it]
export const BIBLE = [
  ['Ge', 'Genesis', 50, ['gen', 'gn']], ['Ex', 'Exodus', 40, ['exod', 'exo']], ['Le', 'Leviticus', 27, ['lev', 'lv']], ['Nu', 'Numbers', 36, ['num', 'nm']],
  ['De', 'Deuteronomy', 34, ['deut', 'dt']], ['Jos', 'Joshua', 24, ['josh']], ['Jg', 'Judges', 21, ['judg', 'jdg']], ['Ru', 'Ruth', 4, ['rth']],
  ['1Sa', '1 Samuel', 31, ['1 sam', '1sam', '1 sa']], ['2Sa', '2 Samuel', 24, ['2 sam', '2sam', '2 sa']], ['1Ki', '1 Kings', 22, ['1 kgs', '1kgs', '1 ki']], ['2Ki', '2 Kings', 25, ['2 kgs', '2kgs', '2 ki']],
  ['1Ch', '1 Chronicles', 29, ['1 chron', '1 chr', '1 ch']], ['2Ch', '2 Chronicles', 36, ['2 chron', '2 chr', '2 ch']], ['Ezr', 'Ezra', 10, []], ['Ne', 'Nehemiah', 13, ['neh']],
  ['Es', 'Esther', 10, ['esth', 'est']], ['Job', 'Job', 42, ['jb']], ['Ps', 'Psalms', 150, ['psalm', 'psa', 'pss']], ['Pr', 'Proverbs', 31, ['prov', 'prv']],
  ['Ec', 'Ecclesiastes', 12, ['eccl', 'ecc', 'qoh']], ['Ca', 'Song of Solomon', 8, ['song', 'song of songs', 'sos', 'canticles']], ['Isa', 'Isaiah', 66, ['is']], ['Jer', 'Jeremiah', 52, ['jr']],
  ['La', 'Lamentations', 5, ['lam']], ['Eze', 'Ezekiel', 48, ['ezek', 'ezk']], ['Da', 'Daniel', 12, ['dan', 'dn']], ['Ho', 'Hosea', 14, ['hos']],
  ['Joe', 'Joel', 3, ['jl']], ['Am', 'Amos', 9, []], ['Ob', 'Obadiah', 1, ['obad']], ['Jon', 'Jonah', 4, ['jnh']],
  ['Mic', 'Micah', 7, []], ['Na', 'Nahum', 3, ['nah']], ['Hab', 'Habakkuk', 3, []], ['Zep', 'Zephaniah', 3, ['zeph']],
  ['Hag', 'Haggai', 2, []], ['Zec', 'Zechariah', 14, ['zech']], ['Mal', 'Malachi', 4, []], ['Mt', 'Matthew', 28, ['matt', 'mat']],
  ['Mr', 'Mark', 16, ['mk', 'mrk']], ['Lu', 'Luke', 24, ['lk', 'luk']], ['Joh', 'John', 21, ['jn', 'jhn']], ['Ac', 'Acts', 28, ['act']],
  ['Ro', 'Romans', 16, ['rom', 'rm']], ['1Co', '1 Corinthians', 16, ['1 cor', '1cor', '1 co']], ['2Co', '2 Corinthians', 13, ['2 cor', '2cor', '2 co']], ['Ga', 'Galatians', 6, ['gal']],
  ['Eph', 'Ephesians', 6, ['ephes']], ['Php', 'Philippians', 4, ['phil']], ['Col', 'Colossians', 4, []], ['1Th', '1 Thessalonians', 5, ['1 thess', '1 th']],
  ['2Th', '2 Thessalonians', 3, ['2 thess', '2 th']], ['1Ti', '1 Timothy', 6, ['1 tim', '1 ti']], ['2Ti', '2 Timothy', 4, ['2 tim', '2 ti']], ['Tit', 'Titus', 3, []],
  ['Phm', 'Philemon', 1, ['philem']], ['Heb', 'Hebrews', 13, []], ['Jas', 'James', 5, ['jam', 'jms']], ['1Pe', '1 Peter', 5, ['1 pet', '1 pe']],
  ['2Pe', '2 Peter', 3, ['2 pet', '2 pe']], ['1Jo', '1 John', 5, ['1 jn', '1 joh']], ['2Jo', '2 John', 1, ['2 jn', '2 joh']], ['3Jo', '3 John', 1, ['3 jn', '3 joh']],
  ['Jude', 'Jude', 1, []], ['Re', 'Revelation', 22, ['rev', 'apocalypse']],
];
const norm = s => s.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').replace(/^(first|i) /, '1 ').replace(/^(second|ii) /, '2 ').replace(/^(third|iii) /, '3 ').trim();
// every way of writing a book, mapped to its number
const BOOK_OF = new Map();
BIBLE.forEach(([ab, name, , alts], i) => {
  for (const s of [ab, name, ...alts]) { BOOK_OF.set(norm(s), i); BOOK_OF.set(norm(s).replace(' ', ''), i); }
  if (name.endsWith('s') && name !== 'Acts') BOOK_OF.set(norm(name.slice(0, -1)), i);   // "Psalm", "Proverb"
});
export const bookName = b => BIBLE[b][1];
export const bookAbbr = b => BIBLE[b][0];

// what the user typed: "John 3:16", "Jn 3:16-18", "Genesis 22", "1 Sam 17", "Ruth" -> { b, c, v, v2 } or null
export function parseQuery(q) {
  const m = norm(q).match(/^((?:[123] ?)?[a-z][a-z ]*?)\s*(?:(\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?)?$/);
  if (!m) return null;
  const b = BOOK_OF.get(m[1].trim()) ?? BOOK_OF.get(m[1].replace(/ /g, ''));
  if (b === undefined) return null;
  let c = m[2] ? +m[2] : null, v = m[3] ? +m[3] : null, v2 = m[4] ? +m[4] : null;
  // one-chapter books: "Jude 9" is verse 9
  if (c && !v && BIBLE[b][2] === 1 && c > 1) { v = c; c = 1; }
  if (c && (c < 1 || c > BIBLE[b][2])) return null;
  return { b, c, v, v2: v2 && v2 >= v ? v2 : v };
}
export function refLabel({ b, c, v, v2 }) {
  return bookName(b) + (c ? ' ' + (BIBLE[b][2] === 1 && v ? '' : c) + (v ? (BIBLE[b][2] === 1 ? '' : ':') + v + (v2 && v2 !== v ? '–' + v2 : '') : '') : '');
}

// citations in Insight text. A book (abbreviated or written out), then chapter:verse lists;
// "; 25:9" carries on the same book, "; Ex 1:1" starts another.
const ABBR = BIBLE.map(x => x[0]);
const FULL = BIBLE.map(x => x[1]).filter(n => !/^Job$|^Jude$/.test(n));
const BOOK_RE = [...ABBR, ...FULL, 'Psalm', 'Song of Songs'].map(s => s.replace(/ /g, '\\s')).sort((a, b) => b.length - a.length).join('|');
const CV = '\\d{1,3}\\s?:\\s?\\d{1,3}(?:\\s?[-–]\\s?\\d{1,3}(?::\\d{1,3})?)?(?:\\s?,\\s?\\d{1,3}(?:\\s?[-–]\\s?\\d{1,3})?(?!\\s?:))*';
const CITE_RE = new RegExp(`(?<![\\w])(${BOOK_RE})\\s(${CV}(?:\\s?;\\s?(?:${CV}|\\d{1,3}(?=\\s?[;)])))*)`, 'g');
// "(Ex 28)" / "(Ps 23; 24)": whole chapters, only inside parentheses
const CH_RE = new RegExp(`\\((${ABBR.map(s => s.replace(/ /g, '\\s')).sort((a, b) => b.length - a.length).join('|')})\\s(\\d{1,3}(?:\\s?;\\s?\\d{1,3})*)\\)`, 'g');

function bookIndex(tok) { return BOOK_OF.get(norm(tok)) ?? BOOK_OF.get(norm(tok).replace(/ /g, '')); }

// -> [{ b, c, v0, v1, at, len }]  (v0 = 0 for a whole chapter)
export function citesIn(text) {
  const out = [];
  let m;
  CITE_RE.lastIndex = 0;
  while ((m = CITE_RE.exec(text))) {
    const b = bookIndex(m[1]); if (b === undefined) continue;
    const at = m.index, len = m[0].length;
    for (const part of m[2].split(/\s?;\s?/)) {
      const p = part.replace(/\s/g, '');
      const cm = p.match(/^(\d+)(?::(.+))?$/); if (!cm) continue;
      const c = +cm[1]; if (c < 1 || c > BIBLE[b][2]) continue;
      if (!cm[2]) { out.push({ b, c, v0: 0, v1: 0, at, len }); continue; }
      for (const seg of cm[2].split(',')) {
        const sm = seg.match(/^(\d+)(?:[-–](\d+)(?::(\d+))?)?$/); if (!sm) continue;
        const v0 = +sm[1], v1 = sm[3] ? 999 : sm[2] ? +sm[2] : v0;   // "1:1–2:4": to the end of the chapter
        out.push({ b, c, v0, v1: Math.max(v0, v1), at, len });
      }
    }
  }
  CH_RE.lastIndex = 0;
  while ((m = CH_RE.exec(text))) {
    const b = bookIndex(m[1]); if (b === undefined) continue;
    for (const c of m[2].split(/\s?;\s?/).map(Number)) if (c >= 1 && c <= BIBLE[b][2]) out.push({ b, c, v0: 0, v1: 0, at: m.index + 1, len: m[0].length - 2 });
  }
  onesIn(text, out);
  return out;
}

// one-chapter books are cited by verse alone: "Jude 9", "Phm 10, 11", "Ob 3-5"
const ONE_RE = /(?<![\w])(Ob|Obadiah|Phm|Philemon|2Jo|3Jo|Jude)\s(\d{1,2}(?:\s?[-–]\s?\d{1,2})?(?:\s?,\s?\d{1,2}(?:\s?[-–]\s?\d{1,2})?)*)(?!\s?:|\d)/g;
function onesIn(text, out) {
  let m;
  ONE_RE.lastIndex = 0;
  while ((m = ONE_RE.exec(text))) {
    const b = bookIndex(m[1]); if (b === undefined) continue;
    for (const seg of m[2].replace(/\s/g, '').split(',')) {
      const sm = seg.match(/^(\d+)(?:[-–](\d+))?$/); if (!sm) continue;
      out.push({ b, c: 1, v0: +sm[1], v1: Math.max(+sm[1], sm[2] ? +sm[2] : +sm[1]), at: m.index, len: m[0].length });
    }
  }
}

// the whole index: book -> chapter -> [[ei, si, pi, v0, v1, at, len]]
export function buildScriptureIndex(entries) {
  const idx = BIBLE.map(() => new Map());
  entries.forEach((e, ei) => e.subs.forEach((s, si) => s.paras.forEach((p, pi) => {
    for (const r of citesIn(p.t)) {
      const ch = idx[r.b];
      if (!ch.has(r.c)) ch.set(r.c, []);
      ch.get(r.c).push([ei, si, pi, r.v0, r.v1, r.at, r.len]);
    }
  })));
  return idx;
}
