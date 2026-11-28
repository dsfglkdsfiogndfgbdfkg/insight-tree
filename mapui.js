// Insight Tree — the rebuilt Good Land atlas viewer
// One seamless, real-world map: pan and zoom anywhere, tap any place, show a book map underneath,
// and measure trips that follow the roads traced from the maps.
import { mapForPage, haversine, nk, unproject } from './goodland.js';
import { makeRouter } from './atlas.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KM_PER_DAY = 30;           // a typical day's walk
const K = Math.cos(31.5 * Math.PI / 180); // keeps shapes true around the Holy Land
const FONT = '"Poppins","Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif';
const SERIF = 'Georgia,"Times New Roman",serif';
const C = { bg: '#e6e2d8', land: '#f2ead6', water: '#bddcf0', coast: '#8fbcdc', river: '#6aaad6', road: '#b0804f', ink: '#2a2a2a', region: '#8a7d68', waterInk: '#2f78b0', route: '#a02b3a' };
const fmt = km => `${km < 10 ? km.toFixed(1) : Math.round(km)} km (${Math.round(km * 0.621)} mi)`;
const days = km => { const d = km / KM_PER_DAY; return d < 0.75 ? 'under a day on foot' : `about ${Math.max(1, Math.round(d))} day${Math.round(d) > 1 ? 's' : ''} on foot`; };

export function createMapView(els, opts) {
  // els: stage, canvas, select, search, results, status, panelBody, measureBtn, origBtn, zoomIn, zoomOut, zoomFit
  let data = null, getImage = null, router = null;
  let paths = null;                         // cached Path2D in world units
  let filter = -1;                          // -1 all places, else index of a map
  let showOrig = false, picture = null;     // book map drawn underneath / a picture with no grid
  const bitmaps = new Map();
  let view = { s: 60, x: 0, y: 0 }, raf = 0, sel = null, hover = null;
  let measuring = false, route = [];        // stops: { pi, ll, name }
  let legs = [];                             // computed legs between stops
  const ctx = els.canvas.getContext('2d');
  let kinds = new Map();

  const W = () => els.stage.clientWidth, H = () => els.stage.clientHeight;
  const wx = ll => ll[1] * K, wy = ll => -ll[0];
  const toScreen = ll => [wx(ll) * view.s + view.x, wy(ll) * view.s + view.y];
  const placeLL = pi => data.atlas.places[pi]?.ll;

  // ------------------------------------------------ data
  function setData(d, imageGetter) {
    data = d; getImage = imageGetter;
    router = d.atlas ? makeRouter(d.atlas.graph) : null;
    kinds = new Map();
    paths = d.atlas ? buildPaths(d.atlas) : null;
    const grid = data.maps.map((m, i) => [m, i]).filter(([m]) => !m.nogrid);
    const pics = data.maps.map((m, i) => [m, i]).filter(([m]) => m.nogrid);
    const label = m => esc(m.title) + (m.alt && data.maps.filter(x => x.title === m.title).length > 1 ? ' · ' + esc(m.alt) : '') + ` (p. ${m.pages.join('–')})`;
    els.select.innerHTML = `<option value="-1">All places · the whole atlas</option><optgroup label="Places from one map">${grid.map(([m, i]) => `<option value="${i}">${label(m)}</option>`).join('')}</optgroup><optgroup label="Pictures">${pics.map(([m, i]) => `<option value="${i}">${label(m)}</option>`).join('')}</optgroup>`;
    els.select.value = '-1';
  }
  function buildPaths(at) {
    const ring = (p, r) => { r.forEach((q, i) => i ? p.lineTo(q[0] * K, -q[1]) : p.moveTo(q[0] * K, -q[1])); p.closePath(); };
    const line = (p, l) => l.forEach((q, i) => i ? p.lineTo(q[0] * K, -q[1]) : p.moveTo(q[0] * K, -q[1]));
    const layers = at.layers.map(L => {
      const foot = new Path2D(); ring(foot, L.foot);
      const land = L.land ? new Path2D() : null; if (land) L.land.forEach(r => ring(land, r));
      const water = new Path2D(); L.water.forEach(r => ring(water, r));
      const rivers = new Path2D(); L.rivers.forEach(l => line(rivers, l));
      return { foot, land, water, rivers };
    });
    const roads = new Path2D(); at.roadLayers.forEach(L => L.roads.forEach(l => line(roads, l)));
    const major = new Path2D(); (at.major || []).forEach(r => line(major, r.pts));
    return { layers, roads, major };
  }
  const kindOf = pi => {
    if (!kinds.has(pi)) kinds.set(pi, opts.placeKind?.(data.places[pi]) || 'city');
    return kinds.get(pi);
  };
  const importance = pi => data.places[pi].refs.length;
  const visiblePlace = pi => {
    if (!placeLL(pi)) return false;
    if (filter < 0) return true;
    const m = data.maps[filter];
    return data.places[pi].refs.some(r => m.pages.includes(r.page) && (!!r.cell || m.nogrid));
  };

  // ------------------------------------------------ drawing
  function frame() { raf = 0; draw(); }
  const redraw = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function draw() {
    const dpr = window.devicePixelRatio || 1, w = W(), h = H();
    if (els.canvas.width !== Math.round(w * dpr) || els.canvas.height !== Math.round(h * dpr)) { els.canvas.width = Math.round(w * dpr); els.canvas.height = Math.round(h * dpr); els.canvas.style.width = w + 'px'; els.canvas.style.height = h + 'px'; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
    if (!data) return;
    if (picture) return drawPicture(dpr);
    if (!paths) { ctx.fillStyle = C.ink; ctx.font = `14px ${FONT}`; ctx.fillText('Reload the Good Land EPUB in Settings to build the atlas.', 20, 40); return; }
    const s = view.s;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * view.x, dpr * view.y);
    paths.layers.forEach((L, i) => {
      ctx.fillStyle = C.land;
      if (i === 0 || !L.land) ctx.fill(L.foot); else ctx.fill(L.land, 'evenodd');
      ctx.fillStyle = C.water; ctx.fill(L.water, 'evenodd');
    });
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = C.river; ctx.lineWidth = Math.max(1, Math.min(2.4, s / 60)) / s;
    paths.layers.forEach(L => ctx.stroke(L.rivers)); ctx.stroke(paths.major);
    // a book map underneath the labels, lined up with the real world
    if (showOrig && filter >= 0) drawOriginal(dpr);
    ctx.strokeStyle = C.road; ctx.globalAlpha = showOrig && filter >= 0 ? 0 : 0.9; ctx.lineWidth = Math.max(0.8, Math.min(2.2, s / 70)) / s;
    ctx.stroke(paths.roads); ctx.globalAlpha = 1;
    // the route
    if (legs.length) {
      ctx.strokeStyle = C.route; ctx.lineWidth = 4 / s;
      for (const L of legs) {
        ctx.setLineDash(L.byRoad ? [] : [10 / s, 7 / s]);
        ctx.beginPath(); L.path.forEach((p, i) => i ? ctx.lineTo(wx(p), wy(p)) : ctx.moveTo(wx(p), wy(p))); ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPlaces();
    drawScale();
  }
  function drawOriginal(dpr) {
    const m = data.maps[filter]; const bmp = bitmaps.get(m.id);
    if (!bmp) { loadBitmap(m.id); return; }
    if (!m.cal) return;
    const [a, b, c] = m.cal.ax, [d, e, f] = m.cal.ay, det = a * e - b * d;
    // image pixel -> lon/lat (inverse of the calibration), then lon/lat -> world
    const i00 = e / det, i01 = -b / det, i10 = -d / det, i11 = a / det;
    const lon0 = -(i00 * c + i01 * f), lat0 = -(i10 * c + i11 * f);
    const s = view.s;
    ctx.save();
    ctx.setTransform(dpr * s * K * i00, dpr * s * -i10, dpr * s * K * i01, dpr * s * -i11, dpr * (view.x + s * K * lon0), dpr * (view.y - s * lat0));
    ctx.globalAlpha = 0.96; ctx.drawImage(bmp, 0, 0);
    ctx.restore();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * view.x, dpr * view.y);
  }
  function drawPicture(dpr) {
    const bmp = bitmaps.get(picture.id);
    if (!bmp) { loadBitmap(picture.id); return; }
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.x, dpr * view.y);
    ctx.drawImage(bmp, 0, 0);
  }
  async function loadBitmap(id) {
    if (bitmaps.has(id)) return;
    bitmaps.set(id, null);
    const blob = await getImage(id);
    if (blob) { bitmaps.set(id, await createImageBitmap(blob)); redraw(); }
  }
  let placed = [], hits = [];
  function drawPlaces() {
    const w = W(), h = H(), s = view.s;
    placed = []; hits = [];
    const stops = new Set(route.map(r => r.pi));
    const list = [];
    data.places.forEach((pl, pi) => {
      if (!visiblePlace(pi) && pi !== sel && !stops.has(pi)) return;
      const [x, y] = toScreen(placeLL(pi));
      if (x < -60 || y < -30 || x > w + 60 || y > h + 30) return;
      const pri = pi === sel ? 0 : stops.has(pi) ? 1 : 2;
      list.push({ pi, x, y, pri, imp: importance(pi) });
    });
    list.sort((a, b) => a.pri - b.pri || b.imp - a.imp);
    const orig = showOrig && filter >= 0;
    const overlaps = b => placed.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    for (const p of list) {
      const kind = kindOf(p.pi), pl = data.places[p.pi], rough = data.atlas.places[p.pi].rough;
      const important = p.pri < 2;
      // dots appear as you zoom in; the busiest places first
      const minS = kind === 'region' ? 0 : p.imp >= 6 ? 0 : p.imp >= 4 ? 45 : p.imp >= 2 ? 120 : 220;
      if (!important && s < minS) continue;
      hits.push(p);
      if (orig && !important && data.atlas.places[p.pi].rough) { hits.pop(); continue; } // only the grid square is known: don't guess on top of the printed map
      if (orig && !important) { // the book map has its own labels: just a light tap target
        ctx.strokeStyle = 'rgba(160,43,58,.55)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 7); ctx.stroke(); continue;
      }
      let text = pl.base, font, color = C.ink;
      if (kind === 'region') { text = text.toUpperCase(); font = `600 ${s > 300 ? 13 : 11}px ${FONT}`; color = C.region; }
      else if (kind === 'water') { font = `italic ${p.imp >= 4 ? 14 : 12}px ${SERIF}`; color = C.waterInk; }
      else font = `${p.imp >= 6 ? 600 : 500} ${p.imp >= 6 ? 13 : 12}px ${FONT}`;
      ctx.font = font;
      if ('letterSpacing' in ctx) ctx.letterSpacing = kind === 'region' ? '2px' : '0px';
      const tw = ctx.measureText(text).width;
      const lx = kind === 'region' || kind === 'water' ? p.x - tw / 2 : p.x + 6, ly = kind === 'region' || kind === 'water' ? p.y + 4 : p.y + 4;
      const box = [lx - 2, ly - 12, lx + tw + 2, ly + 4];
      const fits = !overlaps(box);
      if (!fits && !important && kind === 'region') continue;
      // the marker
      if (kind !== 'region' && kind !== 'water') {
        ctx.fillStyle = p.pi === sel ? C.route : C.ink; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
        if (kind === 'mountain') { ctx.beginPath(); ctx.moveTo(p.x, p.y - 5); ctx.lineTo(p.x + 4.5, p.y + 3); ctx.lineTo(p.x - 4.5, p.y + 3); ctx.closePath(); ctx.fill(); }
        else if (rough) { ctx.setLineDash([2, 2]); ctx.strokeStyle = p.pi === sel ? C.route : '#555'; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
        else { ctx.beginPath(); ctx.arc(p.x, p.y, p.imp >= 6 ? 3.6 : 3, 0, 7); ctx.stroke(); ctx.fill(); }
      }
      if (p.pi === sel) { ctx.strokeStyle = C.route; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, 7); ctx.stroke(); }
      if (stops.has(p.pi)) {
        const n = route.findIndex(r => r.pi === p.pi) + 1;
        ctx.fillStyle = C.route; ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, 7); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `700 11px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(String(n), p.x, p.y + 4); ctx.textAlign = 'left';
        ctx.font = font;
      }
      if (fits || important) {
        ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3.5;
        ctx.strokeText(text, lx, ly); ctx.fillStyle = p.pi === sel ? C.route : color; ctx.fillText(text, lx, ly);
        placed.push(box);
      }
      placed.push([p.x - 4, p.y - 4, p.x + 4, p.y + 4]);
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  function drawScale() {
    // a scale bar, from the real-world calibration
    const w = W(), h = H(), s = view.s;
    const latC = -((h / 2 - view.y) / s);
    const pxPerKm = s / 111.2;     // one degree of latitude ≈ 111.2 km
    const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
    const km = nice.find(n => n * pxPerKm > 70) || 1000;
    const L = km * pxPerKm, x = 16, y = h - 18 - (els.statusH?.() || 0);
    if (y < 40) return;
    ctx.strokeStyle = '#333'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + L, y); ctx.lineTo(x + L, y - 5); ctx.stroke();
    ctx.fillStyle = '#333'; ctx.font = `600 11px ${FONT}`; ctx.fillText(`${km} km · ${Math.round(km * 0.621)} mi`, x, y - 8);
    void latC;
  }

  // ------------------------------------------------ view
  const clampS = s => Math.max(2, Math.min(6000, s));
  function fitBox(lon0, lat0, lon1, lat1, instant = true) {
    const w = W(), h = H() - (els.statusH?.() || 0) - 70;
    const s = clampS(Math.min(w / ((lon1 - lon0) * K), h / (lat1 - lat0)) * 0.92);
    const cx = (lon0 + lon1) / 2 * K, cy = -(lat0 + lat1) / 2;
    animateTo({ s, x: w / 2 - cx * s, y: 70 + h / 2 - cy * s }, instant);
  }
  function fit(instant = true) {
    if (picture) { const w = W(), h = H(); const s = Math.min(w / picture.w, h / picture.h) * 0.96; view = { s, x: (w - picture.w * s) / 2, y: (h - picture.h * s) / 2 }; redraw(); return; }
    if (!data?.atlas) return;
    if (filter >= 0) { const f = data.atlas.layers.length && footprintOf(data.maps[filter]); if (f) return fitBox(...f, instant); }
    fitBox(12, 22, 56, 45, instant);
  }
  function footprintOf(m) {
    if (!m.cal) return null;
    const pts = [[0, 0], [m.w, 0], [m.w, m.h], [0, m.h]].map(([x, y]) => unproject(m, x, y));
    return [Math.min(...pts.map(p => p[1])), Math.min(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0]))];
  }
  function animateTo(to, instant) {
    cancelAnimationFrame(anim);
    if (instant) { view = to; redraw(); return; }
    const from = { ...view }, t0 = performance.now();
    // zoom in log space so big jumps feel even
    const ls0 = Math.log(from.s), ls1 = Math.log(to.s);
    const cx0 = (W() / 2 - from.x) / from.s, cy0 = (H() / 2 - from.y) / from.s, cx1 = (W() / 2 - to.x) / to.s, cy1 = (H() / 2 - to.y) / to.s;
    const step = t => {
      const f = Math.min(1, (t - t0) / 700), e = f < 0.5 ? 4 * f * f * f : 1 - Math.pow(-2 * f + 2, 3) / 2;
      const s = Math.exp(ls0 + (ls1 - ls0) * e), cx = cx0 + (cx1 - cx0) * e, cy = cy0 + (cy1 - cy0) * e;
      view = { s, x: W() / 2 - cx * s, y: H() / 2 - cy * s }; draw();
      if (f < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  let anim = 0;
  function centerOn(ll, minS = 320) {
    const s = Math.max(view.s, minS), h = H() - (els.statusH?.() || 0);
    animateTo({ s, x: W() / 2 - wx(ll) * s, y: h / 2 - wy(ll) * s }, false);
  }
  function zoomAt(f, cx = W() / 2, cy = H() / 2) {
    const s = clampS(view.s * f);
    view = { s, x: cx - (cx - view.x) * (s / view.s), y: cy - (cy - view.y) * (s / view.s) };
    redraw();
  }

  // ------------------------------------------------ selecting a map or a picture
  async function openMap(i, focus = null) {
    i = +i;
    els.select.value = String(i);
    const m = i >= 0 ? data.maps[i] : null;
    picture = m && m.nogrid ? m : null;
    filter = m && !m.nogrid ? i : -1;
    els.origBtn.hidden = !(filter >= 0);
    if (filter < 0) { showOrig = false; els.origBtn.classList.remove('on'); }
    if (picture) loadBitmap(picture.id);
    if (filter >= 0 && showOrig) loadBitmap(m.id);
    if (!focus) { fit(false); showAbout(); }
    if (focus) selectPlace(data.places.indexOf(focus.place), true);
    redraw();
  }
  function showAbout() {
    sel = null;
    const m = filter >= 0 ? data.maps[filter] : picture;
    if (!m) {
      const n = data.atlas ? data.atlas.places.filter(Boolean).length : 0;
      els.panelBody.innerHTML = `<p class="ip-name">The Good Land atlas</p><p class="ip-sub">Rebuilt on this device from your copy of See the Good Land</p>
        <p class="hint">Every place from the book's maps, on one real-world map: ${n} places, the coastlines, seas and rivers, and the roads traced from the maps.</p>
        <div class="ip-sec">How to use it</div>
        <div class="ip-para"><p>Drag to move and pinch or scroll to zoom; more towns appear as you zoom in. Tap a place for its details and its Insight entry.</p></div>
        <div class="ip-para"><p>Choose one of the book's maps in the list to see only its places. <b>Book map</b> then shows the original map underneath, lined up with the real world.</p></div>
        <div class="ip-para"><p><b>Measure</b>, then tap towns in order. Each leg follows the roads drawn on the maps, with the distance and a rough number of days on foot. A dashed leg means the maps show no road there, so it's measured in a straight line.</p></div>`;
      status(`<div class="st-head"><b>Good Land atlas</b><span class="st-desc">${n} places · tap a place, or search</span></div>${routeHtml()}`);
      return;
    }
    const ch = data.chapters.find(c => c.title === m.title);
    els.panelBody.innerHTML = `<p class="ip-name">${esc(m.title)}</p><p class="ip-sub">See the Good Land · page ${m.pages.join('–')}${m.alt ? ' · ' + esc(m.alt) : ''}</p>
      ${m.nogrid ? '<p class="hint">This is a picture rather than a map with a grid, so it is shown as printed.</p>' : '<p class="hint">Only the places on this map are shown. Turn on <b>Book map</b> to see the original underneath.</p>'}
      ${(ch?.text || []).filter(t => !/^[▪•■]|^[A-N]\d{1,2}\s/.test(t)).length ? '<div class="ip-sec">About this map</div>' : ''}${(ch?.text || []).filter(t => !/^[▪•■]|^[A-N]\d{1,2}\s/.test(t)).map(t => `<div class="ip-para"><p>${esc(t)}</p></div>`).join('')}`;
    status(`<div class="st-head"><b>${esc(m.title)}</b><span class="st-desc">${m.nogrid ? 'Picture' : 'Places on this map · tap one, or search'}</span></div>${routeHtml()}`);
  }
  function selectPlace(pi, center) {
    if (pi < 0) return;
    if (picture) { picture = null; els.select.value = String(filter); }
    sel = pi;
    const place = data.places[pi], ll = placeLL(pi);
    if (ll && center) centerOn(ll);
    redraw();
    const refs = place.refs.map(r => {
      const mm = mapForPage(data, r.page, !!r.cell); const i = mm ? data.maps.indexOf(mm) : -1;
      return `<button class="btn small" ${i < 0 ? 'disabled' : `data-goto="${i}"`}>p. ${r.page}${r.cell ? ' ' + r.cell : ''}${mm ? ' · ' + esc(mm.alt || mm.title) : ''}</button>`;
    }).join('');
    const ins = opts.insightMatches?.(place) || [];
    const rough = data.atlas.places[pi]?.rough;
    els.panelBody.innerHTML = `<p class="ip-name">${esc(place.base)}</p>
      <p class="ip-sub">${place.alts.length ? 'Also called ' + esc(place.alts.join(', ')) + ' · ' : ''}${place.note ? esc(place.note) : ''}</p>
      ${rough ? '<p class="hint">The maps give only the grid square for this place, so its position (and distances to it) are approximate.</p>' : ''}
      ${!ll ? '<p class="hint">This place is only named on a picture without a grid, so it isn’t on the atlas.</p>' : ''}
      <div class="ip-sec">In Insight</div>
      ${ins.length ? ins.map(x => `<div class="mcard"><div class="mh"><span class="mt">${esc(x.label)}</span><button class="link" data-insight="${esc(x.key)}">Open in tree</button></div><p>${esc(x.desc)}</p></div>`).join('') : '<p class="hint">No Insight entry with this name is loaded.</p>'}
      <div class="ip-sec">On the book's maps</div><div class="row wrap">${refs}</div>`;
    status(`<div class="st-head"><b>${esc(place.base)}</b><span class="st-desc">${place.note ? esc(place.note) + ' · ' : ''}${ll ? `${Math.abs(ll[0]).toFixed(2)}°${ll[0] >= 0 ? 'N' : 'S'} ${ll[1].toFixed(2)}°E` : ''}</span></div>
      <div class="acts">${ins.length ? `<button class="btn small primary" data-insight="${esc(ins[0].key)}">Open in Insight</button>` : ''}${ll ? `<button class="btn small" data-act="route">${route.length ? (route.some(r => r.pi === pi) ? 'Already a stop' : 'Add to trip') : 'Start a trip here'}</button>` : ''}${opts.readBtn?.() || ''}</div>${routeHtml()}`);
  }
  function status(html) { els.status.innerHTML = html; }

  // ------------------------------------------------ trips
  function computeLegs() {
    legs = [];
    for (let i = 1; i < route.length; i++) {
      const A = route[i - 1].ll, B = route[i].ll;
      const r = router ? router.route(A, B) : { km: haversine(A, B), straight: haversine(A, B), path: [A, B], byRoad: false };
      legs.push(r);
    }
  }
  function routeHtml() {
    if (!route.length) return measuring ? '<div class="st-note">Trip: tap towns on the map in order.</div>' : '';
    const total = legs.reduce((s, l) => s + l.km, 0), straight = legs.reduce((s, l) => s + l.straight, 0);
    const anyStraight = legs.some(l => !l.byRoad);
    return `<div class="route"><div class="route-stops">${route.map((w, i) => `${i ? `<span class="leg${legs[i - 1].byRoad ? '' : ' straight'}">${fmt(legs[i - 1].km)}${legs[i - 1].byRoad ? '' : ' straight'}</span>` : ''}<span class="stop"><b>${i + 1}</b> ${esc(w.name)}</span>`).join('')}</div>
      ${route.length > 1 ? `<div class="route-total">Total ≈ ${fmt(total)}${anyStraight ? '' : ' by road'} · ${days(total)}</div><div class="st-note">${anyStraight ? 'Dashed legs have no road on the maps, so they are straight-line distances. ' : ''}Straight line, start to finish: ${fmt(haversine(route[0].ll, route[route.length - 1].ll))}; leg by leg: ${fmt(straight)}.</div>` : '<div class="st-note">Tap another town to measure the trip.</div>'}
      <div class="acts"><button class="btn small ghost" data-act="undo">Remove last stop</button><button class="btn small ghost" data-act="clear">Clear trip</button>${route.length > 1 ? '<button class="btn small ghost" data-act="fitroute">Show whole trip</button>' : ''}</div></div>`;
  }
  function addStop(pi) {
    const ll = placeLL(pi); if (!ll) return;
    if (route.length && route[route.length - 1].pi === pi) return;
    route.push({ pi, ll, name: data.places[pi].base });
    computeLegs(); redraw();
  }
  function refreshStatus() { sel != null ? selectPlace(sel, false) : showAbout(); }

  // ------------------------------------------------ search
  els.search.addEventListener('input', () => {
    const q = nk(els.search.value);
    if (!q || !data) { els.results.hidden = true; return; }
    const ok = p => p.refs.length && (filter < 0 || visiblePlace(data.places.indexOf(p)));
    const hits1 = data.places.filter(p => ok(p) && (nk(p.base).startsWith(q) || p.alts.some(a => nk(a).startsWith(q)))).slice(0, 14);
    const more = hits1.length < 14 ? data.places.filter(p => ok(p) && !hits1.includes(p) && nk(p.name).includes(q)).slice(0, 14 - hits1.length) : [];
    const list = [...hits1, ...more];
    els.results.hidden = !list.length;
    els.results.innerHTML = list.map(p => `<button class="list-row" data-pi="${data.places.indexOf(p)}"><span class="grow"><span class="t">${esc(p.base)}${p.note ? ` <span class="muted-note">${esc(p.note)}</span>` : ''}</span><span class="s">${p.alts.length ? 'Also ' + esc(p.alts.join(', ')) + ' · ' : ''}${p.refs.length} map${p.refs.length > 1 ? 's' : ''}</span></span></button>`).join('');
  });
  els.results.addEventListener('click', ev => {
    const b = ev.target.closest('[data-pi]'); if (!b) return;
    const pi = +b.dataset.pi;
    els.results.hidden = true; els.search.value = data.places[pi].base;
    if (measuring) addStop(pi);
    selectPlace(pi, true);
  });
  function showPlace(p, ref) {
    els.started = true;
    const pi = data.places.indexOf(p);
    if (ref && ref.page) { const m = mapForPage(data, ref.page, !!ref.cell); if (m && !m.nogrid && filter >= 0) filter = data.maps.indexOf(m); }
    if (picture) picture = null;
    els.select.value = String(filter);
    selectPlace(pi, true);
  }

  // ------------------------------------------------ input
  const ptrs = new Map(); let g = null;
  els.canvas.addEventListener('pointerdown', ev => {
    els.canvas.setPointerCapture(ev.pointerId);
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    cancelAnimationFrame(anim);
    if (ptrs.size === 1) g = { x: ev.clientX, y: ev.clientY, vx: view.x, vy: view.y, moved: false };
    else { const [a, b] = [...ptrs.values()]; g = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y), v: { ...view }, mid: [(a.x + b.x) / 2, (a.y + b.y) / 2] }; }
  });
  els.canvas.addEventListener('pointermove', ev => {
    const rect = els.canvas.getBoundingClientRect();
    if (!ptrs.has(ev.pointerId) || !g) {
      const h = nearest(ev.clientX - rect.left, ev.clientY - rect.top);
      els.canvas.style.cursor = h != null ? 'pointer' : 'grab';
      return;
    }
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (g.pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const s = clampS(g.v.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d);
      const cx = g.mid[0] - rect.left, cy = g.mid[1] - rect.top;
      view = { s, x: cx - (cx - g.v.x) * (s / g.v.s), y: cy - (cy - g.v.y) * (s / g.v.s) };
      redraw(); return;
    }
    const dx = ev.clientX - g.x, dy = ev.clientY - g.y;
    if (Math.hypot(dx, dy) > 6) g.moved = true;
    if (g.moved && !g.pinch) { view.x = g.vx + dx; view.y = g.vy + dy; redraw(); }
  });
  function nearest(sx, sy) {
    let best = null, bd = 18;
    for (const p of hits) { const d = Math.hypot(p.x - sx, p.y - sy); if (d < bd) { bd = d; best = p.pi; } }
    return best;
  }
  const up = ev => {
    ptrs.delete(ev.pointerId);
    if (g && !g.pinch && !g.moved && ev.type === 'pointerup' && !picture) {
      const rect = els.canvas.getBoundingClientRect();
      const pi = nearest(ev.clientX - rect.left, ev.clientY - rect.top);
      if (pi != null) { if (measuring) addStop(pi); selectPlace(pi, false); }
    }
    if (!ptrs.size) g = null; else if (g?.pinch) g = null;
  };
  els.canvas.addEventListener('pointerup', up);
  els.canvas.addEventListener('pointercancel', up);
  els.canvas.addEventListener('wheel', ev => { ev.preventDefault(); const r = els.canvas.getBoundingClientRect(); zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top); }, { passive: false });
  els.zoomIn.onclick = () => zoomAt(1.4);
  els.zoomOut.onclick = () => zoomAt(1 / 1.4);
  els.zoomFit.onclick = () => fit(false);
  els.select.onchange = () => openMap(+els.select.value);
  els.origBtn.onclick = () => {
    showOrig = !showOrig; els.origBtn.classList.toggle('on', showOrig);
    if (showOrig && filter >= 0) loadBitmap(data.maps[filter].id);
    redraw();
  };
  els.measureBtn.onclick = () => {
    measuring = !measuring;
    els.measureBtn.classList.toggle('on', measuring);
    if (measuring && sel != null && !route.length) addStop(sel);
    refreshStatus();
  };
  els.status.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.act === 'route') { measuring = true; els.measureBtn.classList.add('on'); addStop(sel); refreshStatus(); }
    else if (b.dataset.act === 'undo') { route.pop(); computeLegs(); redraw(); refreshStatus(); }
    else if (b.dataset.act === 'clear') { route = []; legs = []; measuring = false; els.measureBtn.classList.remove('on'); redraw(); refreshStatus(); }
    else if (b.dataset.act === 'fitroute') { const pts = legs.flatMap(l => l.path); fitBox(Math.min(...pts.map(p => p[1])) - 0.05, Math.min(...pts.map(p => p[0])) - 0.05, Math.max(...pts.map(p => p[1])) + 0.05, Math.max(...pts.map(p => p[0])) + 0.05, false); }
    else if (b.dataset.insight) opts.openInsight?.(b.dataset.insight);
    else if (b.dataset.act === 'read') opts.openPanel?.();
  });
  els.panelBody.addEventListener('click', ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.insight) opts.openInsight?.(b.dataset.insight);
    if (b.dataset.goto) {
      const i = +b.dataset.goto, m = data.maps[i];
      if (m.nogrid) { openMap(i); return; }
      filter = i; els.select.value = String(i); els.origBtn.hidden = false;
      showOrig = true; els.origBtn.classList.add('on'); loadBitmap(m.id);
      const pi = sel; selectPlace(pi, true);
    }
  });
  window.addEventListener('resize', () => redraw());
  new ResizeObserver(() => redraw()).observe(els.stage);

  return {
    setData, openMap, showPlace,
    get map() { return data ? true : null; },
    fit: () => { if (data) fit(true); },
    start() { if (data && !els.started) { els.started = true; openMap(-1); } else redraw(); },
  };
}
