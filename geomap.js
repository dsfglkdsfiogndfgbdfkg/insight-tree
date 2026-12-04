// Insight Tree — the map that slides in under a Places › Cities branch of the tree.
// Draws the Good Land atlas (traced from the book's maps) in the tree's own coordinates, so city
// circles can sit on their real locations while the tree pans and zooms as usual.
const K = Math.cos(31.5 * Math.PI / 180);   // same projection as the atlas viewer
const C = { land: '#f2ead6', water: '#bddcf0', river: '#6aaad6', road: '#b0804f', edge: 'rgba(40,52,70,.18)', grid: 'rgba(120,110,90,.18)', ink: '#6b6250' };
const SERIF = 'Georgia,"Times New Roman",serif';
const FONT = '"Poppins","Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif';

export const worldOf = ll => [ll[1] * K, -ll[0]];

export function buildGeoPaths(at) {
  if (!at?.layers) return null;
  const ring = (p, r) => { r.forEach((q, i) => i ? p.lineTo(q[0] * K, -q[1]) : p.moveTo(q[0] * K, -q[1])); p.closePath(); };
  const line = (p, l) => l.forEach((q, i) => i ? p.lineTo(q[0] * K, -q[1]) : p.moveTo(q[0] * K, -q[1]));
  const layers = at.layers.map(L => {
    const foot = new Path2D(); ring(foot, L.foot);
    const land = L.land ? new Path2D() : null; if (land) L.land.forEach(r => ring(land, r));
    const water = new Path2D(); L.water.forEach(r => ring(water, r));
    const rivers = new Path2D(); L.rivers.forEach(l => line(rivers, l));
    return { foot, land, water, rivers };
  });
  const roads = new Path2D(); (at.roadLayers || []).forEach(L => L.roads.forEach(l => line(roads, l)));
  const major = new Path2D(); (at.major || []).forEach(r => line(major, r.pts));
  return { layers, roads, major };
}

const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// geo: { S, ox, oy, frame:{x0,y0,x1,y1}, t0, leaving, pts:[[gx,gy]] }  (frame and pts in tree coordinates)
// view: { cam, W, H, dpr, now }  from the tree's drawing loop
export function drawGeoMap(ctx, paths, geo, view) {
  const { cam, W, H, dpr, now } = view;
  const DUR = 1300;
  let t = Math.min(1, Math.max(0, (now - geo.t0) / DUR));
  // slide in from the right; slide back out to the right when leaving
  const slide = geo.leaving ? easeInOut(t) * (W + 40) : (1 - easeOut(t)) * (W + 40);
  const alpha = geo.leaving ? 1 - t : Math.min(1, t * 1.6);
  const sx = x => (x - cam.x) * cam.z + W / 2 + slide, sy = y => (y - cam.y) * cam.z + H / 2;
  const f = geo.frame;
  const X0 = sx(f.x0), Y0 = sy(f.y0), X1 = sx(f.x1), Y1 = sy(f.y1);
  if (X0 > W || X1 < 0 || Y0 > H || Y1 < 0) return t >= 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = alpha;
  // card with a soft shadow
  const r = 18;
  const card = new Path2D();
  card.moveTo(X0 + r, Y0); card.arcTo(X1, Y0, X1, Y1, r); card.arcTo(X1, Y1, X0, Y1, r); card.arcTo(X0, Y1, X0, Y0, r); card.arcTo(X0, Y0, X1, Y0, r); card.closePath();
  ctx.save();
  ctx.shadowColor = 'rgba(30,45,90,.22)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 8;
  ctx.fillStyle = paths ? C.water : '#efe8d6'; ctx.fill(card);
  ctx.restore();
  ctx.save(); ctx.clip(card);
  const s = geo.S * cam.z;
  const tx = (geo.ox - cam.x) * cam.z + W / 2 + slide, ty = (geo.oy - cam.y) * cam.z + H / 2;
  if (paths) {
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * tx, dpr * ty);
    paths.layers.forEach((L, i) => {
      ctx.fillStyle = C.land;
      if (i === 0 || !L.land) ctx.fill(L.foot); else ctx.fill(L.land, 'evenodd');
      ctx.fillStyle = C.water; ctx.fill(L.water, 'evenodd');
    });
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = C.river; ctx.lineWidth = Math.max(1, Math.min(2.4, s / 60)) / s;
    paths.layers.forEach(L => ctx.stroke(L.rivers)); ctx.stroke(paths.major);
    ctx.strokeStyle = C.road; ctx.globalAlpha = alpha * 0.55; ctx.lineWidth = Math.max(0.7, Math.min(1.8, s / 80)) / s;
    ctx.stroke(paths.roads); ctx.globalAlpha = alpha;
  } else {
    // no atlas yet: a plain parchment with latitude and longitude lines
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    const step = s > 400 ? 0.25 : s > 120 ? 1 : 5;
    const lon0 = Math.floor(((f.x0 - geo.ox) / geo.S) / K / step) * step, lon1 = ((f.x1 - geo.ox) / geo.S) / K;
    for (let lon = lon0; lon <= lon1; lon += step) { const x = tx + lon * K * s; ctx.beginPath(); ctx.moveTo(x, Y0); ctx.lineTo(x, Y1); ctx.stroke(); }
    const lat1 = -((f.y0 - geo.oy) / geo.S), lat0 = -((f.y1 - geo.oy) / geo.S);
    for (let lat = Math.floor(lat0 / step) * step; lat <= lat1; lat += step) { const y = ty - lat * s; ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X1, y); ctx.stroke(); }
  }
  // points of reference: seas, rivers, regions, mountains and the main cities
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const placed = geo.pts.map(([gx, gy]) => { const x = sx(gx), y = sy(gy); return [x - 8, y - 8, x + 84, y + 8]; }); // room for the tree's city dots and labels
  const hit = b => placed.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  ctx.lineJoin = 'round';
  // the caption's corner stays clear
  placed.push([Math.max(X0, 0), Y1 - 26, Math.max(X0, 0) + 300, Y1]);
  for (const r of geo.refs || []) {
    if (r.minS && s < r.minS) continue;          // small seas only once you're close enough
    let text = r.text, font, color, dot = false;
    if (r.kind === 'water') { font = `italic ${r.sea && !r.minS ? 16 : r.rank > 230 ? 13 : 12}px ${SERIF}`; color = '#2f78b0'; }
    else if (r.kind === 'region') { text = text.toUpperCase(); font = `600 10.5px ${FONT}`; color = '#8a7d68'; }
    else if (r.kind === 'mountain') { font = `500 10.5px ${FONT}`; color = '#6b5a3c'; dot = 'tri'; }
    else { font = `${r.rank >= 1000 ? 700 : 600} ${r.rank >= 1000 ? 12.5 : 11}px ${FONT}`; color = '#2a2a2a'; dot = true; }
    ctx.font = font;
    if ('letterSpacing' in ctx) ctx.letterSpacing = r.kind === 'region' ? '2px' : r.sea && !r.minS ? '1.5px' : '0px';
    const tw = ctx.measureText(text).width;
    const centred = r.kind === 'water' || r.kind === 'region';
    // try each spot offered (seas have a few), then the left side for a town
    let spot = null;
    for (const [gx, gy] of r.alts || [[r.x, r.y]]) {
      const x = sx(gx), y = sy(gy);
      if (x < X0 || x > X1 || y < Y0 || y > Y1) continue;
      const cands = centred ? [[x - tw / 2, y + 4]] : [[x + 7, y + 4], [x - 7 - tw, y + 4]];
      for (const [lx, ly] of cands) { const box = [lx - 3, ly - 13, lx + tw + 3, ly + 4]; if (!hit(box)) { spot = { x, y, lx, ly, box }; break; } }
      if (spot) break;
      if (r.rank >= 1000) { spot = { x, y, lx: x + 7, ly: y + 4, box: [x + 4, y - 9, x + 10 + tw, y + 8] }; break; } // Jerusalem always
    }
    if (!spot) continue;
    placed.push(spot.box);
    const { x, y, lx, ly } = spot;
    if (dot === true) { ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r.rank >= 1000 ? 4 : 3, 0, 7); ctx.stroke(); ctx.fill(); }
    if (dot === 'tri') { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 4.5, y + 3); ctx.lineTo(x - 4.5, y + 3); ctx.closePath(); ctx.fill(); }
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3;
    ctx.strokeText(text, lx, ly); ctx.fillStyle = color; ctx.fillText(text, lx, ly);
  }
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.restore();
  // edge and caption
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = C.edge; ctx.lineWidth = 1; ctx.stroke(card);
  ctx.font = `500 11px ${FONT}`; ctx.fillStyle = C.ink;
  const cap = paths ? 'Map traced from See the Good Land' : 'Load See the Good Land in Settings to draw the map';
  ctx.fillText(cap, Math.max(X0, 0) + 14, Y1 - 12);
  ctx.globalAlpha = 1;
  return t >= 1;
}
