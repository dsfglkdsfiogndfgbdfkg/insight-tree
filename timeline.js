// Insight Tree — timeline: places the subject in time, then adds the people, places and things around it.
// Laid out like a printed chart: era brackets on top, labelled bars, key events on stems,
// and the year scale moving along the bottom with the world powers beneath it.
import { ERAS, POWERS, EVENTS } from './chronology.js';

const FONT = '"Poppins","Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif';
const COL = {
  person: ['#1f5d82', '#1f5d82'], family: ['#d6407f', '#c2306c'], place: ['#4a8b3c', '#3f7a33'], peoples: ['#6d4c9f', '#5d3f8c'],
  things: ['#ef8a1e', '#c96d0c'], time: ['#1f9a8a', '#16806f'], teachings: ['#6b7781', '#535e67'],
};
const TRUNK = '#1c1c1c', ACCENT = '#a02b3a', INK = '#2a2a2a', SOFT = '#6b7781';
const ORDER = ['family', 'person', 'place', 'peoples', 'things', 'time', 'teachings'];
// astronomical years make the arithmetic simple: 1 B.C.E. = 0, 2 B.C.E. = -1
export const astro = y => (y < 0 ? y + 1 : y);
const human = a => (a <= 0 ? a - 1 : a);
export const fmtYear = (y, bothEras) => (y < 0 ? `${-y}${bothEras ? ' B.C.E.' : ''}` : `${y}${bothEras ? ' C.E.' : ''}`);
export const fmtSpan = (f, t) => {
  if (f === t) return fmtYear(f, true);
  if (f < 0 && t < 0) return `${-f}–${-t} B.C.E.`;
  if (f > 0 && t > 0) return `${f}–${t} C.E.`;
  return `${-f} B.C.E.–${t} C.E.`;
};

export function createTimeline(els, opts) {
  // els: stage, canvas, chips, info; opts: onSelect(item), colorOf
  const ctx = els.canvas.getContext('2d');
  const compact = !!opts.compact;   // docked under the tree: everything in the tree is shown, smaller bands
  let subject = null, items = [], on = new Set(), showEvents = !compact;
  let ppy = 1, cx = -1000, scrollY = 0;          // pixels per year, centre year (astronomical), vertical scroll
  let raf = 0, anim = null, vel = 0, sel = null, born = new Map();
  let rows = [], hits = [], packedFor = null;

  const W = () => els.stage.clientWidth, H = () => els.stage.clientHeight;
  const AXIS_H = compact ? 38 : 46, POWER_H = compact ? 22 : 30, TOP = compact ? 34 : 50, EV_LEVEL = 68, EVENT_H = () => (showEvents ? (H() > 560 ? 2 : 1) * EV_LEVEL + 12 : 0);
  const axisY = () => H() - AXIS_H - POWER_H;
  const X = a => (a - cx) * ppy + W() / 2;
  const yearAt = x => (x - W() / 2) / ppy + cx;

  // ------------------------------------------------ data
  function set(subj, list) {
    subject = subj; items = list; sel = null; on = compact ? new Set(ORDER) : new Set(); born = new Map(); scrollY = 0;
    born.set(subject.key, performance.now());
    renderChips();
    // start a little way off and glide to the subject, so the years roll past
    const span = Math.max(60, astro(subject.to) - astro(subject.from));
    const target = { ppy: clampP(W() * 0.32 / span), cx: (astro(subject.from) + astro(subject.to)) / 2 };
    ppy = target.ppy * 0.55; cx = target.cx - (W() / ppy) * 0.9;
    glide(target, 3200);
    packedFor = null;
    info(subject);
  }
  function renderChips() {
    if (!els.chips) return;
    const count = id => items.filter(i => i.cat === id).length;
    els.chips.innerHTML = `<span class="tl-chip-label">Show around ${esc(subject.label)}:</span>` +
      ORDER.filter(id => count(id)).map(id => `<button class="btn small tl-chip${on.has(id) ? ' on' : ''}" data-cat="${id}"><span class="cdot ${id}"></span>${esc(opts.catLabel(id))} ${count(id)}</button>`).join('') +
      `<button class="btn small tl-chip${showEvents ? ' on' : ''}" data-cat="events"><span class="cdot time"></span>Key events</button>` +
      (ORDER.some(id => count(id)) ? '' : '<span class="tl-chip-label">No dated connections found for this entry.</span>');
  }
  els.chips?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-cat]'); if (!b) return;
    const id = b.dataset.cat;
    if (id === 'events') showEvents = !showEvents;
    else if (on.has(id)) on.delete(id);
    else { on.add(id); const t = performance.now(); items.filter(i => i.cat === id).forEach((i, n) => born.set(i.key, t + n * 45)); }
    packedFor = null; renderChips();
    if (id !== 'events') fitAll(); else kick();
  });

  // ------------------------------------------------ layout: bars packed into rows, category by category
  function pack() {
    const key = [ppy.toFixed(3), [...on].join(','), subject?.key].join('|');
    if (packedFor === key) return;
    packedFor = key;
    rows = [];
    const place = (list, cat) => {
      const lanes = [];
      for (const it of [...list].sort((a, b) => astro(a.from) - astro(b.from))) {
        ctx.font = `600 12px ${FONT}`;
        const lw = ctx.measureText(it.label).width + 14;
        const x0 = astro(it.from), x1 = Math.max(astro(it.to), x0 + lw / ppy);
        let lane = lanes.findIndex(end => end < x0 - 6 / ppy);
        if (lane < 0) { lane = lanes.length; lanes.push(-Infinity); }
        lanes[lane] = x1;
        it._lane = lane;
      }
      for (let l = 0; l < lanes.length; l++) rows.push({ cat, items: list.filter(i => i._lane === l) });
    };
    rows.push({ cat: subject.cat, items: [subject], subject: true });
    for (const id of ORDER) if (on.has(id)) { const list = items.filter(i => i.cat === id); if (list.length) place(list, id); }
  }

  // ------------------------------------------------ drawing
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function frame(t) {
    raf = 0;
    let more = false;
    if (anim) {
      const f = Math.min(1, (t - anim.t0) / anim.dur), e = 0.5 - Math.cos(Math.PI * f) / 2; // gentle start and stop
      ppy = Math.exp(Math.log(anim.from.ppy) + (Math.log(anim.to.ppy) - Math.log(anim.from.ppy)) * e);
      cx = anim.from.cx + (anim.to.cx - anim.from.cx) * e;
      if (f >= 1) anim = null; else more = true;
    }
    draw(t);
    for (const [, b] of born) if (t - b < 900) more = true;
    if (more) kick();
  }
  function draw(t = performance.now()) {
    const dpr = window.devicePixelRatio || 1, w = W(), h = H();
    if (!w || !h) return;
    if (els.canvas.width !== Math.round(w * dpr) || els.canvas.height !== Math.round(h * dpr)) { els.canvas.width = Math.round(w * dpr); els.canvas.height = Math.round(h * dpr); els.canvas.style.width = w + 'px'; els.canvas.style.height = h + 'px'; packedFor = null; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!subject) return;
    pack();
    hits = [];
    // the date bar sits just under the last row, so there's no empty band when only a few rows are on
    // the year bar stays at the bottom; the rows sit just above the events instead of up under the eras
    const evH = EVENT_H(), rowH = 38, aY = axisY(), rowBottom = aY - evH - 6;
    const contentH = rows.length * rowH + 22;
    const rowTop = Math.max(TOP + 18, rowBottom - contentH);
    // eras: names over dashed brackets
    ctx.save();
    ctx.font = `600 14px ${FONT}`; ctx.textAlign = 'center';
    for (const e of ERAS) {
      const x0 = X(astro(e.from)), x1 = X(astro(e.to));
      if (x1 < -50 || x0 > w + 50) continue;
      ctx.strokeStyle = '#8a96a0'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x0, TOP + 14); ctx.lineTo(x0, TOP + 4); ctx.quadraticCurveTo(x0, TOP, x0 + 4, TOP); ctx.lineTo(x1 - 4, TOP); ctx.quadraticCurveTo(x1, TOP, x1, TOP + 4); ctx.lineTo(x1, TOP + 14); ctx.stroke();
      ctx.setLineDash([]);
      const lx = Math.min(Math.max((x0 + x1) / 2, Math.max(x0, 0) + 70), Math.min(x1, w) - 70);
      const tw = ctx.measureText(e.label).width, right = Math.min(x1, w - 76); // leave room for the zoom buttons
      if (right - Math.max(x0, 0) > tw + 24) { ctx.fillStyle = '#3d4f5c'; ctx.fillText(e.label, Math.min(Math.max(lx, Math.max(x0, 0) + tw / 2 + 8), right - tw / 2 - 8), TOP - 10); }
    }
    ctx.restore();
    // rows of bars
    ctx.save();
    ctx.beginPath(); ctx.rect(0, rowTop - 4, w, rowBottom - rowTop + 4); ctx.clip();
    const maxScroll = Math.max(0, rows.length * rowH + 20 - (rowBottom - rowTop));
    scrollY = Math.min(Math.max(0, scrollY), maxScroll);
    rows.forEach((row, ri) => {
      const y = rowTop + ri * rowH - scrollY + 18;
      if (y < rowTop - rowH || y > rowBottom + rowH) return;
      for (const it of row.items) drawBar(it, y, row.subject, t);
    });
    ctx.restore();
    if (maxScroll > 0) { // a slim scroll hint
      const trackH = rowBottom - rowTop, thumb = Math.max(30, trackH * trackH / (trackH + maxScroll));
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(w - 5, rowTop + (trackH - thumb) * (scrollY / maxScroll), 3, thumb);
    }
    if (showEvents) drawEvents(aY, evH);
    drawAxis(aY);
  }
  function drawBar(it, y, isSubject, t) {
    const [fill, ink] = COL[it.cat] || COL.teachings;
    const b = born.get(it.key) ?? 0, g = Math.min(1, Math.max(0, (t - b) / 800)), e = 1 - Math.pow(1 - g, 3);
    if (e <= 0) return;
    const a0 = astro(it.from), a1 = Math.max(astro(it.to), a0) + 1;
    let x0 = X(a0), x1 = X(a1);
    const minW = 10; if (x1 - x0 < minW) { const m = (x0 + x1) / 2; x0 = m - minW / 2; x1 = m + minW / 2; }
    x1 = x0 + (x1 - x0) * e;
    const th = isSubject ? 12 : 8, w = W();
    if (x1 < -200 || x0 > w + 200) return;
    ctx.globalAlpha = e;
    // faded ends mean the dates are approximate
    if (it.approx) {
      const gr = ctx.createLinearGradient(x0, 0, x1, 0), f = Math.min(0.3, 26 / Math.max(1, x1 - x0));
      gr.addColorStop(0, fill + '00'); gr.addColorStop(f, fill); gr.addColorStop(1 - f, fill); gr.addColorStop(1, fill + '00');
      ctx.fillStyle = gr;
    } else ctx.fillStyle = fill;
    if (it.estimated) { ctx.setLineDash([6, 4]); ctx.strokeStyle = fill; ctx.lineWidth = th; ctx.beginPath(); ctx.moveTo(x0 + th / 2, y + th / 2); ctx.lineTo(Math.max(x0 + th / 2, x1 - th / 2), y + th / 2); ctx.stroke(); ctx.setLineDash([]); }
    else { round(x0, y, x1 - x0, th, th / 2); ctx.fill(); }
    if (it === sel || (isSubject && sel == null)) { ctx.strokeStyle = ACCENT; ctx.lineWidth = 2; round(x0 - 3, y - 3, x1 - x0 + 6, th + 6, (th + 6) / 2); ctx.stroke(); }
    // dated moments from the subject's own entry
    if (isSubject && it.ticks) for (const tk of it.ticks) {
      const tx = X(astro(tk.y) + 0.5); if (tx < x0 - 1 || tx > x1 + 1) continue;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, y + th / 2, th / 2 - 2, 0, 7); ctx.fill();
      hits.push({ x0: tx - 7, x1: tx + 7, y0: y - 4, y1: y + th + 4, tick: tk, item: it });
    }
    ctx.font = `${isSubject ? 700 : 600} ${isSubject ? 15 : 12.5}px ${FONT}`;
    ctx.fillStyle = ink; ctx.textAlign = 'left';
    const lx = Math.max(x0, Math.min(6, x1 - 40));
    ctx.fillText(it.label + (isSubject && it.kind === 'reign' ? '  · reign' : ''), lx, y - 6);
    ctx.globalAlpha = 1;
    hits.push({ x0: Math.min(x0, lx), x1: Math.max(x1, lx + ctx.measureText(it.label).width), y0: y - 22, y1: y + th + 4, item: it });
  }
  function drawEvents(aY, evH) {
    const w = W(), r = 16;
    const vis = EVENTS.map(([y, label, cat, approx]) => ({ y, a: astro(y), label, cat, approx, x: X(astro(y) + 0.5) })).filter(e => e.x > -120 && e.x < w + 120);
    const nLv = Math.round((evH - 12) / EV_LEVEL), levels = Array(nLv).fill(-Infinity);
    ctx.font = `600 12px ${FONT}`;
    for (const e of vis) {
      const wd = Math.max(ctx.measureText(e.label).width, 40) + 18;
      e.tx = Math.min(Math.max(e.x, wd / 2 + 4), w - wd / 2 - 4); // labels stay on screen at the edges
      const lv = levels.findIndex(end => end < e.tx - wd / 2);
      if (lv < 0) continue;                       // no room at this zoom: zoom in to see it
      levels[lv] = e.tx + wd / 2;
      e.lv = lv; e.wd = wd;
    }
    for (const e of vis) {
      if (e.lv == null) continue;
      const cy = aY - evH + 4 + r + e.lv * EV_LEVEL;
      const [fill, ink] = COL[e.cat] || COL.time;
      ctx.strokeStyle = TRUNK; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(e.x, cy + r + 30); ctx.lineTo(e.x, aY); ctx.stroke();
      ctx.fillStyle = TRUNK; ctx.beginPath(); ctx.arc(e.x, aY, 3.5, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.strokeStyle = fill; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(e.x, cy, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(e.x, cy, 5, 0, 7); ctx.fill();
      ctx.textAlign = 'center';
      const tx = e.tx;
      ctx.fillStyle = SOFT; ctx.font = `500 11px ${FONT}`; ctx.fillText((e.approx ? 'c. ' : '') + fmtYear(e.y, e.y > 0), tx, cy + r + 13);
      ctx.fillStyle = ink; ctx.font = `600 12px ${FONT}`; ctx.fillText(e.label, tx, cy + r + 27);
      hits.push({ x0: e.tx - e.wd / 2, x1: e.tx + e.wd / 2, y0: cy - r, y1: cy + r + 30, event: e });
    }
    ctx.textAlign = 'left';
  }
  function drawAxis(aY) {
    const w = W();
    ctx.fillStyle = TRUNK; ctx.fillRect(0, aY, w, AXIS_H);
    // a step that keeps the year labels about 70 px apart
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    const step = steps.find(s => s * ppy >= 64) || 1000;
    const a0 = yearAt(0), a1 = yearAt(w);
    const visBoth = human(Math.floor(a0)) < 0 && human(Math.ceil(a1)) > 0;
    ctx.font = `600 13px ${FONT}`; ctx.textAlign = 'center';
    // label by human years, on round numbers
    const startH = Math.floor(human(Math.floor(a0)) / step) * step;
    for (let hy = startH; ; hy += step) {
      const yy = hy === 0 ? 1 : hy;
      const x = X(astro(yy));
      if (x > w + 40) break;
      if (x < -40) continue;
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x, aY, 1, 7);
      ctx.fillStyle = '#ffffff'; ctx.fillText(yy < 0 ? String(-yy) : String(yy), x, aY + (compact ? 24 : 28));
    }
    // the subject's place on the scale
    const sx0 = X(astro(subject.from)), sx1 = X(astro(subject.to) + 1);
    ctx.fillStyle = ACCENT; ctx.fillRect(sx0, aY, Math.max(3, sx1 - sx0), 4);
    // era note, like the printed chart
    const note = visBoth ? 'Left of 1: B.C.E. · from 1: C.E.' : (a1 <= 0 ? 'All dates B.C.E.' : 'All dates C.E.');
    // world powers beneath
    const pY = aY + AXIS_H;
    ctx.fillStyle = '#f1efe9'; ctx.fillRect(0, pY, w, POWER_H);
    POWERS.forEach((p, i) => {
      const x0 = X(astro(p.from)), x1 = X(astro(p.to));
      if (x1 < 0 || x0 > w) return;
      ctx.fillStyle = i % 2 ? '#e3ddd1' : '#d9d1c2'; ctx.fillRect(x0, pY, x1 - x0, POWER_H);
      ctx.save(); ctx.beginPath(); ctx.rect(x0, pY, x1 - x0, POWER_H); ctx.clip();
      ctx.fillStyle = '#4a4238'; ctx.font = `600 10.5px ${FONT}`;
      // left-aligned from the band's start (or the screen's edge), so "World power" is never cut off
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      const lx = Math.max(x0 + 8, 8), room = Math.min(x1, w - (x1 > w - 200 ? 190 : 0)) - lx - 8;
      const full = 'WORLD POWER: ' + p.label;
      const txt = ctx.measureText(full).width <= room ? full : ctx.measureText(p.label).width <= room ? p.label : '';
      if (txt) ctx.fillText(txt, lx, pY + (compact ? 15 : 19));
      ctx.restore();
    });
    ctx.font = `600 11px ${FONT}`; ctx.textAlign = 'right';
    const nw = ctx.measureText(note).width + 16;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(w - nw - 6, pY + 3, nw, POWER_H - 6);
    ctx.fillStyle = ACCENT; ctx.fillText(note, w - 14, pY + (compact ? 15 : 19)); ctx.textAlign = 'left';
  }
  function round(x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // ------------------------------------------------ view changes
  const clampP = p => Math.max(0.02, Math.min(60, p));
  function glide(to, dur = 1500) { anim = { from: { ppy, cx }, to: { ppy: clampP(to.ppy), cx: to.cx }, t0: performance.now(), dur }; vel = 0; kick(); }
  function zoomAt(f, sx = W() / 2) {
    const a = yearAt(sx); ppy = clampP(ppy * f); cx = a - (sx - W() / 2) / ppy; packedFor = null; kick();
  }
  function centerOn(it) {
    const span = Math.max(30, astro(it.to) - astro(it.from));
    glide({ ppy: Math.min(ppy, W() * 0.6 / span), cx: (astro(it.from) + astro(it.to)) / 2 });
  }
  function fitAll(trim = true) {
    // frame the subject and what's turned on, leaving out the few items that run far off in either direction
    const list = items.filter(i => on.has(i.cat));
    const pick = (arr, q) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * q))] : null;
    const froms = list.map(i => astro(i.from)).sort((x, y) => x - y), tos = list.map(i => astro(i.to)).sort((x, y) => x - y);
    let a0 = astro(subject.from), a1 = astro(subject.to);
    if (list.length) { a0 = Math.min(a0, trim ? pick(froms, 0.12) : froms[0]); a1 = Math.max(a1, trim ? pick(tos, 0.88) : tos[tos.length - 1]); }
    const pad = Math.max(20, (a1 - a0) * 0.08);
    glide({ ppy: W() * 0.9 / Math.max(60, a1 - a0 + 2 * pad), cx: (a0 + a1) / 2 });
  }

  // ------------------------------------------------ info card
  function info(it, tick, event) {
    if (!els.info) return;
    if (event) {
      els.info.innerHTML = `<div class="st-head"><b>${esc(event.label)}</b><span class="st-desc">${event.approx ? 'About ' : ''}${fmtYear(event.y, true)}</span></div>`;
      return;
    }
    const dates = `${it.approx ? '≈ ' : ''}${fmtSpan(it.from, it.to)}`;
    const what = it.estimated ? 'estimated from the people and dates in its Insight entry' : it.kind === 'reign' ? 'years of reign or activity' : it.kind === 'life' ? 'lifespan' : it.kind === 'point' ? 'date mentioned in Insight' : 'period its Insight entry covers';
    els.info.innerHTML = `<div class="st-head"><b>${esc(it.label)}</b><span class="st-desc">${dates} · ${what}</span></div>
      ${tick ? `<div class="st-note">${esc(fmtYear(tick.y, true))}: “${esc(tick.text)}”</div>` : it.desc ? `<div class="st-note">${esc(it.desc)}</div>` : ''}
      <div class="acts">
        ${it !== subject ? `<button class="btn small primary" data-tl="subject">Place this in time</button>` : ''}
        <button class="btn small" data-tl="tree">Show in tree</button>
        <button class="btn small ghost" data-tl="center">Center</button>
        <button class="btn small ghost" data-tl="fit">Whole view</button>
      </div>`;
  }
  els.info?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tl]'); if (!b) return;
    const it = sel || subject;
    if (b.dataset.tl === 'center') centerOn(it);
    else if (b.dataset.tl === 'fit') fitAll();
    else if (b.dataset.tl === 'subject') opts.makeSubject?.(it);
    else if (b.dataset.tl === 'tree') opts.showInTree?.(it);
  });

  // ------------------------------------------------ input: drag (time and rows), swipe momentum, pinch, wheel, taps
  const ptrs = new Map(); let g = null, lastX = 0, lastT = 0;
  els.canvas.addEventListener('pointerdown', ev => {
    els.canvas.setPointerCapture(ev.pointerId);
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    anim = null; vel = 0;
    if (ptrs.size === 1) { g = { x: ev.clientX, y: ev.clientY, cx, sy: scrollY, moved: false }; lastX = ev.clientX; lastT = performance.now(); }
    else { const [a, b] = [...ptrs.values()]; g = { pinch: true, d: Math.abs(a.x - b.x) || 1, ppy, mid: (a.x + b.x) / 2 - els.canvas.getBoundingClientRect().left, a: yearAt((a.x + b.x) / 2 - els.canvas.getBoundingClientRect().left) }; }
  });
  els.canvas.addEventListener('pointermove', ev => {
    if (!ptrs.has(ev.pointerId) || !g) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (g.pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      ppy = clampP(g.ppy * (Math.abs(a.x - b.x) || 1) / g.d); cx = g.a - (g.mid - W() / 2) / ppy; packedFor = null; kick(); return;
    }
    const dx = ev.clientX - g.x, dy = ev.clientY - g.y;
    if (Math.hypot(dx, dy) > 6) g.moved = true;
    if (g.moved && !g.pinch) {
      cx = g.cx - dx / ppy; scrollY = g.sy - dy;
      kick();
    }
  });
  const up = ev => {
    ptrs.delete(ev.pointerId);
    if (g && !g.pinch && !g.moved && ev.type === 'pointerup') {
      const r = els.canvas.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
      const h = [...hits].reverse().find(h => x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1);
      if (h?.event) info(null, null, h.event);
      else if (h) { sel = h.item === subject ? null : h.item; info(h.item, h.tick); opts.onSelect?.(h.item); kick(); }
      vel = 0;
    }
    if (!ptrs.size) g = null; else if (g?.pinch) g = null;
    kick();
  };
  els.canvas.addEventListener('pointerup', up);
  els.canvas.addEventListener('pointercancel', up);
  els.canvas.addEventListener('wheel', ev => {
    ev.preventDefault();
    const r = els.canvas.getBoundingClientRect();
    if (ev.shiftKey) { scrollY += ev.deltaY; kick(); }                       // shift + wheel scrolls the rows
    else if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) { cx += ev.deltaX / ppy; kick(); } // sideways swipe moves in time
    else zoomAt(Math.exp(-ev.deltaY * 0.0018), ev.clientX - r.left);
  }, { passive: false });
  new ResizeObserver(() => { packedFor = null; kick(); }).observe(els.stage);

  // keep the same view while the tree grows: new bars grow in, removed ones disappear
  function update(subj, list) {
    if (!subject || subj.key !== subject.key) { set(subj, list); return; }
    const t0 = performance.now(), old = new Set(items.map(i => i.key));
    list.forEach((i, n) => { if (!old.has(i.key)) born.set(i.key, t0 + n * 30); });
    subject = { ...subject, ...subj }; items = list;
    if (sel && !items.some(i => i.key === sel.key)) sel = null; else if (sel) sel = items.find(i => i.key === sel.key);
    packedFor = null; renderChips(); kick();
  }
  // highlight a bar (from a tap in the tree) and bring it into view if it's off screen
  function focusKey(key) {
    const it = key === subject?.key ? subject : items.find(i => i.key === key);
    sel = it && it !== subject ? it : null;
    if (it) {
      const x0 = X(astro(it.from)), x1 = X(astro(it.to));
      if (x1 < 40 || x0 > W() - 40) centerOn(it);
      // scroll its row into view
      pack(); const ri = rows.findIndex(r => r.items.includes(it));
      if (ri >= 0) { const top = ri * 38, vis = Math.max(60, axisY() - EVENT_H() - TOP - 40); if (top < scrollY || top > scrollY + vis - 38) scrollY = Math.max(0, top - 20); }
    }
    kick();
  }
  return {
    set, update, focusKey, toggleEvents() { showEvents = !showEvents; packedFor = null; kick(); return showEvents; },
    zoomIn: () => zoomAt(1.5), zoomOut: () => zoomAt(1 / 1.5), fitAll: () => fitAll(), redraw: kick,
    get subject() { return subject; },
  };
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
