// Insight Tree — the rebuilt Good Land atlas
// Turns the user's own map pictures into one seamless, real-world map on the device:
// coastlines, seas, lakes and rivers traced from the maps, the road network traced as lines
// (so trips can follow the roads), and every place at its real latitude and longitude.
import { unproject, project, coordOf, haversine, cellCenter } from './goodland.js';
import { RIVERS } from './rivers.js';

// which maps feed which layer, coarse to fine (by the pages they're printed on)
const WATER_SRC = [[4, 5], [33], [16, 17]];
const ROAD_SRC = [[22, 23], [16, 17]];
const findMap = (data, pages) => data.maps.find(m => !m.nogrid && m.cal && pages.every(p => m.pages.includes(p)) && m.pages.length === pages.length);

// ---------------------------------------------------------------- pixels
async function pixels(blob, F) {
  const bmp = await createImageBitmap(blob);
  const W = Math.floor(bmp.width / F), H = Math.floor(bmp.height / F);
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, W, H);
  bmp.close?.();
  return { W, H, F, px: cx.getImageData(0, 0, W, H).data };
}
const tick = () => new Promise(r => setTimeout(r, 0));

// ---------------------------------------------------------------- water: classify, fill, trace outlines
function waterGrid({ W, H, px }) {
  const lab = new Uint8Array(W * H); // 0 unknown, 1 land, 2 water
  for (let j = 0, i = 0; j < W * H; j++, i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const x = j % W, y = (j - x) / W;
    if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3) continue;            // the printed frame
    if (b > r + 18 && b >= g - 8 && b > 120) lab[j] = 2;
    else if ((r > 228 && g > 228 && b > 228) || r + g + b < 330) lab[j] = 0; // white boxes, lettering
    else lab[j] = 1;
  }
  wipeBoxes(lab, W, H);
  // thin strokes (travel routes over the sea, river lines) aren't land or sea
  for (const v of [1, 2]) openClass(lab, W, H, v);
  dropSmall(lab, W, H, 2, 40);
  dropSmall(lab, W, H, 1, 25);
  // unknown pixels take the nearest known value (breadth-first from every known pixel)
  const q = new Int32Array(W * H); let qh = 0, qt = 0;
  for (let j = 0; j < W * H; j++) if (lab[j]) q[qt++] = j;
  while (qh < qt) {
    const p = q[qh++], x = p % W;
    const nb = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W];
    for (const n of nb) if (n >= 0 && n < W * H && !lab[n]) { lab[n] = lab[p]; q[qt++] = n; }
  }
  return lab;
}
// title and legend boxes: big white rectangles; everything inside them is unknown
function wipeBoxes(lab, W, H) {
  const seen = new Uint8Array(W * H), st = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (lab[s] !== 0 || seen[s]) continue;
    let sp = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; st[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = st[--sp]; n++; const x = p % W, y = (p - x) / W;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !seen[p - 1] && !lab[p - 1]) { seen[p - 1] = 1; st[sp++] = p - 1; }
      if (x < W - 1 && !seen[p + 1] && !lab[p + 1]) { seen[p + 1] = 1; st[sp++] = p + 1; }
      if (p >= W && !seen[p - W] && !lab[p - W]) { seen[p - W] = 1; st[sp++] = p - W; }
      if (p < W * (H - 1) && !seen[p + W] && !lab[p + W]) { seen[p + W] = 1; st[sp++] = p + W; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (n > 600 && w > 25 && h > 12 && n / (w * h) > 0.55 && w < W * 0.9) {
      // a box that sits wholly in the sea (or on land) takes that; one on a coast is left as "no data"
      const cnt = [0, 0, 0, 0];
      const look = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H) cnt[lab[y * W + x]]++; };
      for (let x = x0 - 2; x <= x1 + 2; x++) { look(x, y0 - 3); look(x, y1 + 3); }
      for (let y = y0 - 2; y <= y1 + 2; y++) { look(x0 - 3, y); look(x1 + 3, y); }
      const tot = cnt[1] + cnt[2], fillV = tot && cnt[2] / tot >= 0.85 ? 2 : tot && cnt[1] / tot >= 0.85 ? 1 : 3;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) lab[y * W + x] = fillV;
    }
  }
}
function openClass(lab, W, H, v) {
  const er = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (lab[p] !== v) continue;
    let ok = 1; for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) { const c = lab[p + dy * W + dx]; if (c !== v && c !== 0) { ok = 0; break; } }
    er[p] = ok;
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (lab[p] !== v || er[p]) continue;
    let keep = 0; for (let dy = -1; dy <= 1 && !keep; dy++) for (let dx = -1; dx <= 1; dx++) if (er[p + dy * W + dx]) { keep = 1; break; }
    if (!keep) lab[p] = 0x80 | v;   // removed for now
  }
  // put back what was removed if it's a compact blob (a small island), not a long thin stroke
  const seen = new Uint8Array(W * H), st = new Int32Array(W * H), comp = [];
  for (let s = 0; s < W * H; s++) {
    if (lab[s] !== (0x80 | v) || seen[s]) continue;
    let sp = 0; st[sp++] = s; seen[s] = 1; comp.length = 0; let x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (sp) {
      const p = st[--sp]; comp.push(p); const x = p % W, y = (p - x) / W;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = p + dy * W + dx; if (q >= 0 && q < W * H && !seen[q] && lab[q] === (0x80 | v)) { seen[q] = 1; st[sp++] = q; } }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const island = w <= 30 && h <= 30 && comp.length >= 4 && comp.length / (w * h) >= 0.35;
    for (const p of comp) lab[p] = island ? v : 0;
  }
}
function dropSmall(lab, W, H, v, minA, conn8 = false) {
  const seen = new Uint8Array(W * H), st = new Int32Array(W * H), comp = [];
  for (let s = 0; s < W * H; s++) {
    if (lab[s] !== v || seen[s]) continue;
    let sp = 0; st[sp++] = s; seen[s] = 1; comp.length = 0;
    while (sp) {
      const p = st[--sp]; comp.push(p); const x = p % W;
      if (x > 0 && !seen[p - 1] && lab[p - 1] === v) { seen[p - 1] = 1; st[sp++] = p - 1; }
      if (x < W - 1 && !seen[p + 1] && lab[p + 1] === v) { seen[p + 1] = 1; st[sp++] = p + 1; }
      if (p >= W && !seen[p - W] && lab[p - W] === v) { seen[p - W] = 1; st[sp++] = p - W; }
      if (p < W * (H - 1) && !seen[p + W] && lab[p + W] === v) { seen[p + W] = 1; st[sp++] = p + W; }
      if (conn8 && p >= W && p < W * (H - 1) && x > 0 && x < W - 1) for (const q of [p - W - 1, p - W + 1, p + W - 1, p + W + 1]) if (!seen[q] && lab[q] === v) { seen[q] = 1; st[sp++] = q; }
    }
    if (comp.length < minA) for (const p of comp) lab[p] = 0;
  }
}
// marching squares on the water mask → closed rings (grid coordinates)
function outlines(lab, W, H, val = 2) {
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : (lab[y * W + x] === val ? 1 : 0);
  const segs = new Map(); // start point key -> end point
  const key = (x, y) => x * 2 + ',' + y * 2;
  const add = (ax, ay, bx, by) => segs.set(key(ax, ay), [bx, by]);
  for (let y = -1; y < H; y++) for (let x = -1; x < W; x++) {
    const c = at(x, y) * 8 + at(x + 1, y) * 4 + at(x + 1, y + 1) * 2 + at(x, y + 1);
    if (c === 0 || c === 15) continue;
    const T = [x + 0.5, y], R = [x + 1, y + 0.5], B = [x + 0.5, y + 1], L = [x, y + 0.5];
    // water kept on the left of each segment, so rings close consistently
    switch (c) {
      case 1: add(...L, ...B); break; case 2: add(...B, ...R); break; case 3: add(...L, ...R); break;
      case 4: add(...R, ...T); break; case 5: add(...L, ...T); add(...R, ...B); break; case 6: add(...B, ...T); break;
      case 7: add(...L, ...T); break; case 8: add(...T, ...L); break; case 9: add(...T, ...B); break;
      case 10: add(...T, ...R); add(...B, ...L); break; case 11: add(...T, ...R); break; case 12: add(...R, ...L); break;
      case 13: add(...R, ...B); break; case 14: add(...B, ...L); break;
    }
  }
  const rings = [];
  for (const [k0] of segs) {
    if (!segs.has(k0)) continue;
    const ring = []; let k = k0;
    while (segs.has(k)) {
      const [ax, ay] = k.split(',').map(n => +n / 2);
      ring.push([ax, ay]);
      const nx = segs.get(k); segs.delete(k);
      k = key(nx[0], nx[1]);
    }
    if (ring.length > 6) rings.push(ring);
  }
  return rings;
}
function ringSimplify(r, eps) {
  let k = 0, md = -1; for (let i = 1; i < r.length; i++) { const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]); if (d > md) { md = d; k = i; } }
  return rdp(r.slice(0, k + 1), eps).concat(rdp(r.slice(k).concat([r[0]]), eps).slice(1, -1));
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------------------------------------------------------------- lines: rivers and roads
function thin(m, W, H) { // Zhang–Suen
  const P = (x, y) => m[y * W + x];
  let changed = true; const del = [];
  for (let it = 0; changed && it < 40; it++) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        if (!P(x, y)) continue;
        const p2 = P(x, y - 1), p3 = P(x + 1, y - 1), p4 = P(x + 1, y), p5 = P(x + 1, y + 1), p6 = P(x, y + 1), p7 = P(x - 1, y + 1), p8 = P(x - 1, y), p9 = P(x - 1, y - 1);
        const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9; if (B < 2 || B > 6) continue;
        const A = (!p2 && p3) + (!p3 && p4) + (!p4 && p5) + (!p5 && p6) + (!p6 && p7) + (!p7 && p8) + (!p8 && p9) + (!p9 && p2);
        if (A !== 1) continue;
        if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
        del.push(y * W + x);
      }
      for (const i of del) m[i] = 0;
      if (del.length) changed = true;
    }
  }
}
const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
// staircase corners: a pixel whose only two neighbours touch each other adds nothing
function unstair(m, W, H) {
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (!m[p]) continue;
    const nb = []; for (const [dx, dy] of N8) if (m[p + dy * W + dx]) nb.push([dx, dy]);
    if (nb.length === 2 && Math.abs(nb[0][0] - nb[1][0]) <= 1 && Math.abs(nb[0][1] - nb[1][1]) <= 1) m[p] = 0;
    else if (nb.length === 3) {
      // an L of three where the middle one is orthogonal to both others
      const orth = nb.filter(([dx, dy]) => !dx || !dy);
      if (orth.length === 2 && Math.abs(orth[0][0] - orth[1][0]) === 1 && Math.abs(orth[0][1] - orth[1][1]) === 1) {
        const d = nb.find(([dx, dy]) => dx && dy);
        if (d && d[0] === orth[0][0] + orth[1][0] && d[1] === orth[0][1] + orth[1][1]) m[p] = 0;
      }
    }
  }
}
function trace(m, W, H) {
  // ring around a pixel, clockwise from north; a chain pixel has exactly two runs of neighbours
  const R = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]].map(([dx, dy]) => dy * W + dx);
  const runs = p => {
    const v = R.map(o => m[p + o] ? 1 : 0);
    let st = v.findIndex((b, i) => b && !v[(i + 7) % 8]);
    if (st < 0) return v[0] ? [R.slice()] : [];
    const out = []; let cur = null;
    for (let k = 0; k < 8; k++) { const i = (st + k) % 8; if (v[i]) { if (!cur) out.push(cur = []); cur.push(R[i]); } else cur = null; }
    return out;
  };
  const rep = run => run.find(o => o === 1 || o === -1 || o === W || o === -W) ?? run[0];
  const inner = p => { const x = p % W, y = (p - x) / W; return x > 0 && y > 0 && x < W - 1 && y < H - 1; };
  const isNode = new Uint8Array(W * H), seen = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (m[p] && inner(p) && runs(p).length !== 2) isNode[p] = 1;
  const used = new Set(), lines = [];
  const walk = (s, first) => {
    const line = [s]; let prev = s, cur = s + first;
    while (true) {
      line.push(cur);
      if (isNode[cur] || !inner(cur)) { used.add(cur + ':' + (prev - cur)); break; }
      if (seen[cur]) break;
      seen[cur] = 1;
      const rs = runs(cur);
      const nextRun = rs.find(r => !r.includes(prev - cur));
      if (!nextRun) break;
      const nx = cur + rep(nextRun);
      prev = cur; cur = nx;
    }
    return line;
  };
  for (let p = 0; p < W * H; p++) {
    if (!isNode[p]) continue;
    for (const r of runs(p)) { const o = rep(r); if (used.has(p + ':' + o) || seen[p + o]) continue; used.add(p + ':' + o); lines.push(walk(p, o)); }
  }
  for (let p = 0; p < W * H; p++) {
    if (!m[p] || isNode[p] || seen[p] || !inner(p)) continue;
    const rs = runs(p); if (!rs.length) continue;
    lines.push(walk(p, rep(rs[0])));
  }
  return lines.map(l => ({ pts: l.map(p => [p % W, (p - (p % W)) / W]), a: runs(l[0]).length, b: runs(l[l.length - 1]).length }));
}
const plen = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
function maskLines({ W, H, px }, test, minComp, avoid) {
  const m = new Uint8Array(W * H);
  for (let j = 0, i = 0; j < W * H; j++, i += 4) if (test(px[i], px[i + 1], px[i + 2]) && !(avoid && avoid(j))) m[j] = 1;
  // keep only pieces big enough to be lines, not lettering
  const lab = new Uint8Array(W * H); for (let j = 0; j < W * H; j++) if (m[j]) lab[j] = 1;
  dropSmall(lab, W, H, 1, minComp, true);
  for (let j = 0; j < W * H; j++) m[j] = lab[j] ? 1 : 0;
  thin(m, W, H);
  unstair(m, W, H);
  let lines = trace(m, W, H);
  // little spurs off a junction are thinning noise; short loose pieces are kept (labels chop roads up)
  lines = lines.filter(l => l.pts.length > 1 && !(((l.a === 1 && l.b >= 3) || (l.b === 1 && l.a >= 3)) && plen(l.pts) < 8) && !(l.a === 1 && l.b === 1 && plen(l.pts) < 6));
  return lines.map(l => rdp(l.pts, 1.1));
}
// bridge the little gaps where a road passes under a label or a town dot
function bridge(lines, maxGap) {
  const ends = [];
  lines.forEach((l, li) => { if (l.length > 1) { ends.push({ li, p: l[0], q: l[1] }); ends.push({ li, p: l[l.length - 1], q: l[l.length - 2] }); } });
  const deg = new Map(); const k = p => p[0] + ',' + p[1];
  for (const e of ends) deg.set(k(e.p), (deg.get(k(e.p)) || 0) + 1);
  const out = [];
  for (const e of ends) {
    if (deg.get(k(e.p)) > 1) continue;                  // already joined to something
    const dx = e.p[0] - e.q[0], dy = e.p[1] - e.q[1], dl = Math.hypot(dx, dy) || 1;
    let best = null, bs = Infinity;
    lines.forEach((l, li) => {
      for (let i = 0; i < l.length; i++) {
        if (li === e.li && (i < 2 || i > l.length - 3)) continue;
        const v = l[i], vx = v[0] - e.p[0], vy = v[1] - e.p[1], d = Math.hypot(vx, vy);
        if (d < 1 || d > maxGap) continue;
        const cos = (vx * dx + vy * dy) / (d * dl);
        if (cos < (d > maxGap * 0.5 ? 0.8 : 0.45)) continue; // keep going the way the road was heading
        const s = d * (2 - cos);
        if (s < bs) { bs = s; best = v; }
      }
    });
    if (best) out.push([e.p, best]);
  }
  return lines.concat(out);
}

// ---------------------------------------------------------------- map footprints
const footprint = (map, inset = 6) => [[inset, inset], [map.w - inset, inset], [map.w - inset, map.h - inset], [inset, map.h - inset]].map(([x, y]) => { const ll = unproject(map, x, y); return [ll[1], ll[0]]; });
export function inPoly([x, y], poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
const toLL = (map, F) => p => { const ll = unproject(map, p[0] * F, p[1] * F); return [+ll[1].toFixed(4), +ll[0].toFixed(4)]; }; // [lon, lat]

// ---------------------------------------------------------------- build
export async function buildAtlas(data, getBlob, onProgress = () => {}) {
  const layers = [];
  const steps = WATER_SRC.length + ROAD_SRC.length; let step = 0;
  for (const pages of WATER_SRC) {
    const map = findMap(data, pages); step++;
    if (!map) continue;
    onProgress(`Tracing coastlines and rivers (${step} of ${steps})…`, step / steps);
    await tick();
    const F = 2, img = await pixels(await getBlob(map.id), F);
    const lab = waterGrid(img);
    const traceRings = v => outlines(lab, img.W, img.H, v).map(r => ringSimplify(r, 0.7)).filter(r => r.length > 3).map(r => r.map(toLL(map, F)));
    const rings = traceRings(2), land = layers.length ? traceRings(1) : null;
    await tick();
    // rivers: the blue lines on land (not the coastline itself); only the detailed map draws them clearly
    let rivers = [];
    if (pages.includes(17)) {
    const full = await pixels(await getBlob(map.id), 1);
    const nearWater = j => { const x = j % full.W, y = (j - x) / full.W; const gx = Math.floor(x / F), gy = Math.floor(y / F); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = gx + dx, yy = gy + dy; if (xx >= 0 && yy >= 0 && xx < img.W && yy < img.H && lab[yy * img.W + xx] === 2) return true; } return false; };
    rivers = maskLines(full, (r, g, b) => b > r + 30 && b < 240 && r < 170, 30, nearWater).filter(l => plen(l) > 30).map(l => l.map(toLL(map, 1)));
    }
    layers.push({ id: map.id, pages, foot: footprint(map), water: rings, land, rivers });
  }
  const roadLayers = [];
  for (const pages of ROAD_SRC) {
    const map = findMap(data, pages); step++;
    if (!map) continue;
    onProgress(`Tracing roads (${step} of ${steps})…`, step / steps);
    await tick();
    const img = await pixels(await getBlob(map.id), 1);
    let lines = maskLines(img, (r, g, b) => r >= 100 && r <= 215 && g >= 50 && g <= 150 && b <= 110 && r - g >= 38 && g - b >= 10 && r + g + b < 430, 12);
    lines = bridge(lines, Math.max(18, map.w / 30));
    const roads = lines.map(l => l.map(toLL(map, 1)));
    roadLayers.push({ id: map.id, pages, foot: footprint(map, 10), roads });
  }
  // finer road maps replace coarser ones where they overlap
  roadLayers.forEach((L, i) => {
    const finer = roadLayers.slice(i + 1);
    const out = []; L.cuts = [];
    for (const l of L.roads) {
      let cur = [];
      for (const p of l) {
        if (finer.some(f => inPoly(p, f.foot))) { if (cur.length > 1) { out.push(cur); L.cuts.push(cur[cur.length - 1]); } cur = []; }
        else { if (!cur.length && out.length && p !== l[0]) L.cuts.push(p); cur.push(p); }
      }
      if (cur.length > 1) out.push(cur);
    }
    L.roads = out;
  });
  // places at their real-world positions
  onProgress('Placing every town…', 0.97);
  const places = data.places.map((pl, pi) => {
    const g = coordOf(pl);
    let best = null;
    for (const map of data.maps) for (const mk of map.marks || []) {
      if (mk.pi !== pi) continue;
      const scale = map.cal ? Math.abs(map.cal.ay[1]) : 0; // pixels per degree: finer maps win
      const cand = { ll: mk.ll || (map.cal ? unproject(map, mk.x, mk.y) : null), q: mk.q, scale };
      if (!cand.ll) continue;
      if (!best || cand.q > best.q || (cand.q === best.q && cand.scale > best.scale)) best = cand;
    }
    if (best && best.q >= 1) return { ll: best.q === 1 && g ? g : best.ll.map(v => +v.toFixed(4)), rough: false };
    if (best) return { ll: best.ll.map(v => +v.toFixed(4)), rough: true };
    return null;
  });
  // the big rivers, drawn from general geography outside the detailed map
  const fine = layers.find(L => L.pages.includes(17));
  const major = [];
  for (const [name, pts] of Object.entries(RIVERS)) {
    let cur = [];
    for (const [la, lo] of pts) { const p = [lo, la]; if (fine && inPoly(p, fine.foot)) { if (cur.length > 1) major.push({ name, pts: cur }); cur = []; } else cur.push(p); }
    if (cur.length > 1) major.push({ name, pts: cur });
  }
  data.atlas = { format: 1, layers, roadLayers, places, major, graph: roadGraph(roadLayers) };
  onProgress('Done', 1);
}

// ---------------------------------------------------------------- road graph and routing
function roadGraph(roadLayers) {
  const nodes = [], idx = new Map(), edges = [], layerOf = [];
  let curLayer = 0;
  const id = p => { const k = p[0].toFixed(4) + ',' + p[1].toFixed(4); let i = idx.get(k); if (i === undefined) { i = nodes.length; nodes.push([p[1], p[0]]); layerOf.push(curLayer); idx.set(k, i); } return i; };
  roadLayers.forEach((L, li) => { curLayer = li; for (const l0 of L.roads) {
    // a point every half kilometer or so, so towns can join the road anywhere along it
    const l = [l0[0]];
    for (let i = 1; i < l0.length; i++) {
      const a = l0[i - 1], b = l0[i], d = haversine([a[1], a[0]], [b[1], b[0]]), n = Math.ceil(d / 0.6);
      for (let s = 1; s <= n; s++) l.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]);
    }
    for (let i = 1; i < l.length; i++) {
      const a = id(l[i - 1]), b = id(l[i]); if (a === b) continue;
      edges.push([a, b, +haversine(nodes[a], nodes[b]).toFixed(3)]);
    }
  } });
  // where a coarse map's road was cut at the edge of a finer map, carry it on to the nearest finer road
  roadLayers.forEach((L, li) => {
    for (const c of L.cuts || []) {
      const a = idx.get(c[0].toFixed(4) + ',' + c[1].toFixed(4)); if (a === undefined) continue;
      let best = -1, bd = 30;
      nodes.forEach((n, j) => { if (layerOf[j] <= li) return; const d = haversine(nodes[a], n); if (d < bd) { bd = d; best = j; } });
      if (best >= 0) edges.push([a, best, +bd.toFixed(3)]);
    }
  });
  // join line ends that nearly touch (inside one map, and where two maps meet)
  const grid = new Map(), cell = 0.04;
  const gk = (lat, lon) => Math.floor(lat / cell) + ',' + Math.floor(lon / cell);
  nodes.forEach((n, i) => { const k = gk(n[0], n[1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const deg = new Uint16Array(nodes.length); for (const [a, b] of edges) { deg[a]++; deg[b]++; }
  nodes.forEach((n, i) => {
    if (deg[i] !== 1) return;
    let best = -1, bd = 4;
    const [la, lo] = [Math.floor(n[0] / cell), Math.floor(n[1] / cell)];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get((la + dy) + ',' + (lo + dx)) || []) {
      if (j === i) continue; const d = haversine(n, nodes[j]); if (d < bd && d > 0.01) { bd = d; best = j; }
    }
    if (best >= 0) edges.push([i, best, +bd.toFixed(3)]);
  });
  return { nodes, edges };
}
export function makeRouter(graph) {
  if (!graph || !graph.nodes.length) return null;
  const N = graph.nodes.length, adj = Array.from({ length: N }, () => []);
  for (const [a, b, w] of graph.edges) { adj[a].push([b, w]); adj[b].push([a, w]); }
  const near = (ll, max) => { const out = []; graph.nodes.forEach((n, i) => { if (Math.abs(n[0] - ll[0]) > 0.4 || Math.abs(n[1] - ll[1]) > 0.5) return; const d = haversine(ll, n); if (d <= max) out.push([i, d]); }); return out.sort((a, b) => a[1] - b[1]); };
  // a town joins the roads within a few kilometers of it (or the nearest one, a little farther)
  const attach = ll => { let l = near(ll, 3.5); if (!l.length) l = near(ll, 12).slice(0, 1); return l.slice(0, 12); };
  function route(A, B) {
    const straight = haversine(A, B);
    const sa = attach(A), sb = new Map(attach(B).map(([i, d]) => [i, d]));
    if (!sa.length || !sb.size) return { km: straight, straight, path: [A, B], byRoad: false };
    const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
    const heap = [];
    const push = (d, i) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    for (const [i, d] of sa) { if (d < dist[i]) { dist[i] = d; push(d, i); } }
    let bestEnd = -1, bestTot = Infinity;
    while (heap.length) {
      const [d, i] = pop(); if (d > dist[i]) continue;
      if (d >= bestTot) break;
      if (sb.has(i)) { const t = d + sb.get(i); if (t < bestTot) { bestTot = t; bestEnd = i; } }
      for (const [j, w] of adj[i]) { const nd = d + w; if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(nd, j); } }
    }
    // no connection, or a silly detour: fall back to a straight line
    if (bestEnd < 0 || bestTot > straight * 3 + 5) return { km: straight, straight, path: [A, B], byRoad: false };
    const path = [B]; for (let i = bestEnd; i >= 0; i = prev[i]) path.push(graph.nodes[i]); path.push(A); path.reverse();
    return { km: bestTot, straight, path, byRoad: true };
  }
  return { route };
}
export const _t = { unstair, waterGrid, outlines, maskLines, thin, trace, dropSmall, bridge };
