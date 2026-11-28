// Insight Tree — "See the Good Land" maps
// Reads the user's own EPUB on the device, builds a place index with map grid positions,
// lines each map up with real-world coordinates (for distances), and draws an interactive viewer.
import { GAZETTEER } from './gazetteer.js';

// ---------------------------------------------------------------- tiny ZIP reader (EPUB is a ZIP)
export async function unzip(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('That file isn’t a valid EPUB.');
  const n = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
  const files = new Map();
  let p = cdOff;
  const dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    files.set(name, { method, csize, lho });
    p += 46 + nlen + xlen + clen;
  }
  async function read(name) {
    const f = files.get(name); if (!f) return null;
    const ln = dv.getUint16(f.lho + 26, true), lx = dv.getUint16(f.lho + 28, true);
    const data = new Uint8Array(buf, f.lho + 30 + ln + lx, f.csize);
    if (f.method === 0) return data.slice();
    const ds = new DecompressionStream('deflate-raw');
    const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(out);
  }
  return { names: [...files.keys()], read };
}

// ---------------------------------------------------------------- map layout knowledge
// For each chapter (by the page it starts on): which picture is the grid map, its pages and its grid.
// "largest"/"smallest" pick among the chapter's pictures; anything else is shown without a grid.
const LAYOUT = {
  4: [{ pick: 'largest', pages: [4, 5], cols: 8, rows: 5 }],
  6: [{ pick: 'largest', pages: [6, 7], cols: 8, rows: 5 }],
  8: [{ pick: 'largest', pages: [8, 9], cols: 9, rows: 12 }],
  10: [{ pick: 'largest', pages: [10, 11], cols: 9, rows: 12 }],
  14: [{ pick: 'largest', pages: [14, 15], cols: 9, rows: 12 }],
  16: [{ pick: 'largest', pages: [16, 17], cols: 9, rows: 12 }],
  18: [{ pick: 'largest', pages: [18, 19], cols: 8, rows: 13 }],
  22: [{ pick: 'largest', pages: [22, 23], cols: 8, rows: 5 }],
  24: [{ pick: 'largest', pages: [24, 25], cols: 8, rows: 5 }],
  26: [{ pick: 'largest', pages: [26], cols: 8, rows: 5 }, { pick: 'smallest', pages: [27], cols: 5, rows: 4 }],
  28: [{ pick: 'largest', pages: [28, 29], cols: 9, rows: 12 }],
  32: [{ pick: 'smallest', pages: [32], cols: 8, rows: 4 }, { pick: 'largest', pages: [33], cols: 8, rows: 5 }],
};
// maps whose places are only listed by page (no grid)
const NOGRID_PAGES = { 6: [7], 12: [13], 16: [17], 18: [18], 20: [21], 30: [31] };

export const nk = s => s.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
const baseName = s => s.replace(/\s*\[[^\]]*\]/g, '').replace(/\s*\([^)]*\)/g, '').replace(/\(ia\)|\(s\)|\(h\)/g, '').trim();

// ---------------------------------------------------------------- import
export async function importGoodLand(file, onProgress = () => {}) {
  onProgress('Opening the EPUB…', 0.05);
  const zip = await unzip(await file.arrayBuffer());
  const dec = new TextDecoder();
  const opfPath = (dec.decode(await zip.read('META-INF/container.xml') || new Uint8Array()).match(/full-path="([^"]+)"/) || [])[1];
  if (!opfPath) throw new Error('That EPUB has no table of contents.');
  const root = opfPath.replace(/[^/]*$/, '');
  const opf = dec.decode(await zip.read(opfPath));
  if (!/Good Land/i.test(opf)) throw new Error('That EPUB doesn’t look like “See the Good Land.”');
  const parser = new DOMParser();
  const manifest = {};
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = (m[0].match(/\bid="([^"]+)"/) || [])[1], href = (m[0].match(/\bhref="([^"]+)"/) || [])[1];
    if (id && href) manifest[id] = href;
  }
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map(m => manifest[m[1]]).filter(Boolean);
  const docs = [];
  for (let i = 0; i < spine.length; i++) {
    const href = spine[i];
    const raw = await zip.read(root + href); if (!raw) continue;
    const doc = parser.parseFromString(dec.decode(raw), 'text/html');
    docs.push({ href, doc, title: (doc.querySelector('title')?.textContent || '').trim() });
    onProgress('Reading chapters…', 0.1 + 0.3 * (i / spine.length));
  }
  // page each chapter starts on (from the Contents page)
  const contents = docs.find(d => /^Contents$/i.test(d.title));
  const startPage = {};
  if (contents) {
    const txt = contents.doc.body.textContent.replace(/\s+/g, ' ');
    for (const m of txt.matchAll(/(\d{1,2})\s+([^\d]+?)(?=\s+\d{1,2}\s|$)/g)) startPage[norm(m[2])] = +m[1];
  }
  const maps = [], chapters = [];
  const images = {};
  for (const d of docs) {
    if (/^(Contents|Cover)$/i.test(d.title) || /Index to Maps/i.test(d.title)) continue;
    const imgs = [...d.doc.querySelectorAll('img')].map(im => ({ src: im.getAttribute('src'), alt: im.getAttribute('alt') || '' }));
    if (!imgs.length) continue;
    const page = /Title Page/i.test(d.title) ? 2 : (startPage[norm(d.title)] ?? null);
    const text = [...d.doc.querySelectorAll('p')].map(p => p.textContent.replace(/\s+/g, ' ').trim()).filter(t => t.length > 40);
    chapters.push({ title: d.title, page, text });
    // load picture sizes so we can tell the main map from insets
    const loaded = [];
    for (const im of imgs) {
      const path = resolvePath(root + d.href, im.src);
      const bytes = await zip.read(path); if (!bytes) continue;
      const blob = new Blob([bytes], { type: /\.png$/i.test(path) ? 'image/png' : 'image/jpeg' });
      const bmp = await createImageBitmap(blob).catch(() => null);
      const id = path.split('/').pop();
      images[id] = blob;
      loaded.push({ id, alt: im.alt, w: bmp?.width || 1000, h: bmp?.height || 800, sym: bmp ? findSymbols(bmp) : [] });
      bmp?.close?.();
    }
    const bySize = [...loaded].sort((a, b) => b.w * b.h - a.w * a.h);
    const used = new Set();
    for (const rule of LAYOUT[page] || []) {
      const im = rule.pick === 'smallest' ? bySize.filter(x => !used.has(x.id)).slice(-1)[0] : bySize.find(x => !used.has(x.id));
      if (!im) continue;
      used.add(im.id);
      maps.push({ id: im.id, title: d.title, alt: im.alt, page, pages: rule.pages, cols: rule.cols, rows: rule.rows, w: im.w, h: im.h, sym: im.sym });
    }
    for (const im of loaded) if (!used.has(im.id)) {
      const pages = page === 2 ? [2, 3] : (NOGRID_PAGES[page] || [page, page + 1]);
      maps.push({ id: im.id, title: d.title, alt: im.alt, page, pages, cols: 0, rows: 0, w: im.w, h: im.h, nogrid: true });
    }
    onProgress('Reading maps…', 0.45 + 0.35 * (chapters.length / 16));
  }
  // the index: "Bethlehem (Ephrath) [Judah] 7; 15 E8; 17 E9; 18; 19 D10; 29 D10"
  const idxDoc = docs.find(d => /Index to Maps/i.test(d.title));
  const places = [];
  if (idxDoc) {
    for (const p of idxDoc.doc.querySelectorAll('p')) {
      const html = p.innerHTML;
      if (!/<strong>\s*\d/.test(html) && !/\(See /.test(p.textContent)) continue;
      const text = p.textContent.replace(/\s+/g, ' ').trim();
      const see = text.match(/^(.*?)\s*\(See ([^)]+)\)/);
      const name = (see ? see[1] : text.split(/\s(?=\d)/)[0]).trim();
      const refs = [];
      // "<strong>7; 15</strong> E8": page 7 only names it; the square belongs to the last page
      for (const m of html.matchAll(/<strong>([\d;,\s]+)<\/strong>((?:(?!<strong>)[^<])*)/g)) {
        const pages = m[1].split(/[;,]/).map(s => parseInt(s, 10)).filter(n => n > 0);
        const cells = [...m[2].matchAll(/\b([A-N])(\d{1,2})\b/g)].map(c => c[1] + c[2]);
        pages.forEach((pg, i) => {
          if (i === pages.length - 1 && cells.length) cells.forEach(c => refs.push({ page: pg, cell: c }));
          else refs.push({ page: pg, cell: null });
        });
      }
      const alts = [...name.matchAll(/\(([^)]+)\)/g)].map(m => m[1]).filter(a => !/^ia$|^s$|^h$/.test(a));
      const note = (name.match(/\[([^\]]+)\]/) || [])[1] || '';
      places.push({ name, base: baseName(name), alts, note, refs, see: see ? see[2] : null });
    }
  }
  onProgress('Lining maps up with the real world…', 0.85);
  const data = { format: 3, importedAt: Date.now(), maps, chapters, places };
  calibrateAll(data);
  placeAll(data);
  // rebuild the maps as one real-world atlas (coastlines, rivers, roads, every place)
  const { buildAtlas } = await import('./atlas.js');
  await buildAtlas(data, async id => images[id], (t, f) => onProgress(t, 0.88 + 0.12 * f));
  onProgress('Done', 1);
  return { data, images };
}
const norm = s => s.replace(/[“”‘’"']/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
function resolvePath(fromFile, rel) {
  const parts = fromFile.split('/'); parts.pop();
  for (const seg of rel.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');
}

// ---------------------------------------------------------------- town symbols
// Finds the little filled dots, squares and triangles that mark towns (dark, red or orange blobs about 5–16 px).
function findSymbols(bmp) {
  const W = bmp.width, H = bmp.height;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0);
  const px = cx.getImageData(0, 0, W, H).data;
  const cls = new Uint8Array(W * H);
  for (let i = 0, j = 0; j < W * H; i += 4, j++) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    if (r + g + b < 200) cls[j] = 1;
    else if (r > 170 && g < 80 && b < 80) cls[j] = 2;
    else if (r > 200 && g > 110 && g < 170 && b < 60) cls[j] = 3;
  }
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H);
  const out = [];
  for (let s = 0; s < W * H; s++) {
    if (!cls[s] || seen[s]) continue;
    const c = cls[s]; let sp = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p - x) / W; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (n > 400) continue;
      if (x > 0 && !seen[p - 1] && cls[p - 1] === c) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < W - 1 && !seen[p + 1] && cls[p + 1] === c) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && !seen[p - W] && cls[p - W] === c) { seen[p - W] = 1; stack[sp++] = p - W; }
      if (y < H - 1 && !seen[p + W] && cls[p + W] === c) { seen[p + W] = 1; stack[sp++] = p + W; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w < 5 || h < 5 || w > 16 || h > 16 || Math.max(w, h) / Math.min(w, h) > 1.5 || n / (w * h) < 0.45) continue;
    out.push([Math.round((x0 + x1 + 1) / 2), Math.round((y0 + y1 + 1) / 2)]);
  }
  return out;
}

// ---------------------------------------------------------------- grid and calibration
export function mapForPage(data, page, needGrid) {
  return data.maps.find(m => m.pages.includes(page) && (!needGrid || !m.nogrid)) || (needGrid ? null : data.maps.find(m => m.pages.includes(page)));
}
export function cellCenter(map, cell) {
  const c = cell.charCodeAt(0) - 65, r = parseInt(cell.slice(1), 10) - 1;
  const cw = map.w / map.cols, ch = map.h / map.rows;
  return [(c + 0.5) * cw, (r + 0.5) * ch];
}
export function coordOf(place) {
  const keys = [nk(place.base), ...place.alts.map(a => nk(baseName(a))), nk(place.name.replace(/\s*\[[^\]]*\]/g, ''))];
  if (/macedonia/i.test(place.note)) keys.unshift(nk(place.base) + ' [macedonia]');
  for (const k of keys) if (GAZETTEER[k]) return GAZETTEER[k];
  return null;
}
// least-squares affine fit: pixel = A · [lon, lat, 1]
function fitAffine(pts) {
  const solve3 = (M, v) => {
    const m = M.map((r, i) => [...r, v[i]]);
    for (let i = 0; i < 3; i++) {
      let p = i; for (let j = i + 1; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
      [m[i], m[p]] = [m[p], m[i]];
      if (Math.abs(m[i][i]) < 1e-12) return null;
      for (let j = 0; j < 3; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k < 4; k++) m[j][k] -= f * m[i][k]; }
    }
    return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
  };
  const ATA = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], ATx = [0, 0, 0], ATy = [0, 0, 0];
  for (const { lon, lat, x, y } of pts) {
    const r = [lon, lat, 1];
    for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) ATA[i][j] += r[i] * r[j]; ATx[i] += r[i] * x; ATy[i] += r[i] * y; }
  }
  const ax = solve3(ATA, ATx), ay = solve3(ATA, ATy);
  return ax && ay ? { ax, ay } : null;
}
export function calibrateAll(data) {
  for (const map of data.maps) {
    if (map.nogrid) continue;
    let pts = [];
    for (const pl of data.places) {
      const ll = coordOf(pl); if (!ll) continue;
      for (const r of pl.refs) if (r.cell && map.pages.includes(r.page)) {
        const [x, y] = cellCenter(map, r.cell);
        pts.push({ lat: ll[0], lon: ll[1], x, y });
      }
    }
    const cell = Math.max(map.w / map.cols, map.h / map.rows);
    for (let iter = 0; iter < 4 && pts.length >= 4; iter++) {
      const fit = fitAffine(pts); if (!fit) break;
      const res = pts.map(p => Math.hypot(fit.ax[0] * p.lon + fit.ax[1] * p.lat + fit.ax[2] - p.x, fit.ay[0] * p.lon + fit.ay[1] * p.lat + fit.ay[2] - p.y));
      const keep = pts.filter((p, i) => res[i] < cell * 1.2);
      if (keep.length === pts.length) break;
      pts = keep;
    }
    let fit = pts.length >= 4 ? fitAffine(pts) : null;
    // the index only says which square a place is in: nudge the fit until each place falls inside its own square
    if (fit) {
      const cw = map.w / map.cols, ch = map.h / map.rows, mx = cw * 0.12, my = ch * 0.12;
      for (let it = 0; it < 25; it++) {
        const tgt = pts.map(p => {
          const px = fit.ax[0] * p.lon + fit.ax[1] * p.lat + fit.ax[2], py = fit.ay[0] * p.lon + fit.ay[1] * p.lat + fit.ay[2];
          const x0 = p.x - cw / 2 + mx, x1 = p.x + cw / 2 - mx, y0 = p.y - ch / 2 + my, y1 = p.y + ch / 2 - my;
          return { lon: p.lon, lat: p.lat, x: Math.min(x1, Math.max(x0, px)), y: Math.min(y1, Math.max(y0, py)) };
        });
        const nf = fitAffine(tgt); if (!nf) break;
        fit = nf;
      }
    }
    // then line the known places up with the town symbols actually printed on the map
    const sym = map.sym || [];
    if (fit && sym.length > 10) {
      const cw = map.w / map.cols, ch = map.h / map.rows, cell = Math.min(cw, ch);
      for (let it = 0, rad = 0.35; it < 4; it++, rad = 0.2) {
        const pairs = [];
        for (const p of pts) {
          const px = fit.ax[0] * p.lon + fit.ax[1] * p.lat + fit.ax[2], py = fit.ay[0] * p.lon + fit.ay[1] * p.lat + fit.ay[2];
          let best = null, bd = rad * cell;
          for (const s of sym) { const d = Math.hypot(s[0] - px, s[1] - py); if (d < bd) { bd = d; best = s; } }
          if (best) pairs.push({ lon: p.lon, lat: p.lat, x: best[0], y: best[1] });
        }
        if (pairs.length < 6) break;
        const nf = fitAffine(pairs); if (!nf) break;
        fit = nf; map.symN = pairs.length;
      }
    }
    if (fit) { map.cal = fit; map.calN = pts.length; }
  }
}
export const project = (map, lat, lon) => [map.cal.ax[0] * lon + map.cal.ax[1] * lat + map.cal.ax[2], map.cal.ay[0] * lon + map.cal.ay[1] * lat + map.cal.ay[2]];
export function unproject(map, x, y) {
  const [a, b, c] = map.cal.ax, [d, e, f] = map.cal.ay;
  const det = a * e - b * d; if (Math.abs(det) < 1e-12) return null;
  const lon = ((x - c) * e - b * (y - f)) / det, lat = (a * (y - f) - (x - c) * d) / det;
  return [lat, lon];
}
// Work out every marker once: q 2 = on a printed town symbol, 1 = from real coordinates, 0 = middle of its square
export function placeAll(data) {
  data.places.forEach((pl, pi) => pl.refs.forEach(r => { r.pi = pi; }));
  for (const map of data.maps) {
    if (map.nogrid) { map.marks = []; continue; }
    const cw = map.w / map.cols, ch = map.h / map.rows, cell = Math.min(cw, ch);
    const sym = map.sym || [], taken = new Set();
    const marks = [];
    data.places.forEach((pl, pi) => {
      for (const r of pl.refs) if (r.cell && map.pages.includes(r.page)) {
        const [cx, cy] = cellCenter(map, r.cell);
        const ll = coordOf(pl);
        let m = { pi, page: r.page, cell: r.cell, x: cx, y: cy, q: 0, ll: null };
        if (ll && map.cal) {
          const [px, py] = project(map, ll[0], ll[1]);
          if (Math.abs(px - cx) <= cw * 0.62 && Math.abs(py - cy) <= ch * 0.62) m = { ...m, x: px, y: py, q: 1, ll };
        }
        marks.push(m);
      }
    });
    // snap projected places to the nearest free symbol, closest pairs first
    const cand = [];
    marks.forEach((m, mi) => { if (m.q === 1) sym.forEach((s, si) => { const d = Math.hypot(s[0] - m.x, s[1] - m.y); if (d < cell * 0.16) cand.push([d, mi, si]); }); });
    cand.sort((a, b) => a[0] - b[0]);
    const done = new Set();
    for (const [, mi, si] of cand) { if (done.has(mi) || taken.has(si)) continue; done.add(mi); taken.add(si); marks[mi].x = sym[si][0]; marks[mi].y = sym[si][1]; marks[mi].q = 2; }
    // a square with one unplaced name and one free symbol: that symbol is the place
    const byCell = new Map();
    marks.forEach((m, mi) => { if (m.q === 0) { if (!byCell.has(m.cell)) byCell.set(m.cell, []); byCell.get(m.cell).push(mi); } });
    for (const [c, list] of byCell) {
      if (list.length !== 1) continue;
      const [cx, cy] = cellCenter(map, c);
      const free = sym.map((s, si) => si).filter(si => !taken.has(si) && Math.abs(sym[si][0] - cx) < cw / 2 && Math.abs(sym[si][1] - cy) < ch / 2);
      if (free.length === 1) { const m = marks[list[0]]; taken.add(free[0]); m.x = sym[free[0]][0]; m.y = sym[free[0]][1]; m.q = 2; }
    }
    // distances: real coordinates when known, otherwise read back from the map
    for (const m of marks) {
      if (!m.ll && map.cal && m.q > 0) m.ll = unproject(map, m.x, m.y);
      if (m.ll) m.ll = [+m.ll[0].toFixed(4), +m.ll[1].toFixed(4)];
      m.x = Math.round(m.x); m.y = Math.round(m.y);
    }
    map.marks = marks;
    delete map.sym;
  }
}
// where to put a place on a map: real coordinates when they agree with the index grid, else the grid cell
export function placeOnMap(map, place, ref) {
  const [cx, cy] = cellCenter(map, ref.cell);
  const ll = coordOf(place);
  if (ll && map.cal) {
    const [px, py] = project(map, ll[0], ll[1]);
    const cw = map.w / map.cols, ch = map.h / map.rows;
    if (Math.abs(px - cx) <= cw * 1.05 && Math.abs(py - cy) <= ch * 1.05) return { x: px, y: py, exact: true, ll };
  }
  const ll2 = ll || (map.cal ? unproject(map, cx, cy) : null);
  return { x: cx, y: cy, exact: false, ll: ll2 };
}
export function haversine(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------- lookups shared with the tree
export function buildLookup(data) {
  const byKey = new Map();
  data.places.forEach((pl, i) => {
    const keys = new Set([nk(pl.base), ...pl.alts.map(a => nk(baseName(a)))]);
    for (const k of keys) { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(i); }
  });
  return byKey;
}
// the places in the atlas that match an Insight entry; when several share the name, prefer the one
// whose [tribe/region] note appears in the entry's own text
export function matchPlaces(data, lookup, name, contextText = '') {
  const ids = lookup.get(nk(name)) || [];
  let list = ids.map(i => data.places[i]).filter(p => !p.see && p.refs.length);
  if (list.length > 1 && contextText) {
    const scored = list.map(p => ({ p, s: p.note && p.note.split(/[/,]/).some(w => w.trim() && contextText.includes(w.trim())) ? 1 : 0 }));
    if (scored.some(x => x.s)) list = scored.filter(x => x.s).map(x => x.p);
  }
  return list;
}
// pick the best map to show a place: the big Promised Land map first, then the grid map with most detail
export function bestRef(data, place) {
  const grid = place.refs.filter(r => r.cell && mapForPage(data, r.page, true));
  const pref = [19, 18, 29, 15, 17, 11, 9, 33, 26, 24, 23, 7, 5, 32, 27];
  const rank = r => { const i = pref.indexOf(r.page); return i < 0 ? 99 : i; };
  grid.sort((a, b) => rank(a) - rank(b));
  return grid[0] || place.refs[0] || null;
}
