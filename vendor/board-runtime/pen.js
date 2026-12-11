Board.pen = (() => {
  const W = 1280, H = 720;
  const TAG_MIN_PX = 26, TAG_ASK_MIN = 18, TEXT_MIN_PX = 18;
  const floor = { px: 11, zoom: 1, surface: 1, ox: 0, oy: 0, min: Infinity, small: Infinity };
  const audit = { on: false, list: [] };
  const RAW = Symbol("raw");
  const probe = new OffscreenCanvas(1, 1).getContext("2d");
  const CANVAS = Object.freeze({ width: W, height: H });
  const FAMILY = 'Inter, -apple-system, "Helvetica Neue", sans-serif';
  const font = (px, weight = 500) => `${weight} ${px}px ${FAMILY}`;
  const PX = /(\d*\.?\d+)px/;

  const normal = (value) => {
    probe.font = "10px sans-serif";
    probe.font = value;
    return probe.font;
  };
  const sizes = new Map();
  const sizeOf = (value) => {
    let size = sizes.get(value);
    if (size === undefined) {
      const found = PX.exec(normal(value));
      size = found ? Number(found[1]) : 10;
      if (sizes.size > 500) sizes.clear();
      sizes.set(value, size);
    }
    return size;
  };
  const atFloor = (value) => normal(value).replace(PX, (m, n) => `${Math.max(floor.px / floor.zoom, Number(n))}px`);
  const setFloor = (px) => { floor.px = Math.max(TEXT_MIN_PX, px); };
  const tagPx = () => Math.max(TAG_MIN_PX, floor.px);
  const noteTag = (asked) => {
    if (Board.run.mode === "live" && asked < TAG_ASK_MIN) floor.small = Math.min(floor.small, asked);
  };
  const setZoom = (z) => { floor.zoom = z; };
  const setSurface = (s, ox = 0, oy = 0) => { floor.surface = s; floor.ox = ox; floor.oy = oy; };

  const note = (g, a) => {
    if (Board.run.mode !== "live") return;
    const m = g.getTransform();
    const size = sizeOf(g.font) * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / floor.surface;
    floor.min = Math.min(floor.min, size);
    if (!audit.on || !a) return;
    const w = g.measureText(String(a[0]));
    const x0 = a[1] - w.actualBoundingBoxLeft, x1 = a[1] + w.actualBoundingBoxRight, y0 = a[2] - w.actualBoundingBoxAscent, y1 = a[2] + w.actualBoundingBoxDescent;
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([u, v]) => [(m.a * u + m.c * v + m.e - floor.ox) / floor.surface, (m.b * u + m.d * v + m.f - floor.oy) / floor.surface]);
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    audit.list.push({ thing: Board.run.thing, text: String(a[0]), size, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
  };

  const measure = (d) => {
    const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
    let i = 0, x = 0, y = 0, sx = 0, sy = 0, total = 0, cmd = "", ctrl = null;
    const num = () => Number(tokens[i++]);
    const to = (nx, ny) => { total += Math.hypot(nx - x, ny - y); x = nx; y = ny; };
    const along = (f, n) => {
      let lx = x, ly = y;
      for (let k = 1; k <= n; k++) { const p = f(k / n); total += Math.hypot(p[0] - lx, p[1] - ly); lx = p[0]; ly = p[1]; }
      x = lx; y = ly;
    };
    const arc = (x1, y1, rx, ry, deg, fa, fs, x2, y2) => {
      if (!rx || !ry || (x1 === x2 && y1 === y2)) return () => [x2, y2];
      const phi = deg * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
      const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = c * dx + s * dy, yp = -s * dx + c * dy;
      rx = Math.abs(rx); ry = Math.abs(ry);
      const lam = xp * xp / (rx * rx) + yp * yp / (ry * ry);
      if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
      const den = rx * rx * yp * yp + ry * ry * xp * xp;
      const k = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
      const cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
      const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
      const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      const th = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
      let dth = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
      if (!fs && dth > 0) dth -= 2 * Math.PI;
      if (fs && dth < 0) dth += 2 * Math.PI;
      return (u) => {
        const a = th + dth * u, ex = rx * Math.cos(a), ey = ry * Math.sin(a);
        return [c * ex - s * ey + cx, s * ex + c * ey + cy];
      };
    };
    while (i < tokens.length) {
      if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
      const rel = cmd === cmd.toLowerCase(), up = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
      let next = null;
      if (up === "M") { x = num() + ox; y = num() + oy; sx = x; sy = y; cmd = rel ? "l" : "L"; }
      else if (up === "L") to(num() + ox, num() + oy);
      else if (up === "H") to(num() + ox, y);
      else if (up === "V") to(x, num() + oy);
      else if (up === "Z") { to(sx, sy); cmd = ""; }
      else if (up === "C" || up === "S") {
        const p0 = [x, y];
        const a = up === "C" ? [num() + ox, num() + oy] : ctrl ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : p0;
        const b = [num() + ox, num() + oy], e = [num() + ox, num() + oy];
        along((u) => { const v = 1 - u; return [v ** 3 * p0[0] + 3 * v * v * u * a[0] + 3 * v * u * u * b[0] + u ** 3 * e[0], v ** 3 * p0[1] + 3 * v * v * u * a[1] + 3 * v * u * u * b[1] + u ** 3 * e[1]]; }, 16);
        next = b;
      } else if (up === "Q" || up === "T") {
        const p0 = [x, y];
        const q = up === "Q" ? [num() + ox, num() + oy] : ctrl ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : p0;
        const e = [num() + ox, num() + oy];
        along((u) => [(1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * q[0] + u * u * e[0], (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * q[1] + u * u * e[1]], 12);
        next = q;
      } else if (up === "A") {
        const rx = num(), ry = num(), rot = num(), fa = num(), fs = num(), ex = num() + ox, ey = num() + oy;
        along(arc(x, y, rx, ry, rot, fa, fs, ex, ey), 16);
      } else break;
      ctrl = next;
    }
    return total;
  };
  const lengths = new Map();
  const lengthOf = (d) => {
    let length = lengths.get(d);
    if (length === undefined) {
      length = measure(d);
      if (lengths.size > 4000) lengths.clear();
      lengths.set(d, length);
    }
    return length;
  };

  const TAU = 2 * Math.PI, r1 = (x) => Math.round(x * 10) / 10;
  const sweepOf = (a0, a1, ccw) => {
    let s = ccw ? a0 - a1 : a1 - a0;
    if (s >= TAU) s = TAU; else { s %= TAU; if (s < 0) s += TAU; }
    return ccw ? -s : s;
  };

  const textApi = (g) => ({
    fillText(...a) { if (Board.run.noText) return; note(g, a); g.fillText(...a); },
    strokeText(...a) { if (Board.run.noText) return; note(g, a); g.strokeText(...a); },
  });

  const recorderApi = (g, sink) => {
    let subs = [], cur = null, at = [0, 0];
    const to = (x, y) => { const m = g.getTransform(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; };
    const begin = (x, y) => { cur = [to(x, y)]; cur.closed = false; subs.push(cur); at = [x, y]; };
    const add = (x, y) => { if (!cur) begin(x, y); else { cur.push(to(x, y)); at = [x, y]; } };
    const curve = (n, f) => { for (let i = 1; i <= n; i++) { const p = f(i / n); add(p[0], p[1]); } };
    const arcSteps = (rx, ry, rot, a0, a1, ccw, x, y) => {
      const sw = sweepOf(a0, a1, ccw), n = Math.max(6, Math.ceil(Math.abs(sw) / 0.2));
      const pointAt = (a) => [x + rx * Math.cos(a) * Math.cos(rot) - ry * Math.sin(a) * Math.sin(rot), y + rx * Math.cos(a) * Math.sin(rot) + ry * Math.sin(a) * Math.cos(rot)];
      const first = pointAt(a0);
      if (cur) add(first[0], first[1]); else begin(first[0], first[1]);
      curve(n, (u) => pointAt(a0 + sw * u));
    };
    const flush = (op) => {
      for (const sub of subs) if (sub.length > 1) sink.push({ op, closed: sub.closed, pts: sub.map((p) => [r1(p[0]), r1(p[1])]) });
    };
    const rectPath = (x, y, w, h) => { begin(x, y); add(x + w, y); add(x + w, y + h); add(x, y + h); add(x, y); cur.closed = true; cur = null; };
    const alone = (draw, op) => { const keep = subs; subs = []; draw(); flush(op); subs = keep; };
    return {
      beginPath() { subs = []; cur = null; g.beginPath(); },
      moveTo(x, y) { begin(x, y); g.moveTo(x, y); },
      lineTo(x, y) { add(x, y); g.lineTo(x, y); },
      closePath() { if (cur) { cur.push(cur[0]); cur.closed = true; cur = null; } g.closePath(); },
      bezierCurveTo(a, b, c, e, x, y) {
        if (!cur) begin(a, b);
        const p0 = at;
        curve(14, (u) => { const v = 1 - u; return [v ** 3 * p0[0] + 3 * v * v * u * a + 3 * v * u * u * c + u ** 3 * x, v ** 3 * p0[1] + 3 * v * v * u * b + 3 * v * u * u * e + u ** 3 * y]; });
        g.bezierCurveTo(a, b, c, e, x, y);
      },
      quadraticCurveTo(a, b, x, y) {
        if (!cur) begin(a, b);
        const p0 = at;
        curve(10, (u) => [(1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * a + u * u * x, (1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * b + u * u * y]);
        g.quadraticCurveTo(a, b, x, y);
      },
      arc(x, y, r, a0, a1, ccw = false) { arcSteps(r, r, 0, a0, a1, ccw, x, y); g.arc(x, y, r, a0, a1, ccw); },
      ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) { arcSteps(rx, ry, rot, a0, a1, ccw, x, y); g.ellipse(x, y, rx, ry, rot, a0, a1, ccw); },
      arcTo(x1, y1, x2, y2, r) { add(x1, y1); add(x2, y2); g.arcTo(x1, y1, x2, y2, r); },
      rect(x, y, w, h) { rectPath(x, y, w, h); g.rect(x, y, w, h); },
      roundRect(x, y, w, h, r) { rectPath(x, y, w, h); g.roundRect(x, y, w, h, r); },
      stroke(...a) { if (!a.length) flush("stroke"); g.stroke(...a); },
      fill(...a) { if (typeof a[0] !== "object") flush("fill"); g.fill(...a); },
      strokeRect(x, y, w, h) { alone(() => rectPath(x, y, w, h), "stroke"); g.strokeRect(x, y, w, h); },
      fillRect(x, y, w, h) { alone(() => rectPath(x, y, w, h), "fill"); g.fillRect(x, y, w, h); },
    };
  };

  const penApi = (g, share) => {
    let d = "", item = -1, n = -1;
    const pt = (x, y) => { d += (d ? "L" : "M") + r1(x) + " " + r1(y); };
    const itemOf = () => (item < 0 ? (item = ++n) : item);
    const arcPath = (x, y, rx, ry, rot, a0, a1, ccw) => {
      const sw = sweepOf(a0, a1, ccw), k = Math.max(1, Math.ceil(Math.abs(sw) / (Math.PI * 0.99)));
      const at = (a) => [x + rx * Math.cos(a) * Math.cos(rot) - ry * Math.sin(a) * Math.sin(rot), y + rx * Math.cos(a) * Math.sin(rot) + ry * Math.sin(a) * Math.cos(rot)];
      pt(...at(a0));
      for (let i = 1; i <= k; i++) { const e = at(a0 + sw * i / k); d += `A${r1(rx)} ${r1(ry)} ${r1(rot * 180 / Math.PI)} 0 ${sw < 0 ? 0 : 1} ${r1(e[0])} ${r1(e[1])}`; }
    };
    const alpha = (s, f) => { const a = g.globalAlpha; g.globalAlpha = a * s; f(); g.globalAlpha = a; };
    const api = {
      beginPath() { d = ""; item = -1; g.beginPath(); },
      moveTo(x, y) { d += "M" + r1(x) + " " + r1(y); g.moveTo(x, y); },
      lineTo(x, y) { pt(x, y); g.lineTo(x, y); },
      closePath() { if (d) d += "Z"; g.closePath(); },
      bezierCurveTo(a, b, c, e, x, y) { if (!d) pt(a, b); d += `C${r1(a)} ${r1(b)} ${r1(c)} ${r1(e)} ${r1(x)} ${r1(y)}`; g.bezierCurveTo(a, b, c, e, x, y); },
      quadraticCurveTo(a, b, x, y) { if (!d) pt(a, b); d += `Q${r1(a)} ${r1(b)} ${r1(x)} ${r1(y)}`; g.quadraticCurveTo(a, b, x, y); },
      arc(x, y, r, a0, a1, ccw = false) { arcPath(x, y, r, r, 0, a0, a1, ccw); g.arc(x, y, r, a0, a1, ccw); },
      ellipse(x, y, rx, ry, rot, a0, a1, ccw = false) { arcPath(x, y, rx, ry, rot, a0, a1, ccw); g.ellipse(x, y, rx, ry, rot, a0, a1, ccw); },
      arcTo(x1, y1, x2, y2, r) { pt(x1, y1); g.arcTo(x1, y1, x2, y2, r); },
      rect(x, y, w, h) { d += `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}Z`; g.rect(x, y, w, h); },
      roundRect(x, y, w, h, r) { d += `M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}Z`; g.roundRect(x, y, w, h, r); },
      stroke(path) {
        const s = share(itemOf());
        if (s <= 0) return;
        if (path || s >= 1 || !d) { alpha(path ? s : 1, () => (path ? g.stroke(path) : g.stroke())); return; }
        const L = lengthOf(d), dash = g.getLineDash();
        g.setLineDash([L * s, L + 1]); g.stroke(new Path2D(d)); g.setLineDash(dash);
      },
      fill(...a) { const s = share(itemOf()); if (s > 0) alpha(Math.min(1, Math.max(0, 2 * s - 0.6)), () => g.fill(...a)); },
      fillRect(...a) { const s = share(++n); if (s > 0) alpha(s, () => g.fillRect(...a)); },
      strokeRect(x, y, w, h) { api.beginPath(); api.rect(x, y, w, h); api.stroke(); g.beginPath(); d = ""; item = -1; },
      fillText(...a) { const s = share(++n); if (s > 0 && !Board.run.noText) alpha(s, () => { note(g, a); g.fillText(...a); }); },
      strokeText(...a) { const s = share(++n); if (s > 0 && !Board.run.noText) alpha(s, () => { note(g, a); g.strokeText(...a); }); },
      strokeShape(p, L) {
        const s = share(++n);
        if (s <= 0) return;
        if (s >= 1) { g.stroke(p); return; }
        const dash = g.getLineDash(); g.setLineDash([L * s, L + 1]); g.stroke(p); g.setLineDash(dash);
      },
      fillShape(p, rule) { const s = share(++n); if (s > 0) alpha(Math.min(1, Math.max(0, 2 * s - 0.6)), () => g.fill(p, rule)); },
      drawImage(...a) { const s = share(++n); if (s > 0) alpha(s, () => g.drawImage(...a)); },
    };
    return api;
  };

  const frame = (g) => {
    const base = g.getTransform();
    return {
      resetTransform: () => g.setTransform(base),
      setTransform: (a, ...rest) => g.setTransform(a === undefined ? base : base.multiply(typeof a === "object" ? DOMMatrix.fromMatrix(a) : new DOMMatrix([a, ...rest]))),
      getTransform: () => {
        const now = g.getTransform();
        return ["a", "b", "c", "d", "e", "f"].every((k) => now[k] === base[k]) ? new DOMMatrix() : base.inverse().multiply(now);
      },
    };
  };

  const tool = (g, share, sink = null) => {
    const api = Object.assign(share ? penApi(g, share) : sink ? { ...textApi(g), ...recorderApi(g, sink) } : textApi(g), frame(g));
    return new Proxy(g, {
      get: (o, k) => (k === RAW ? o : k in api ? api[k] : k === "canvas" ? CANVAS : typeof o[k] === "function" ? o[k].bind(o) : o[k]),
      set: (o, k, v) => { o[k] = k === "font" ? atFloor(v) : v; return true; },
    });
  };

  const counter = () => {
    let count = 0;
    return { share: (i) => { count = Math.max(count, i + 1); return 1; }, get count() { return count; } };
  };

  const timing = (count, T) => {
    const R = Math.max(1, Math.min(3, 0.6 * T)), each = Math.min(0.7, R), gap = count > 1 ? (R - each) / (count - 1) : 0;
    return (t) => (i) => (t >= T ? 1 : Math.max(0, Math.min(1, (t - i * gap) / each)));
  };

  const raw = (g) => g[RAW] || g;

  return { floor, audit, font, atFloor, setFloor, tagPx, noteTag, setZoom, setSurface, lengthOf, raw, tool, counter, timing };
})();
