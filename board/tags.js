Board.tags = (() => {
  const { clamp, ease } = Board.math;
  const W = 1280, H = 720, BAND = 656, FPS = 10, FADE = 0.3, MERGE = 0.6, CELL = 4, CW = W / CELL, CH = H / CELL;
  const BG = "#fbfbf8", INK = "#1d2330", MUTED = "#8f96a3", STICKY_COST = 3, STICKY_BONUS = 1e6, INK_COST = 14, TEXT_OVER = 60, FAR = 40, FAR_EM = 1.5, PARK_MOST = 520, PARK_PER = 8, INSIDE_COST = 0.5, WRAP_EM = 12, WRAP_FORCE_EM = 6, OFF_CENTRE_COST = 10, REACH_EM = 2, CENTRED_SLACK = 0.15, WRAP_CHARS = 160, LINE = 1.15, TIP = 12, PART_INSET = 3, INK_PAD = 3, BOX_INK = 2, SCAN_SPOTS = 12000;
  const PARTS_ONLY = [], TAG_PX = 28;
  const tagPx = () => Board.pen.tagPx();
  const font = (s, w = 500) => Board.pen.font(Math.max(tagPx(), s), w);
  const label = (g, text, x, y, color, size = TAG_PX, align = "left", alpha = 1, w = 500) => {
    if (alpha <= 0) return;
    g.save(); g.globalAlpha *= alpha; g.fillStyle = color; g.font = font(size, w);
    g.textAlign = align; g.textBaseline = "middle"; g.fillText(text, x, y); g.restore();
  };
  let rec = null, live = null;
  const area = (at) => Array.isArray(at) ? { x: at[0], y: at[1], w: 0, h: 0 } : { x: at.x, y: at.y, w: at.w || 0, h: at.h || 0 };
  const tag = (g, text, at, opts = {}) => {
    const s = String(text);
    const e = { lum: colourLum(opts.color || INK), id: opts.id || s.replace(/\d+([.,]\d+)?/g, "#"), s, at: area(at), color: opts.color || INK, size: Math.max(tagPx(), opts.size || TAG_PX), side: opts.side, group: opts.group, persist: !!opts.persist, chip: !!opts.chip, thing: Board.run.thing, call: Board.run.call };
    const list = rec || live;
    if (!list) return;
    if (!opts.carried) for (let i = list.length - 1; i >= 0; i--) if (list[i].carried && list[i].s.toLowerCase() === s.toLowerCase()) { e.id = list[i].id; list.splice(i, 1); }
    e.carried = !!opts.carried;
    const base = e.id; let n = 1;
    while (list.some((o) => o.id === e.id)) e.id = base + "~" + (++n);
    list.push(e);
  };

  const farOf = (e) => Math.max(FAR, FAR_EM * e.size);
  const leads = (c) => !!c.park && !c.bare;
  const CHIP_PAD = 12, CHIP_MARGIN = 8, TEXT_PAD = 4;
  const padOf = (e) => (e.chip ? CHIP_PAD : TEXT_PAD);

  const meas = new OffscreenCanvas(1, 1).getContext("2d");
  const measured = (e, s) => { meas.font = font(e.size, 600); return meas.measureText(s).width; };
  const linesOf = (e) => {
    if (e.lines) return e.lines;
    e.lines = [e.s];
    const words = e.s.split(" ").length;
    if (e.chip || e.s.length > WRAP_CHARS || words < 2 || (!e.wrap && words < 3)) return e.lines;
    if (e.wrap ? measured(e, e.s) <= WRAP_FORCE_EM * e.size : measured(e, e.s) <= WRAP_EM * e.size) return e.lines;
    const half = e.s.length / 2, cuts = [...e.s.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - half) - Math.abs(b - half)).slice(0, 3);
    let best = Infinity;
    for (const i of cuts) {
      const pair = [e.s.slice(0, i), e.s.slice(i + 1)], w = Math.max(...pair.map((s) => measured(e, s)));
      if (w < best) { best = w; e.lines = pair; }
    }
    return e.lines;
  };
  const widthOf = (e) => Math.max(...linesOf(e).map((s) => measured(e, s)));
  const textHeight = (e) => e.size * (1 + (linesOf(e).length - 1) * LINE);

  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const LIN8 = Float64Array.from({ length: 256 }, (_, v) => lin(v));
  const rel = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const rgbOf = (() => { const c = new OffscreenCanvas(1, 1).getContext("2d"); return (css) => { c.fillStyle = "#000"; c.fillStyle = css; const h = c.fillStyle; return h[0] === "#" ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null; }; })();
  const colourLum = (css) => { const c = rgbOf(css); return c ? rel(...c) : 0.2; };
  const toHsl = ([r, g, b]) => {
    r /= 255; g /= 255; b /= 255;
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
    if (!d) return [0, 0, l];
    return [60 * (hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4), d / (1 - Math.abs(2 * l - 1)), l];
  };
  const fromHsl = ([h, s, l]) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [f(0), f(8), f(4)]; };
  const BGL = colourLum(BG), INKL = colourLum(INK), MIN_CONTRAST = 3, SHADE_STEP = 0.01, SHADE_FLOOR = 0.2;
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const contrastIn = (I, b, textLum) => {
    const LW = W / 8, LH = H / 8;
    const x0 = Math.max(0, Math.floor(b.x / 8)), y0 = Math.max(0, Math.floor(b.y / 8)), x1 = Math.min(LW, Math.ceil((b.x + b.w) / 8)), y1 = Math.min(LH, Math.ceil((b.y + b.h) / 8));
    let worst = 21;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) worst = Math.min(worst, ratio(I.lum[y * LW + x], textLum));
    return worst;
  };
  const behind = (I, e, box, textLum) => (e.chip ? ratio(BGL, textLum) : contrastIn(I, { x: box.x + 6, y: box.y + 4, w: box.w - 12, h: box.h - 8 }, textLum));
  const edgeField = (c, g) => {
    const d = g.getImageData(0, 0, W, H).data, cnt = new Int32Array(CW * CH);
    const word = new Uint32Array(d.buffer, d.byteOffset, d.length >> 2);
    let differing = 0;
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
      const p = y * W + x, same = word[p];
      if (same === word[p + 1] && same === word[p + W]) continue;
      differing++;
      const i = p * 4, r = i + 4, b = i + W * 4;
      const dr = Math.abs(d[i] - d[r]) + Math.abs(d[i + 1] - d[r + 1]) + Math.abs(d[i + 2] - d[r + 2]);
      const db = Math.abs(d[i] - d[b]) + Math.abs(d[i + 1] - d[b + 1]) + Math.abs(d[i + 2] - d[b + 2]);
      if (dr > 40 || db > 40) cnt[(y >> 2) * CW + (x >> 2)]++;
    }
    Board.prof.tagsPixels = (Board.prof.tagsPixels || 0) + (W - 1) * (H - 1);
    Board.prof.tagsDiffering = (Board.prof.tagsDiffering || 0) + differing;
    const LW = W / 8, LH = H / 8, lum = new Float32Array(LW * LH);
    for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
      let sum = 0;
      for (let j = 0; j < 8; j += 2) for (let i = 0; i < 8; i += 2) { const o = ((y * 8 + j) * W + x * 8 + i) * 4; sum += 0.2126 * LIN8[d[o]] + 0.7152 * LIN8[d[o + 1]] + 0.0722 * LIN8[d[o + 2]]; }
      lum[y * LW + x] = sum / 16;
    }
    const I = new Int32Array((CW + 1) * (CH + 1));
    for (let y = 0; y < CH; y++) { let row = 0; for (let x = 0; x < CW; x++) { row += cnt[y * CW + x] > 1 ? 1 : 0; I[(y + 1) * (CW + 1) + x + 1] = I[y * (CW + 1) + x + 1] + row; } }
    I.lum = lum;
    return I;
  };
  const cellsIn = (I, b) => {
    const x0 = Math.max(0, Math.floor(b.x / CELL)), y0 = Math.max(0, Math.floor(b.y / CELL));
    const x1 = Math.min(CW, Math.ceil((b.x + b.w) / CELL)), y1 = Math.min(CH, Math.ceil((b.y + b.h) / CELL));
    if (x1 <= x0 || y1 <= y0) return 0;
    const R = CW + 1;
    return I[y1 * R + x1] - I[y0 * R + x1] - I[y1 * R + x0] + I[y0 * R + x0];
  };
  const inset = (b, n) => ({ x: b.x + n, y: b.y + n, w: b.w - 2 * n, h: b.h - 2 * n });
  const onPart = (I, box) => cellsIn(I, inset(box, PART_INSET)) > 1;
  const edgeAt = (I, x, y) => cellsIn(I, { x: x - 1, y: y - 1, w: 2, h: 2 }) > 0;
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const boxDist = (a, b) => Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)));
  const nearest = (b, p) => [Math.max(b.x, Math.min(p[0], b.x + b.w)), Math.max(b.y, Math.min(p[1], b.y + b.h))];
  const centre = (a) => [a.x + a.w / 2, a.y + a.h / 2];

  const DIRS = { E: [1, 0], N: [0, -1], S: [0, 1], W: [-1, 0], NE: [1, -1], SE: [1, 1], NW: [-1, -1], SW: [-1, 1] };
  const ORDER = ["N", "S", "E", "W", "NE", "SE", "NW", "SW"];
  const LINE_ASPECT = 3, RANK_CENTRED = [0.3, 0.7], RANK_BESIDE = [3.5, 3.9], RANK_CORNER = 5, RANK_INSIDE_CORNER = 4.5, CENTRE_PER = 8;
  const thinUp = (at) => at.h > LINE_ASPECT * at.w && at.w < 40;
  const rankOf = (d, at) => {
    if (d === "in") return INSIDE_COST;
    if (INSIDE[d]) return RANK_INSIDE_CORNER;
    const across = thinUp(at) ? ["E", "W"] : ["N", "S"], along = thinUp(at) ? ["N", "S"] : ["E", "W"];
    if (across.includes(d)) return RANK_CENTRED[across.indexOf(d)];
    if (along.includes(d)) return RANK_BESIDE[along.indexOf(d)];
    return RANK_CORNER + ORDER.indexOf(d) * 0.1;
  };
  const CORNERS = ["NE", "SE", "NW", "SW"];
  const INSIDE = { in: [0, 0], inNW: [-1, -1], inNE: [1, -1], inSW: [-1, 1], inSE: [1, 1] };
  const followBox = (cand, at, bw, bh) => {
    if (INSIDE[cand.dir]) {
      const [ix, iy] = INSIDE[cand.dir], cx = at.x + at.w / 2 - bw / 2, cy = at.y + at.h / 2 - bh / 2;
      return { x: cx + ix * (at.w / 2 - bw / 2 - 4), y: cy + iy * (at.h / 2 - bh / 2 - 3), w: bw, h: bh };
    }
    const [dx, dy] = DIRS[cand.dir], gap = cand.gap * (dx && dy ? 0.75 : 1);
    const x = dx > 0 ? at.x + at.w + gap : dx < 0 ? at.x - gap - bw : at.x + at.w / 2 - bw / 2;
    const y = dy > 0 ? at.y + at.h + gap : dy < 0 ? at.y - gap - bh : at.y + at.h / 2 - bh / 2;
    return { x, y, w: bw, h: bh };
  };
  const contains = (o, a) => a.x >= o.x - 1 && a.y >= o.y - 1 && a.x + a.w <= o.x + o.w + 1 && a.y + a.h <= o.y + o.h + 1;
  const leaderEnds = (box, at) => {
    const c = centre(at), p = nearest(box, c), q = at.w || at.h ? nearest(at, p) : c;
    return [p, q];
  };
  const along = (p, q, from, to, step, f) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let s = from; s < L - to; s += step) f(p[0] + (q[0] - p[0]) * s / L, p[1] + (q[1] - p[1]) * s / L);
  };
  const leaderHits = (I, p, q) => {
    let hits = 0, prev = false;
    along(p, q, 6, 16, 3, (x, y) => { const on = edgeAt(I, x, y); if (on && !prev) hits++; prev = on; });
    return hits;
  };
  const segHitsBox = (p, q, b) => { let hit = false; along(p, q, 0, 0, 4, (x, y) => { if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) hit = true; }); return hit; };

  const prepare = async (fig, carry = null) => {
    const c = new OffscreenCanvas(W, H);
    const g = c.getContext("2d", { willReadFrequently: true });
    const n = Math.floor(fig.T * FPS) + 1, frames = [], fields = new Map();
    const fieldKey = (t, settled, names) => `${t}|${settled}|${names.join("|")}`;
    const fieldWithout = (t, settled, names) => {
      const key = fieldKey(t, settled, names);
      if (!fields.has(key)) { rec = []; g.save(); fig.draw(g, t, settled, names); g.restore(); rec = null; fields.set(key, edgeField(c, g)); }
      return fields.get(key);
    };
    for (let k = 0; k < n; k++) {
      Board.beat();
      await Board.breathe();
      const drawing = performance.now();
      rec = []; g.save(); fig.draw(g, k / FPS, false, PARTS_ONLY); g.restore();
      Board.lap("tagsDraw", drawing);
      const tags = new Map(); rec.forEach((e, i) => tags.set(e.id, { ...e, order: i }));
      const scanning = performance.now();
      const I = edgeField(c, g);
      Board.lap("tagsEdge", scanning);
      fields.set(fieldKey(k / FPS, false, PARTS_ONLY), I);
      frames.push({ I, tags });
      rec = null;
    }
    const placing = performance.now();
    const tracks = new Map();
    frames.forEach((f, k) => f.tags.forEach((e, id) => { if (!tracks.has(id)) tracks.set(id, []); tracks.get(id).push(k); }));
    const spans = [];
    tracks.forEach((ks, id) => {
      let a = ks[0], b = ks[0];
      for (const k of ks.slice(1)) { if (k - b <= MERGE * FPS) b = k; else { spans.push({ id, a, b }); a = b = k; } }
      spans.push({ id, a, b });
    });
    const entry = (id, k) => { for (let j = k; j >= 0; j--) { const e = frames[j].tags.get(id); if (e) return e; } return null; };
    spans.sort((u, v) => u.a - v.a || entry(u.id, u.a).order - entry(v.id, v.a).order);
    const placed = frames.map(() => []);
    const plans = [];

    const others = (id, k, at) => [...frames[k].tags.values()].filter((o) => o.id !== id && !contains(o.at, at) && !contains(at, o.at)).map((o) => o.at);
    const sizeOf = (sp, a, b) => {
      const first = entry(sp.id, a);
      let bw = 0, th = 0;
      for (let k = a; k <= b; k++) { const e = entry(sp.id, k); bw = Math.max(bw, widthOf(e) + 2 * padOf(first)); th = Math.max(th, textHeight(e)); }
      const bh = first.chip ? Math.round(first.size * 1.6) + 8 : Math.round(th + first.size * 0.3) + 4;
      return [bw, bh];
    };
    const hasInk = fig.hits.any();
    const worldOf = (cam, pt) => [(pt[0] - 640) / cam.z + cam.cx, (pt[1] - 366) / cam.z + cam.cy];
    const crossesInk = (t, p, q, pad, pointer = true) => {
      if (!hasInk) return false;
      const cam = fig.cam(t), L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, back = Math.min(TIP, L / 2);
      return fig.hits.segment(worldOf(cam, p), worldOf(cam, [q[0] - ((q[0] - p[0]) / L) * back, q[1] - ((q[1] - p[1]) / L) * back]), pad, pointer ? worldOf(cam, q) : null);
    };
    const namedAt = (e, tip, t) => [...new Set([e.thing, ...fig.aimedAt(worldOf(fig.cam(t), tip))])].sort();
    const partsBetween = (e, t, settled, p, q) => leaderHits(fieldWithout(t, settled, PARTS_ONLY), p, q) > 0 && leaderHits(fieldWithout(t, settled, namedAt(e, q, t)), p, q) > 0;
    const apart = (e, t, settled, box, at, withParts) => {
      if (!hasInk && !withParts) return false;
      const [p, q] = leaderEnds(box, at);
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1) return false;
      return crossesInk(t, p, q, INK_PAD, false) || (withParts && partsBetween(e, t, settled, p, q));
    };
    const onInk = (t, box, pad) => {
      if (!hasInk) return false;
      const cam = fig.cam(t), a = worldOf(cam, [box.x, box.y]), b = worldOf(cam, [box.x + box.w, box.y + box.h]);
      return fig.hits.box({ x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }, pad);
    };
    const alignOf = (cand) => (cand.park || cand.dir === "in" || cand.dir === "N" || cand.dir === "S" ? "center" : cand.dir.includes("W") ? "right" : "left");
    const lined = (e, cand) => {
      const on = !!(cand && cand.wrap);
      if (!!e.wrap !== on) { e.wrap = on; e.lines = null; }
      return e;
    };
    const textRect = (e, box, cand) => {
      lined(e, cand);
      const w = widthOf(e), h = textHeight(e), align = alignOf(cand);
      const pad = padOf(e), x = align === "center" ? box.x + (box.w - w) / 2 : align === "left" ? box.x + pad : box.x + box.w - pad - w;
      return { x, y: box.y + (box.h - h) / 2, w, h };
    };
    const costAt = (id, k, box, at, cand, fit = 0) => {
        Board.beat();
        const snug = fit > 0, strict = fit > 1, lead = leads(cand);
        if (box.x < 4 || box.y < 72 || box.x + box.w > W - 4 || box.y + box.h > BAND) return strict ? Infinity : 10;
        const e = entry(id, k);
        let c = 0;
        const pad = { x: box.x - 4, y: box.y - 2, w: box.w + 8, h: box.h + 4 };
        if (placed[k].some((p) => overlap(p.box, pad))) { if (strict) return Infinity; c += TEXT_OVER; }
        else if (placed[k].some((p) => p.seg && segHitsBox(p.seg[0], p.seg[1], pad))) c += 6;
        if (onPart(frames[k].I, box)) { if (strict) return Infinity; c += 5; }
        if (snug ? onInk(k / FPS, textRect(e, box, cand), INK_PAD) : onInk(k / FPS, box, BOX_INK)) { if (strict) return Infinity; c += INK_COST; }
        if (behind(frames[k].I, e, box, e.lum) < MIN_CONTRAST) c += 4;
        if (lead) {
          const [p, q] = leaderEnds(box, at);
          if (placed[k].some((o) => segHitsBox(p, q, o.box))) c += 6;
          c += Math.min(4, leaderHits(frames[k].I, p, q));
          if (crossesInk(k / FPS, p, q, snug ? INK_PAD : 6)) { if (strict) return Infinity; c += 10; }
        } else {
          const own = boxDist(box, at);
          if (others(id, k, at).some((o) => boxDist(box, o) < own + 6)) c += 2;
          if (boxDist(textRect(e, box, cand), at) > farOf(e) || apart(e, k / FPS, false, box, at, strict)) { if (strict) return Infinity; c += 6; }
        }
        return c;
    };
    const groupCand = (members) => {
      const sized = members.map((sp) => [sp, ...sizeOf(sp, sp.a, sp.b)]);
      let best = null;
      const cands = [];
      if (sized.every(([sp, bw, bh]) => { const t = entry(sp.id, sp.a).at; return t.w >= bw + 12 && t.h >= bh + 8; })) Object.keys(INSIDE).forEach((d) => cands.push({ dir: d, gap: 0 }));
      for (const gap of [8, 26]) for (const d of ORDER) cands.push({ dir: d, gap });
      for (const cand of cands) {
        let sum = 0, n = 0;
        const mine = new Map();
        for (const [sp, bw, bh] of sized) for (let k = sp.a; k <= sp.b; k++) {
          const at = entry(sp.id, k).at, box = followBox(cand, at, bw, bh);
          let c = costAt(sp.id, k, box, at, cand);
          const sib = mine.get(k) || [];
          if (sib.some((o) => overlap(o, { x: box.x - 4, y: box.y - 2, w: box.w + 8, h: box.h + 4 }))) c += TEXT_OVER;
          sib.push(box); mine.set(k, sib); sum += c; n++;
        }
        const total = (sum / Math.max(1, n)) * 30 + rankOf(cand.dir, entry(sized[0][0].id, sized[0][0].a).at) + (cand.gap > 8 ? 1.5 : 0);
        if (!best || total < best.cost) best = { ...cand, cost: total };
      }
      return { dir: best.dir, gap: best.gap };
    };

    const solve = async (sp, a, b, prev, bonus = -3, sticky = null) => {
      const e0 = entry(sp.id, a);
      let [bw, bh] = sizeOf(sp, a, b), wrapped = false;
      const ks = []; for (let k = a; k <= b; k++) ks.push(k);
      const lastFirst = [b, ...ks.slice(0, -1)];
      let snug = false;
      const cost = (k, box, at, cand) => costAt(sp.id, k, box, at, cand, snug ? (k === b ? 2 : 1) : 0);
      const pref = (d) => e0.side === d && !CORNERS.includes(d) ? -1 : rankOf(d, a0);
      let best = null;
      const offCentre = (c) => (c.park ? (thinUp(a0) ? Math.abs(c.park.y + bh / 2 - mid.y) > bh * 0.15 : Math.abs(c.park.x + bw / 2 - mid.x) > bw * 0.15) : CORNERS.includes(c.dir) || (INSIDE[c.dir] && c.dir !== "in"));
      const tryCand = (cand, base) => {
        if (wrapped) cand = { ...cand, wrap: true };
        base += offCentre(cand) ? OFF_CENTRE_COST : 0;
        if (best && base >= best.cost) return;
        let sum = 0, bad = 0;
        for (const k of lastFirst) {
          const at = entry(sp.id, k).at, c = cost(k, cand.park || followBox(cand, at, bw, bh), at, cand);
          if (c === Infinity) return;
          sum += c; if (c > 0) bad++;
          if (best && (sum / ks.length) * 30 + base > best.cost) return;
        }
        const total = (sum / ks.length) * 30 + base;
        if (!best || total < best.cost) best = { ...cand, cost: total, bad: bad / ks.length };
      };
      const a0 = entry(sp.id, a).at;
      const sides = () => {
        if (sticky) {
          let sum = 0;
          for (const k of ks) { const at = entry(sp.id, k).at; sum += cost(k, sticky.park || followBox(sticky, at, bw, bh), at, sticky); }
          if (sum / ks.length <= STICKY_COST) tryCand(sticky, -STICKY_BONUS);
        }
        if (prev) tryCand(prev, bonus);
        if (a0.w >= bw + 12 && a0.h >= bh + 8) Object.keys(INSIDE).forEach((d) => tryCand({ dir: d, gap: 0 }, pref(d)));
        for (const gap of [8, 26]) for (const d of ORDER) tryCand({ dir: d, gap }, pref(d) + (gap > 8 ? 1.5 : 0));
      };
      let cx = 0, cy = 0; ks.forEach((k) => { const p = centre(entry(sp.id, k).at); cx += p[0]; cy += p[1]; });
      const mid = { x: cx / ks.length, y: cy / ks.length, w: 0, h: 0 };
      const parked = async (x0, x1, dx, y0, y1, dy) => {
        for (let y = y0; y <= y1; y += dy) for (let x = x0; x <= x1; x += dx) {
          if (x === x0) await Board.breathe();
          const box = { x, y, w: bw, h: bh }, L = boxDist(box, mid);
          if (L < 28 || L > PARK_MOST || ks.some((k) => { const t = entry(sp.id, k).at; return (t.w || t.h) && overlap(box, t); })) continue;
          const base = 6 + L / PARK_PER + (thinUp(a0) ? Math.abs(y + bh / 2 - mid.y) : Math.abs(x + bw / 2 - mid.x)) / CENTRE_PER;
          if (snug || L <= farOf(e0)) tryCand({ park: box, bare: true }, base);
          tryCand({ park: box }, base + (snug ? 0.5 : 0));
        }
      };
      const board = () => parked(8, W - 8 - bw, 16, 76, BAND - bh, 12);
      const beside = async (centredOnly = false) => {
        const u = ks.reduce((r, k) => {
          const t = entry(sp.id, k).at, x = Math.min(r.x, t.x), y = Math.min(r.y, t.y);
          return { x, y, w: Math.max(r.x + r.w, t.x + t.w) - x, h: Math.max(r.y + r.h, t.y + t.h) - y };
        }, a0);
        const far = farOf(e0), reach = centredOnly ? REACH_EM * far : far;
        const slack = centredOnly ? CENTRED_SLACK : Infinity, thin = thinUp(a0);
        const x0 = Math.max(8, Math.ceil(u.x - bw - far), thin ? 0 : Math.floor(mid.x - bw / 2 - slack * bw)), x1 = Math.min(W - 8 - bw, Math.floor(u.x + u.w + far), thin ? Infinity : Math.ceil(mid.x - bw / 2 + slack * bw));
        const y0 = Math.max(76, Math.ceil(u.y - bh - reach), thin ? Math.floor(mid.y - bh / 2 - slack * bh) : 0), y1 = Math.min(BAND - bh, Math.floor(u.y + u.h + reach), thin ? Math.ceil(mid.y - bh / 2 + slack * bh) : Infinity);
        const m = Math.max(1, Math.ceil(Math.sqrt(((x1 - x0) / 4) * ((y1 - y0) / 2) / SCAN_SPOTS)));
        await parked(x0, x1, 4 * m, y0, y1, 2 * m);
      };
      const search = async () => {
        sides();
        if (best.bad > 0) await beside();
        else if (offCentre(best)) await beside(true);
        if (best.bad > 0) await board();
      };
      const wrap = (on) => {
        wrapped = on;
        for (const k of ks) { const e = entry(sp.id, k); e.wrap = on; e.lines = null; }
        [bw, bh] = sizeOf(sp, a, b);
      };
      await search();
      if ((best.bad > 0 || offCentre(best)) && !wrapped) {
        const flat = best;
        best = null;
        wrap(true);
        await search();
        if (!best || best.cost > flat.cost - 1) { wrap(false); best = flat; }
      }
      const lies = () => { const at = entry(sp.id, b).at; return costAt(sp.id, b, best.park || followBox(best, at, bw, bh), at, best, 2) === Infinity; };
      if (lies()) {
        const roomy = best;
        best = null; snug = true;
        sides();
        if (!best || best.bad > 0) await beside();
        if (!best || best.bad > 0) await board();
        snug = false;
        best = best || roomy;
      }
      ks.forEach((k) => {
        const at = entry(sp.id, k).at, box = best.park || followBox(best, at, bw, bh);
        placed[k].push({ box, seg: leads(best) ? leaderEnds(box, at) : null });
      });
      return { a, b, bw, bh, cand: best };
    };

    const strip = (c) => c.park ? { park: c.park, bare: c.bare } : { dir: c.dir, gap: c.gap };
    const sameCand = (a, b) => (a.park || b.park ? !!a.park && !!b.park && a.park.x === b.park.x && a.park.y === b.park.y : a.dir === b.dir && a.gap === b.gap);
    const groups = new Map();
    for (const sp of spans) { const gname = entry(sp.id, sp.a).group; if (gname) { if (!groups.has(gname)) groups.set(gname, []); groups.get(gname).push(sp); } }
    const shared = new Map();
    for (const sp of spans) {
      Board.beat();
      await Board.breathe();
      const gname = entry(sp.id, sp.a).group;
      if (gname && !shared.has(gname)) shared.set(gname, groupCand(groups.get(gname)));
      const first = entry(sp.id, sp.a), stay = carry && first.persist && sp.a === 0 && first.thing !== undefined ? carry.get(`${first.thing}#${first.call}`) : null;
      let pieces = [gname ? await solve(sp, sp.a, sp.b, shared.get(gname), -10, stay) : await solve(sp, sp.a, sp.b, undefined, undefined, stay)];
      if (pieces[0].cand.bad > 0.02) {
        const words = []; for (let k = sp.a + 1; k <= sp.b; k++) { const u = frames[k - 1].tags.get(sp.id), v = frames[k].tags.get(sp.id); if (u && v && u.s.replace(/[\d.,]+/g, "#") !== v.s.replace(/[\d.,]+/g, "#")) words.push(k); }
        const cuts = [...new Set(words)].filter((k) => k > sp.a && k <= sp.b).sort((x, y) => x - y);
        if (cuts.length) {
          for (let k = sp.a; k <= sp.b; k++) placed[k].pop();
          const edges = [sp.a, ...cuts, sp.b + 1];
          const split = [];
          for (let i = 0; i < edges.length - 1; i++) split.push(await solve(sp, edges[i], edges[i + 1] - 1, split[i - 1] && strip(split[i - 1].cand)));
          const worse = (ps) => ps.reduce((m, p) => m + p.cand.bad * (p.b - p.a + 1), 0);
          if (worse(split) < worse(pieces) * 0.5) pieces = split;
          else { for (let k = sp.a; k <= sp.b; k++) placed[k].pop(); pieces = [await solve(sp, sp.a, sp.b)]; }
        }
      }
      let e = sp.b / FPS, last = entry(sp.id, sp.b);
      for (let j = 1; j < 12; j++) {
        const t = sp.b / FPS + j / 120; if (t > fig.T) break;
        rec = []; g.save(); fig.draw(g, t); g.restore();
        const hit = rec.find((x) => x.id === sp.id); rec = null;
        if (!hit) break; e = t; last = hit;
      }
      const probe = (t) => { rec = []; g.save(); fig.draw(g, t); g.restore(); const hit = rec.find((x) => x.id === sp.id); rec = null; return hit; };
      const steps = [], moves = [];
      for (let k = sp.a + 1; k <= sp.b; k++) {
        const u = frames[k - 1].tags.get(sp.id), v = frames[k].tags.get(sp.id);
        if (!u || !v) { moves.push(0); continue; }
        const p = centre(u.at), q = centre(v.at); moves.push(Math.hypot(p[0] - q[0], p[1] - q[1]));
      }
      for (let k = sp.a + 1; k <= sp.b; k++) {
        const u = frames[k - 1].tags.get(sp.id), v = frames[k].tags.get(sp.id);
        if (!u || !v) continue;
        const words = u.s.replace(/[\d.,]+/g, "#") !== v.s.replace(/[\d.,]+/g, "#"), m = moves[k - sp.a - 1];
        if (!words && !(m > 12)) continue;
        if (!words) {
          const mid = probe((k - 0.5) / FPS);
          if (mid) {
            const half = (p, q) => Math.hypot(centre(p.at)[0] - centre(q.at)[0], centre(p.at)[1] - centre(q.at)[1]);
            const first = half(u, mid), second = half(mid, v);
            if (first > 0.25 * m && first < 0.75 * m && second > 0.25 * m && second < 0.75 * m) continue;
          }
        }
        let lo = (k - 1) / FPS, hi = k / FPS, before = u;
        for (let j = 0; j < 8; j++) {
          const mid = (lo + hi) / 2, h = probe(mid);
          const same = h && (words ? h.s === u.s : Math.hypot(centre(h.at)[0] - centre(u.at)[0], centre(h.at)[1] - centre(u.at)[1]) < m / 2);
          if (same) { lo = mid; before = h; } else hi = mid;
        }
        const after = probe(hi);
        if (!words && after && Math.hypot(centre(after.at)[0] - centre(before.at)[0], centre(after.at)[1] - centre(before.at)[1]) < Math.max(6, m / 3)) continue;
        const last = steps[steps.length - 1], span = (v) => (v.words ? 2 * FADE : FADE);
        let from = 1;
        if (last && hi < last.t + span(last)) { const q = (hi - last.t) / span(last); from = last.words ? clamp(2 * q - 1) : clamp(q); }
        steps.push({ t: hi, prev: before, words, from });
      }
      const from = stay && !sameCand(stay, pieces[0].cand) ? stay : null;
      plans.push({ id: sp.id, s: sp.a === 0 && entry(sp.id, 0).persist ? -FADE : sp.a / FPS, e, pieces: pieces.map((p) => ({ ...p, s: p.a / FPS, e: p.b / FPS })), last, steps, from });
    }

    const boxAt = (p, at) => p.cand.park || followBox(p.cand, at, p.bw, p.bh);
    const darker = (css, standing) => {
      const rgb = rgbOf(css);
      if (!rgb) return null;
      const [h, s, l] = toHsl(rgb);
      for (let k = 1; l - k * SHADE_STEP >= SHADE_FLOOR; k++) {
        const shade = fromHsl([h, s, l - k * SHADE_STEP]), lum = rel(...shade);
        if (standing(lum) >= MIN_CONTRAST) return { color: "#" + shade.map((v) => v.toString(16).padStart(2, "0")).join(""), lum };
      }
      return null;
    };
    const legibleFill = (id, p) => {
      const e = entry(id, p.b), box = boxAt(p, e.at), standing = (lum) => behind(frames[p.b].I, e, box, lum);
      if (standing(e.lum) >= MIN_CONTRAST) return null;
      const shade = darker(e.color, standing);
      if (shade) return shade;
      const dark = standing(INKL);
      return dark >= MIN_CONTRAST || dark >= standing(BGL) ? { color: INK, lum: INKL } : { color: BG, lum: BGL };
    };
    for (const pl of plans) for (const p of pl.pieces) p.fill = legibleFill(pl.id, p);
    const pointerOf = (e, box, cand) => (leads(cand) || boxDist(textRect(e, box, cand), e.at) > farOf(e) ? leaderEnds(box, e.at) : null);
    const drawTag = (g, e, box, cand, alpha, fill) => {
      if (alpha <= 0.001) return;
      lined(e, cand);
      g.save(); g.globalAlpha = alpha;
      const lead = pointerOf(e, box, cand);
      if (lead) {
        const [p, q] = lead;
        g.strokeStyle = MUTED; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
        g.fillStyle = MUTED; g.beginPath(); g.arc(q[0], q[1], 3, 0, 7); g.fill();
      }
      g.font = font(e.size, 600); g.textBaseline = "middle"; g.lineJoin = "round";
      const dir = cand.dir, align = alignOf(cand);
      const pad = padOf(e), x = align === "center" ? box.x + box.w / 2 : align === "left" ? box.x + pad : box.x + box.w - pad, y = box.y + box.h / 2;
      g.textAlign = align;
      if (e.chip) {
        const w = widthOf(e), left = align === "center" ? x - w / 2 : align === "left" ? x : x - w;
        g.beginPath(); g.roundRect(left - CHIP_MARGIN, y - e.size * 0.8, w + 2 * CHIP_MARGIN, e.size * 1.6, 8);
        g.fillStyle = "rgba(251,251,248,0.94)"; g.fill(); g.strokeStyle = "#c5c9d2"; g.lineWidth = 1.5; g.stroke();
      }
      const lines = linesOf(e), halo = !e.chip && !INSIDE[dir] && (fill ? fill.lum : e.lum) < BGL;
      lines.forEach((s, i) => {
        const ly = y + (i - (lines.length - 1) / 2) * e.size * LINE;
        if (halo) { g.strokeStyle = BG; g.lineWidth = 5; g.strokeText(s, x, ly); }
        g.fillStyle = fill ? fill.color : e.color; g.fillText(s, x, ly);
      });
      g.restore();
    };
    const paint = (g, t, now, settled) => {
      for (const pl of plans) {
        if (t < pl.s || t > pl.e + FADE) continue;
        const alpha = clamp((t - pl.s) / FADE) * (1 - clamp((t - pl.e) / FADE));
        if (alpha <= 0.001) continue;
        const e = settled ? now.get(pl.id) : (t <= pl.e && now.get(pl.id)) || pl.last;
        if (!e) continue;
        const i = pl.pieces.findIndex((p) => t < p.e + 1 / FPS), cur = pl.pieces[i < 0 ? pl.pieces.length - 1 : i];
        const box = boxAt(cur, e.at), prev = pl.pieces[pl.pieces.indexOf(cur) - 1];
        let ghost = null, u = 1;
        const far = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 2;
        if (prev && t < cur.s + FADE && (far(boxAt(prev, e.at), box) || leads(prev.cand) !== leads(cur.cand))) {
          u = clamp((t - cur.s) / FADE); ghost = [e, boxAt(prev, e.at), prev.cand, prev.fill];
        }
        const ev = pl.steps.findLast((v) => t >= v.t && t < v.t + (v.words ? 2 * FADE : FADE));
        if (ev) { u = clamp((t - ev.t) / (ev.words ? 2 * FADE : FADE)); ghost = [ev.prev, boxAt(cur, ev.prev.at), cur.cand, cur.fill]; }
        else if (pl.from && !ghost && t < Math.min(FADE, fig.T)) { u = clamp(t / Math.min(FADE, fig.T)); ghost = [e, pl.from.park || followBox(pl.from, e.at, cur.bw, cur.bh), pl.from, cur.fill]; }
        const seq = ev && ev.words;
        if (ghost) drawTag(g, ghost[0], ghost[1], ghost[2], alpha * (ev ? ev.from : 1) * (seq ? clamp(1 - 2 * u) : 1 - u), ghost[3]);
        drawTag(g, e, box, cur.cand, alpha * (seq ? clamp(2 * u - 1) : u), cur.fill);
      }
    };
    const onOf = (e, box, text, lead, gap) => ({
      ink: onInk(fig.T, text, INK_PAD),
      inkPointer: !!lead && crossesInk(fig.T, lead[0], lead[1], INK_PAD),
      part: onPart(fieldWithout(fig.T, true, PARTS_ONLY), box),
      partPointer: !!lead && partsBetween(e, fig.T, true, lead[0], lead[1]),
      far: !lead && gap > farOf(e),
      apart: !lead && gap <= farOf(e) && apart(e, fig.T, true, box, e.at, true),
    });
    const placedAt = new Map(), carryOut = new Map();
    for (const pl of plans) {
      if (pl.last.thing !== undefined) carryOut.set(`${pl.last.thing}#${pl.last.call}`, strip(pl.pieces[pl.pieces.length - 1].cand));
      const alpha = clamp((fig.T - pl.s) / FADE) * (1 - clamp((fig.T - pl.e) / FADE));
      if (alpha <= 0.001 || pl.last.thing === undefined) continue;
      const cur = pl.pieces[pl.pieces.length - 1];
      const box = boxAt(cur, pl.last.at);
      const text = textRect(pl.last, box, cur.cand), leader = pointerOf(pl.last, box, cur.cand), gap = boxDist(text, pl.last.at);
      placedAt.set(`${pl.last.thing}#${pl.last.call}`, { ...text, s: pl.last.s, target: { ...pl.last.at }, leader, gap, on: onOf(pl.last, box, text, leader, gap) });
    }
    Board.lap("tagsPlace", placing);
    return {
      T: fig.T,
      placed: placedAt,
      carry: carryOut,
      draw: (g, t, settled) => {
        live = []; fig.draw(g, t, settled); const now = new Map(live.map((e) => [e.id, e])); live = null;
        paint(g, t, now, settled);
        fig.over(g, t);
      },
    };
  };
  return { FPS, TAG_PX, label, tag, prepare };
})();
