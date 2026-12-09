// Insight Tree — animated graph renderer
// Radial tree layout (branches never cross), slow eased motion, draggable subtrees,
// selectable nodes and branches, full-length labels. Canvas 2D on top of a WebGL backdrop.

const TAU = Math.PI * 2;
const PALETTE = {
  person: { fill: '#1f5d82', ink: '#1f5d82' },
  family: { fill: '#d6407f', ink: '#c2306c' },
  query: { fill: '#a02b3a', ink: '#a02b3a' },
  place: { fill: '#4a8b3c', ink: '#3f7a33' },
  peoples: { fill: '#6d4c9f', ink: '#5d3f8c' },
  things: { fill: '#ef8a1e', ink: '#c96d0c' },
  time: { fill: '#1f9a8a', ink: '#16806f' },
  teachings: { fill: '#6b7781', ink: '#535e67' },
  other: { fill: '#6b7781', ink: '#535e67' },
  more: { fill: '#9a9a9a', ink: '#4a4a4a' },
  missing: { fill: '#c9c9c9', ink: '#a02b3a' },
  trunk: '#1c1c1c',
  accent: '#a02b3a',
};
const FONT = '"Poppins","Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif';
const LABEL_FONT = '700 12.5px "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif';
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createGraph(canvas, opts) {
  const ctx = canvas.getContext('2d');
  const disp = new Map();        // key -> {x,y,tx,ty,born,from:{x,y},alpha}
  let T = null;
  let sel = null, selEdge = null, hover = null;
  let cam = { x: 0, y: 0, z: 1 }, camT = { x: 0, y: 0, z: 1 };
  let W = 0, H = 0, dpr = 1, running = true, last = performance.now();
  let crossLinks = [];
  const stars = Array.from({ length: 34 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.6 + 0.6, p: Math.random() * TAU, d: Math.random() }));
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = LABEL_FONT;
  const labelW = s => measure.measureText(String(s).toUpperCase()).width * 1.08;

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(r.width, 10); H = Math.max(r.height, 10);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  new ResizeObserver(() => { resize(); }).observe(canvas);
  resize();

  // ---------- tree helpers
  const kids = () => {
    const m = new Map();
    for (const k in T.nodes) { const p = T.nodes[k].par; if (p && T.nodes[p]) { if (!m.has(p)) m.set(p, []); m.get(p).push(k); } }
    if (opts.group) for (const [, l] of m) l.sort((a, b) => opts.group(a) - opts.group(b)); // stable: keeps order within a group
    return m;
  };
  const radiusOf = k => k === T.root ? 30 : k.startsWith('M|') ? 15 : k.startsWith('Q|') ? 16 : k.startsWith('C|') ? (opts.flags(k).closed ? 13 : 9) : 20;

  // ---------- radial layout: every node owns an angular wedge, so branches can't cross
  function layout() {
    const K = kids();
    const lw = new Map(), weight = new Map(), depth = new Map();
    // category branch points are small and their labels sit beside them, so they need little room
    // (a closed category dot is a leaf, so its label does need room)
    const isHubKey = k => k.startsWith('C|') && (K.get(k) || []).length > 0;
    const hubLabel = k => opts.label(k) + ' · 00';
    const own = k => isHubKey(k) ? 40 : Math.max(92, labelW(k.startsWith('C|') ? hubLabel(k) : opts.label(k)) + 34);
    const walk = (k, d) => {
      depth.set(k, d);
      const ch = K.get(k) || [];
      let w = 0;
      for (const c of ch) w += walk(c, d + 1);
      lw.set(k, own(k));
      const ww = Math.max(w, ch.length ? 0 : own(k));
      weight.set(k, ww);
      return ww;
    };
    walk(T.root, 0);
    const ang = new Map([[T.root, [-Math.PI / 2, -Math.PI / 2 + TAU]]]);
    const order = [T.root];
    for (let i = 0; i < order.length; i++) {
      const k = order[i], [a0, a1] = ang.get(k), ch = K.get(k) || [];
      const tot = ch.reduce((s, c) => s + weight.get(c), 0) || 1;
      let a = a0;
      for (const c of ch) { const span = (a1 - a0) * weight.get(c) / tot; ang.set(c, [a, a + span]); a += span; order.push(c); }
    }
    // ring radii: wide enough that each node's label fits inside its wedge
    const maxD = Math.max(...depth.values());
    const R = [0];
    for (let d = 1; d <= maxD; d++) {
      let allHubs = true;
      for (const [k, dd] of depth) if (dd === d && !isHubKey(k)) allHubs = false;
      let need = R[d - 1] + (allHubs ? 120 : d === 1 ? 190 : 165);
      for (const [k, dd] of depth) if (dd === d && !isHubKey(k)) { const [a0, a1] = ang.get(k); need = Math.max(need, lw.get(k) / Math.max(a1 - a0, 0.0001)); }
      R.push(Math.min(need, 60000));
    }
    // put category branch points halfway out, so each category reads as one limb
    for (let d = 1; d < R.length - 1; d++) {
      let hubs = true; for (const [k, dd] of depth) if (dd === d && !isHubKey(k)) hubs = false;
      if (hubs) R[d] = Math.max(R[d], R[d - 1] + (R[d + 1] - R[d - 1]) * 0.5);
    }
    const pos = new Map();
    for (const k of order) {
      const d = depth.get(k), [a0, a1] = ang.get(k), m = (a0 + a1) / 2;
      pos.set(k, d === 0 ? { x: 0, y: 0 } : { x: R[d] * Math.cos(m), y: R[d] * Math.sin(m) });
    }
    // add the user's drag offsets, inherited by everything downstream
    const offTot = k => { let x = 0, y = 0, c = k; while (c) { const n = T.nodes[c]; if (n?.off) { x += n.off.x; y += n.off.y; } c = n?.par; } return { x, y }; };
    for (const k of order) { const p = pos.get(k), o = offTot(k); p.x += o.x; p.y += o.y; }
    // nodes pinned to a place on a map (opts.geo) move there, and their own branches move with them
    if (opts.geo) for (const k of order) {
      const q = opts.geo(k); if (!q) continue;
      const p = pos.get(k), dx = q.x - p.x, dy = q.y - p.y;
      const st = [...(K.get(k) || [])];
      while (st.length) { const c = st.pop(); const pc = pos.get(c); if (pc) { pc.x += dx; pc.y += dy; } st.push(...(K.get(c) || [])); }
      p.x = q.x; p.y = q.y;
    }
    return pos;
  }

  function relayout(born = [], instant = false) {
    if (!T) return;
    const pos = layout();
    const now = performance.now();
    for (const k of [...disp.keys()]) if (!T.nodes[k]) disp.delete(k);
    let i = 0;
    for (const [k, p] of pos) {
      let d = disp.get(k);
      if (!d) {
        const par = T.nodes[k].par && disp.get(T.nodes[k].par);
        const start = par && !instant ? { x: par.x, y: par.y } : { x: p.x, y: p.y };
        d = { x: start.x, y: start.y, from: { ...start }, tx: p.x, ty: p.y, born: instant ? now - 5000 : now + (born.includes(k) ? (i++) * 95 : 0), t0: now };
        disp.set(k, d);
      } else {
        d.from = { x: d.x, y: d.y }; d.t0 = now; d.tx = p.x; d.ty = p.y;
      }
      if (instant) { d.x = p.x; d.y = p.y; d.from = { ...p }; }
    }
  }

  // ---------- camera
  // the part of the canvas not covered by the legend / status overlays
  function visibleRect() {
    const b = opts.bottomInset?.() || 0, l = opts.leftInset?.() || 0;
    const w = W - l, h = H - b;
    return { w, h, cx: l + w / 2, cy: h / 2 };
  }
  function focus(key, instant = false) {
    const c = disp.get(key) || disp.get(T.root);
    if (!c) return;
    const v = visibleRect();
    let hw = 160, hh = 140;
    for (const [k, d] of disp) {
      const lw = labelW(opts.label(k)) / 2 + 20;
      hw = Math.max(hw, Math.abs(d.tx - c.tx) + lw + 30);
      hh = Math.max(hh, d.ty > c.ty ? d.ty - c.ty + radiusOf(k) + 48 : c.ty - d.ty + radiusOf(k) + 26);
    }
    const z = clamp(Math.min(v.w / (2 * hw), v.h / (2 * hh)), 0.04, 1.35);
    camT = { x: c.tx - (v.cx - W / 2) / z, y: c.ty - (v.cy - H / 2) / z, z };
    if (instant) cam = { ...camT };
  }
  function fitAll() {
    const v = visibleRect();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [k, d] of disp) { const lw = labelW(opts.label(k)) / 2 + 20; x0 = Math.min(x0, d.tx - lw); x1 = Math.max(x1, d.tx + lw); y0 = Math.min(y0, d.ty - 40); y1 = Math.max(y1, d.ty + 50); }
    const z = clamp(Math.min(v.w / (x1 - x0 + 80), v.h / (y1 - y0 + 80)), 0.04, 1.35);
    camT = { x: (x0 + x1) / 2 - (v.cx - W / 2) / z, y: (y0 + y1) / 2 - (v.cy - H / 2) / z, z };
  }
  const toScreen = (x, y) => [(x - cam.x) * cam.z + W / 2, (y - cam.y) * cam.z + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / cam.z + cam.x, (sy - H / 2) / cam.z + cam.y];

  // ---------- drawing
  function nodeState(k, now) {
    const d = disp.get(k);
    const age = (now - d.born) / 1500;
    const grow = ease(clamp(age, 0, 1));
    const mv = ease(clamp((now - Math.max(d.t0, d.born)) / 1400, 0, 1));
    d.x = d.from.x + (d.tx - d.from.x) * mv;
    d.y = d.from.y + (d.ty - d.from.y) * mv;
    return grow;
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!running) { requestAnimationFrame(frame); return; }
    const k = 1 - Math.exp(-dt / 0.38);
    cam.x += (camT.x - cam.x) * k; cam.y += (camT.y - cam.y) * k; cam.z += (camT.z - cam.z) * k;
    requestAnimationFrame(frame);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    try { drawStars(now); if (T && opts.underlay) { ctx.save(); opts.underlay(ctx, { cam, W, H, dpr, now }); ctx.restore(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); } if (T) drawTree(now); } catch (e) { console.warn(e); ctx.restore?.(); }
  }

  function drawStars() {}

  function colorOf(k) {
    const f = opts.flags(k);
    if (f.more) return PALETTE.more;
    if (f.query) return PALETTE.query;
    if (f.hub) return PALETTE[opts.type(k)] || PALETTE.other;
    if (f.family) return PALETTE.family;
    if (f.missing) return PALETTE.missing;
    return PALETTE[opts.type(k)] || PALETTE.other;
  }

  // leaves sway gently; the selected one grows a little
  function sway(k, now) {
    const d = disp.get(k);
    const seed = d.seed ?? (d.seed = Math.random() * TAU);
    const target = k === sel ? 1.18 : k === hover ? 1.08 : 1;
    d.s = d.s == null ? target : d.s + (target - d.s) * 0.08;
    return { rot: 0, scale: d.s * (1 + Math.sin(now / 2400 + seed) * 0.015) };
  }
  const lifted = new Map();
  const pt = k => lifted.get(k) || (() => { const d = disp.get(k); const [x, y] = toScreen(d.x, d.y); return [x, y]; })();
  const strokeW = k => Math.max(2, (k === T.root ? 5 : 3.4) * clamp(cam.z, 0.5, 1.2));
  let keep = null; // nodes left at full strength while a search branch is isolated
  const dim = k => (keep && !keep.has(k) ? 0.18 : 1);
  const depthOf = k => { let n = 0, c = T.nodes[k]?.par; while (c) { n++; c = T.nodes[c]?.par; } return n; };

  function drawTree(now) {
    const grow = new Map();
    for (const k of disp.keys()) grow.set(k, nodeState(k, now));
    const z = cam.z;
    lifted.clear();
    for (const [k, d] of disp) { const [x, y] = toScreen(d.x, d.y); lifted.set(k, [x, y]); }
    keep = opts.isolate ? opts.isolate(sel) : null;
    // branches: the same weight as the circles' outline, in solid charcoal
    ctx.save(); ctx.lineCap = 'round';
    for (const [c] of disp) {
      const p = T.nodes[c].par; if (!p || !disp.get(p)) continue;
      const g = grow.get(c); if (g <= 0) continue;
      if (opts.hidden?.(c)) continue;
      // family-tree connectors: straight lines that run vertically and horizontally
      const spec = opts.edgePath?.(c);
      if (spec) {
        const end = pt(c);
        let a;
        if (spec.b && disp.get(spec.a) && disp.get(spec.b)) { const A = pt(spec.a), B = pt(spec.b); a = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; }
        else if (disp.get(spec.a)) { a = pt(spec.a); if (spec.dx) a = [a[0] + spec.dx * cam.z, a[1]]; } else continue;
        ctx.globalAlpha = Math.min(dim(c), 1) * Math.min(1, g * 1.4);
        ctx.strokeStyle = PALETTE.trunk; ctx.lineWidth = Math.max(1.6, 2.6 * clamp(cam.z, 0.5, 1.1)); ctx.lineJoin = 'miter';
        ctx.setLineDash(spec.dash ? [5, 5] : []);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]);
        if (spec.mode === 'h') ctx.lineTo(end[0], end[1]);
        else { const my = toScreen(0, spec.midY)[1]; ctx.lineTo(a[0], my); ctx.lineTo(end[0], my); ctx.lineTo(end[0], end[1]); }
        ctx.stroke(); ctx.setLineDash([]);
        continue;
      }
      if (opts.hidden?.(p)) continue;
      const [x1, y1] = pt(p), [x2f, y2f] = pt(c);
      const x2 = x1 + (x2f - x1) * g, y2 = y1 + (y2f - y1) * g;
      const isSel = selEdge && ((selEdge[0] === p && selEdge[1] === c) || (selEdge[0] === c && selEdge[1] === p));
      ctx.globalAlpha = Math.min(dim(c), dim(p)) * (opts.mini?.(c) && !isSel ? 0.32 : 1);
      ctx.strokeStyle = isSel ? PALETTE.accent : c.startsWith('Q|') || p.startsWith('Q|') ? PALETTE.accent : PALETTE.trunk;
      ctx.lineWidth = opts.mini?.(c) ? 1.1 : strokeW(c === T.root ? T.root : c);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.restore();
    // cross-links: thin dashed leader lines with an arrowhead, like an infographic callout
    ctx.save();
    for (const [a, b] of crossLinks) {
      if (!disp.get(a) || !disp.get(b)) continue;
      const [x1, y1] = pt(a), [x2, y2] = pt(b);
      const col = colorOf(a).fill;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const rr = radiusOf(b) * z + 6;
      const ex = x2 - Math.cos(ang) * rr, ey = y2 - Math.sin(ang) * rr;
      ctx.setLineDash([3, 4]); ctx.strokeStyle = col; ctx.globalAlpha = 0.8; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - Math.cos(ang - 0.45) * 7, ey - Math.sin(ang - 0.45) * 7); ctx.lineTo(ex - Math.cos(ang + 0.45) * 7, ey - Math.sin(ang + 0.45) * 7); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    const order = [...disp.keys()].sort((a, b) => (a === sel) - (b === sel));
    for (const k of order) drawNode(k, grow.get(k), now);
    // labels: the important ones first; a label that would sit on top of another waits until you zoom in
    const pri = k => k === sel ? 0 : k === T.root ? 1 : (selEdge && selEdge.includes(k)) || k === hover ? 2 : k.startsWith('C|') || k.startsWith('Q|') ? 3 : 4;
    placed = [];
    if (opts.mini) for (const k of order) if (opts.mini(k)) { const [x, y] = pt(k); placed.push([x - 6, y - 6, x + 6, y + 6]); }
    for (const k of [...order].sort((a, b) => pri(a) - pri(b))) drawLabel(k, grow.get(k));
  }
  let placed = [];

  // a flat leaf with a white midrib and side veins, pointing away from its parent
  function leafPath(x, y, L, Wd, ang) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(-L, 0);
    ctx.bezierCurveTo(-L * 0.35, -Wd * 1.25, L * 0.45, -Wd * 1.05, L, 0);
    ctx.bezierCurveTo(L * 0.45, Wd * 1.05, -L * 0.35, Wd * 1.25, -L, 0);
    ctx.closePath();
    ctx.restore();
  }
  function veins(x, y, L, Wd, ang, lw) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineCap = 'round';
    ctx.lineWidth = lw * 1.25;
    ctx.beginPath(); ctx.moveTo(-L * 0.9, 0); ctx.quadraticCurveTo(0, -Wd * 0.08, L * 0.72, 0); ctx.stroke();
    ctx.lineWidth = lw * 0.9;
    for (const t of [-0.45, -0.1, 0.25]) {
      const bx = L * t;
      ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + L * 0.28, -Wd * 0.58); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + L * 0.28, Wd * 0.58); ctx.stroke();
    }
    ctx.restore();
  }

  function drawNode(k, g, now) {
    if (g <= 0 || opts.hidden?.(k)) return;
    const f = opts.flags(k), col = colorOf(k);
    const [x, y] = pt(k);
    const { rot, scale } = sway(k, now);
    const mini = opts.mini?.(k);
    // a city sitting on the map: a small dot of fixed size, so neighbours don't overlap
    const r = mini ? Math.max(0.5, 5.5 * (0.25 + 0.75 * g) * (k === sel ? 1.25 : 1)) : Math.max(0.5, radiusOf(k) * cam.z * (0.25 + 0.75 * g) * scale);
    if (x < -r * 4 || y < -r * 4 || x > W + r * 4 || y > H + r * 4) return;
    const L = r; // ring radius
    ctx.save();
    ctx.globalAlpha = g * dim(k);
    if (f.more) {
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#b8b8b8'; ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#3a3a3a'; ctx.font = `700 ${Math.max(9, 12 * cam.z)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('+' + f.more, x, y + 0.5);
    } else if (f.hub) {
      // a category branch point: a small solid dot in the category's color
      if (f.closed) {
        // closed: a gently pulsing ring invites a tap
        const pr = r + (5 + 3 * Math.sin(now / 650 + k.length)) * Math.max(cam.z, 0.6);
        ctx.strokeStyle = col.fill; ctx.globalAlpha = g * dim(k) * 0.35; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, pr, 0, TAU); ctx.stroke();
        ctx.globalAlpha = g * dim(k);
      }
      ctx.fillStyle = col.fill; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      if (f.closed) {
        ctx.fillStyle = '#ffffff'; ctx.font = `700 ${Math.max(8, 11 * cam.z)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(f.count), x, y + 0.5);
      }
      ctx.strokeStyle = '#f2f2f2'; ctx.lineWidth = Math.max(1.5, 2.5 * cam.z);
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r - 1), 0, TAU); ctx.stroke();
    } else if (f.query) {
      // a search branch: solid red circle with a small magnifier
      ctx.fillStyle = col.fill; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1.4, 2 * cam.z); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x - r * 0.12, y - r * 0.12, r * 0.38, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + r * 0.16, y + r * 0.16); ctx.lineTo(x + r * 0.48, y + r * 0.48); ctx.stroke();
    } else {
      // an empty circle in the entry's color (filled with the page color so branches stop at the rim)
      const lw = mini ? 2.2 : strokeW(k);
      ctx.fillStyle = mini ? '#ffffff' : '#f2f2f2';
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = col.fill; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r - lw / 2), 0, TAU); ctx.stroke();
    }
    if ((f.group || f.missing) && !f.more) {
      ctx.setLineDash([Math.max(2.5, 4 * cam.z), Math.max(2.5, 3 * cam.z)]);
      ctx.lineDashOffset = -now / 180;
      ctx.strokeStyle = f.missing ? PALETTE.accent : '#3a3a3a'; ctx.lineWidth = Math.max(1.2, 1.5 * cam.z);
      ctx.beginPath(); ctx.arc(x, y, L + 4 * cam.z, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
    if (k === sel || (selEdge && selEdge.includes(k))) {
      const pr = mini ? r + 4 : r + 6 * Math.max(cam.z, 0.6);
      ctx.strokeStyle = PALETTE.accent; ctx.lineWidth = mini ? 1.8 : 2.2;
      ctx.beginPath(); ctx.arc(x, y, pr, 0, TAU); ctx.stroke();
    }
    if (f.pin && g >= 1 && !mini) {
      // a small map pin: this place is on the Good Land maps
      const ps = Math.max(5, 6.5 * Math.min(cam.z, 1.1)), px = x - L - ps * 0.9, py = y - ps * 0.6;
      ctx.fillStyle = PALETTE.accent; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(px, py + ps * 1.5); ctx.arc(px, py, ps, Math.PI * 0.8, Math.PI * 0.2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(px, py, ps * 0.38, 0, TAU); ctx.fill();
    }
    if (f.avail && g >= 1 && !mini) {
      const bx = x + L * 0.75, by = y - L * 0.75, bs = Math.max(8.5, 10.5 * Math.min(cam.z, 1.1));
      const txt = '+' + f.avail;
      ctx.font = `700 ${bs}px ${FONT}`;
      const tw = ctx.measureText(txt).width + bs * 0.95;
      ctx.fillStyle = col.fill; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
      roundRect(bx - tw / 2, by - bs * 0.8, tw, bs * 1.6, bs * 0.8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx, by + 0.5);
    }
    ctx.restore();
  }

  function drawLabel(k, g) {
    if (g <= 0.15 || k.startsWith('M|') || opts.hidden?.(k)) return;
    const [x, y] = pt(k);
    const important = k === sel || k === T.root || (selEdge && selEdge.includes(k)) || k === hover;
    if (cam.z < 0.3 && !important) return;
    const mini = opts.mini?.(k);
    if (mini) return drawMiniLabel(k, g, x, y, important);
    const size = Math.max(clamp(12 * cam.z, 0, 14) * (k === T.root ? 1.15 : 1), important ? 11 : 8.5);
    const r = radiusOf(k) * cam.z;
    const fl = opts.flags(k);
    const text = (opts.label(k) + (fl.hub ? ' · ' + fl.count : '')).toUpperCase();
    const col = colorOf(k);
    ctx.save();
    ctx.globalAlpha = clamp((g - 0.15) / 0.6, 0, 1) * dim(k);
    ctx.font = `700 ${size}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${(size * 0.06).toFixed(1)}px`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const ly = y + r + 6;
    const tw = ctx.measureText(text).width, box = [x - tw / 2 - 2, ly - 1, x + tw / 2 + 2, ly + size + 2];
    if (!important && placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) { ctx.restore(); return; }
    placed.push(box);
    ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(242,242,242,0.95)'; ctx.lineWidth = 5;
    ctx.strokeText(text, x, ly);
    ctx.fillStyle = k === sel ? PALETTE.accent : col.ink;
    ctx.fillText(text, x, ly);
    ctx.restore();
  }
  // a map-style label beside a small city dot
  function drawMiniLabel(k, g, x, y, important) {
    const size = important ? 11.5 : 10;
    const text = opts.label(k);
    ctx.save();
    ctx.globalAlpha = clamp((g - 0.15) / 0.6, 0, 1) * dim(k);
    ctx.font = `${important ? 700 : 600} ${size}px ${FONT}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    // right of the dot, or left if that spot is taken
    let lx = x + 9, box = [lx - 1, y - size / 2 - 2, lx + tw + 2, y + size / 2 + 2];
    const hit = b => placed.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    if (hit(box)) { lx = x - 9 - tw; box = [lx - 2, box[1], x - 8, box[3]]; }
    if (!important && hit(box)) { ctx.restore(); return; }
    placed.push(box);
    ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 3.5;
    ctx.strokeText(text, lx, y);
    ctx.fillStyle = k === sel ? PALETTE.accent : '#1f3a1f';
    ctx.fillText(text, lx, y);
    ctx.restore();
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // ---------- hit testing
  function nodeAt(sx, sy) {
    let best = null, bd = Infinity;
    for (const [k] of disp) {
      if (opts.hidden?.(k)) continue;
      const [x, y] = pt(k);
      if (opts.mini?.(k)) { const dd = Math.hypot(sx - x, sy - y); if (dd < 11 && dd < bd) { best = k; bd = dd; } continue; }
      const r = Math.max(radiusOf(k) * cam.z, 12) + 6;
      const dd = Math.hypot(sx - x, sy - y);
      if (dd < r && dd < bd) { best = k; bd = dd; }
      // labels are tappable too
      const ly = y + radiusOf(k) * cam.z + 6, lw = labelW(opts.label(k)) * clamp(cam.z, 0.6, 1.15) / 2 + 8;
      if (sx > x - lw && sx < x + lw && sy > ly - 4 && sy < ly + 20 && bd > 1e5) { best = k; bd = 1e5; }
    }
    return best;
  }
  function edgeAt(sx, sy) {
    let best = null, bd = 9;
    for (const [c, d] of disp) {
      const p = T.nodes[c].par; if (!p || !disp.get(p)) continue;
      if (opts.hidden?.(c) || opts.edgePath?.(c)) continue;
      const [x1, y1] = pt(p), [x2, y2] = pt(c);
      const vx = x2 - x1, vy = y2 - y1, L = vx * vx + vy * vy || 1;
      const t = clamp(((sx - x1) * vx + (sy - y1) * vy) / L, 0.08, 0.92);
      const dd = Math.hypot(sx - (x1 + vx * t), sy - (y1 + vy * t));
      if (dd < bd) { bd = dd; best = [p, c]; }
    }
    return best;
  }

  // ---------- pointer interaction: tap, double tap, drag node (+ downstream), pan, pinch, wheel
  const ptrs = new Map();
  let g = null, lastTap = { k: null, t: 0 };
  canvas.addEventListener('pointerdown', ev => {
    canvas.setPointerCapture(ev.pointerId);
    ptrs.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
    if (ptrs.size === 1) {
      const k = nodeAt(ev.offsetX, ev.offsetY);
      g = { sx: ev.offsetX, sy: ev.offsetY, lx: ev.offsetX, ly: ev.offsetY, node: k, moved: false };
    } else {
      const [a, b] = [...ptrs.values()];
      g = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y), z: camT.z, mid: [(a.x + b.x) / 2, (a.y + b.y) / 2], cam: { ...camT } };
    }
  });
  canvas.addEventListener('pointermove', ev => {
    if (!ptrs.has(ev.pointerId)) {
      const k = nodeAt(ev.offsetX, ev.offsetY);
      const e = k ? null : edgeAt(ev.offsetX, ev.offsetY);
      hover = k; canvas.style.cursor = k ? 'pointer' : e ? 'pointer' : 'grab';
      return;
    }
    ptrs.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
    if (!g) return;
    if (g.pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const z = clamp(g.z * Math.hypot(a.x - b.x, a.y - b.y) / g.d, 0.03, 3);
      const [mx, my] = g.mid;
      const wx = (mx - W / 2) / g.cam.z + g.cam.x, wy = (my - H / 2) / g.cam.z + g.cam.y;
      camT = { x: wx - (mx - W / 2) / z, y: wy - (my - H / 2) / z, z }; cam = { ...camT };
      return;
    }
    const dx = ev.offsetX - g.lx, dy = ev.offsetY - g.ly;
    if (!g.moved && Math.hypot(ev.offsetX - g.sx, ev.offsetY - g.sy) > 6) g.moved = true;
    if (!g.moved) return;
    g.lx = ev.offsetX; g.ly = ev.offsetY;
    if (g.node && !g.node.startsWith('M|')) {
      // drag this node and everything downstream of it
      const n = T.nodes[g.node];
      n.off = n.off || { x: 0, y: 0 };
      const wx = dx / cam.z, wy = dy / cam.z;
      n.off.x += wx; n.off.y += wy;
      const K = kids(); const stack = [g.node];
      while (stack.length) { const c = stack.pop(); const d = disp.get(c); if (d) { d.x += wx; d.y += wy; d.tx += wx; d.ty += wy; d.from = { x: d.x, y: d.y }; d.t0 = 0; } for (const cc of K.get(c) || []) stack.push(cc); }
      canvas.style.cursor = 'grabbing';
    } else {
      cam.x -= dx / cam.z; cam.y -= dy / cam.z; camT.x = cam.x; camT.y = cam.y;
      canvas.style.cursor = 'grabbing';
    }
  });
  const up = ev => {
    ptrs.delete(ev.pointerId);
    if (g && !g.pinch && ev.type === 'pointerup') {
      if (!g.moved) {
        if (g.node) {
          const now = performance.now();
          if (lastTap.k === g.node && now - lastTap.t < 320) { opts.onDoubleTap?.(g.node); lastTap = { k: null, t: 0 }; }
          else { lastTap = { k: g.node, t: now }; opts.onTapNode?.(g.node); }
        } else {
          const e = edgeAt(ev.offsetX, ev.offsetY);
          if (e) opts.onTapEdge?.(e[0], e[1]);
        }
      } else if (g.node) opts.onDragEnd?.(g.node);
    }
    canvas.style.cursor = 'grab';
    if (ptrs.size === 0) g = null; else if (g?.pinch) g = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { hover = null; });
  canvas.addEventListener('wheel', ev => {
    ev.preventDefault();
    const z = clamp(camT.z * Math.exp(-ev.deltaY * 0.0012), 0.03, 3);
    const [wx, wy] = toWorld(ev.offsetX, ev.offsetY);
    camT = { x: wx - (ev.offsetX - W / 2) / z, y: wy - (ev.offsetY - H / 2) / z, z };
  }, { passive: false });

  requestAnimationFrame(frame);

  return {
    setTree(t) { T = t; disp.clear(); sel = null; selEdge = null; crossLinks = []; },
    relayout,
    select(k, links = []) { sel = k; selEdge = null; crossLinks = links; },
    selectEdge(a, b) { selEdge = [a, b]; sel = null; crossLinks = []; },
    focus, fitAll,
    // frame a box of world coordinates in the visible part of the canvas
    focusBox(x0, y0, x1, y1) {
      const v = visibleRect();
      const z = clamp(Math.min(v.w / (x1 - x0 + 60), v.h / (y1 - y0 + 60)), 0.04, 1.35);
      camT = { x: (x0 + x1) / 2 - (v.cx - W / 2) / z, y: (y0 + y1) / 2 - (v.cy - H / 2) / z, z };
    },
    worldPos(k) { const d = disp.get(k); return d ? { x: d.tx, y: d.ty } : null; },
    focusEdge(a, b) {
      const A = disp.get(a), B = disp.get(b); if (!A || !B) return;
      focus(a); const v = visibleRect(); camT.x = (A.tx + B.tx) / 2 - (v.cx - W / 2) / camT.z; camT.y = (A.ty + B.ty) / 2 - (v.cy - H / 2) / camT.z;
    },
    zoomBy(f) { camT = { ...camT, z: clamp(camT.z * f, 0.03, 3) }; },
    resetOffsets(k) { const K = kids(); const st = [k]; while (st.length) { const c = st.pop(); if (T.nodes[c]) delete T.nodes[c].off; for (const cc of K.get(c) || []) st.push(cc); } relayout(); },
    setRunning(v) { running = v; },
    camera() { return { ...cam, target: { ...camT }, nodes: [...disp.entries()].map(([k, d]) => [k, Math.round(d.tx), Math.round(d.ty)]) }; },
    screenPos(k) { if (!disp.get(k)) return null; const r = canvas.getBoundingClientRect(); const [x, y] = pt(k); return { x: x + r.left, y: y + r.top }; },
    edgeMid(a, b) { if (!disp.get(a) || !disp.get(b)) return null; const r = canvas.getBoundingClientRect(); const [x1, y1] = pt(a), [x2, y2] = pt(b); return { x: (x1 + x2) / 2 + r.left, y: (y1 + y2) / 2 + r.top }; },
    rename(o, n) { if (disp.has(o)) { disp.set(n, disp.get(o)); disp.delete(o); } if (sel === o) sel = n; },
    snapCamera(k) { focus(k, true); },
  };
}

// ---------- animated WebGL backdrop: a softly lit room with a back wall and a tiled floor
export function startBackdrop(canvas) {
  // flat, light infographic background
  canvas.classList.add('flat');
  return { pause() {}, resume() {}, parallax() {} };
}
