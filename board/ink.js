Board.ink = (() => {
  const WIDTH = 4.5, COLOR = "#1d2330", STEP = 2, REPORT_MAX = 14, MAX_POINTS = 2000;
  const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : 0);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mix = (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
  const round2 = (p) => [r1(p[0]), r1(p[1])];
  const clamp01 = (u) => Math.max(0, Math.min(1, Number.isFinite(u) ? u : 0));

  const clean = (raw) => {
    const out = [];
    for (const p of (raw || []).slice(0, MAX_POINTS)) {
      const q = [Number(p[0]), Number(p[1])];
      if (Number.isFinite(q[0]) && Number.isFinite(q[1]) && (!out.length || dist(out[out.length - 1], q) >= 0.8)) out.push(q);
    }
    return out;
  };

  const resample = (pts, step) => {
    if (pts.length < 2) return pts.slice();
    const out = [pts[0]];
    let need = step;
    for (let i = 1; i < pts.length; i++) {
      let a = pts[i - 1];
      const b = pts[i];
      let seg = dist(a, b);
      while (seg >= need) {
        a = mix(a, b, need / seg);
        out.push(a);
        seg -= need;
        need = step;
      }
      need -= seg;
    }
    const last = pts[pts.length - 1];
    if (dist(out[out.length - 1], last) > step * 0.35) out.push(last); else out[out.length - 1] = last;
    return out;
  };

  const smooth = (pts, passes = 3) => {
    let cur = pts;
    for (let k = 0; k < passes && cur.length >= 5; k++) {
      const prev = cur;
      cur = prev.map((p, i) => (i === 0 || i === prev.length - 1 ? p : [(prev[i - 1][0] + 2 * p[0] + prev[i + 1][0]) / 4, (prev[i - 1][1] + 2 * p[1] + prev[i + 1][1]) / 4]));
    }
    return cur;
  };

  const dense = (raw) => smooth(resample(clean(raw), STEP));

  const cumulative = (d) => {
    const cum = [0];
    for (let i = 1; i < d.length; i++) cum.push(cum[i - 1] + dist(d[i - 1], d[i]));
    return cum;
  };

  const boundsOf = (d) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of d) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return d.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
  };

  const shoelace = (d) => {
    let a = 0;
    for (let i = 0; i < d.length; i++) { const p = d[i], q = d[(i + 1) % d.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return a / 2;
  };

  const centroid = (d) => {
    const a = shoelace(d);
    if (Math.abs(a) < 1e-6) return [d.reduce((s, p) => s + p[0], 0) / d.length, d.reduce((s, p) => s + p[1], 0) / d.length];
    let cx = 0, cy = 0;
    for (let i = 0; i < d.length; i++) { const p = d[i], q = d[(i + 1) % d.length], k = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
    return [cx / (6 * a), cy / (6 * a)];
  };

  const lineDist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    return L < 1e-9 ? dist(p, a) : Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L;
  };

  const simplifyIdx = (d, i0, i1, eps, keep) => {
    let far = -1, worst = eps;
    for (let i = i0 + 1; i < i1; i++) { const e = lineDist(d[i], d[i0], d[i1]); if (e > worst) { worst = e; far = i; } }
    if (far < 0) return;
    simplifyIdx(d, i0, far, eps, keep);
    keep.add(far);
    simplifyIdx(d, far, i1, eps, keep);
  };
  const simplify = (d, eps) => {
    if (d.length < 3) return d.slice();
    const keep = new Set([0, d.length - 1]);
    simplifyIdx(d, 0, d.length - 1, eps, keep);
    return [...keep].sort((a, b) => a - b).map((i) => d[i]);
  };

  const turnAt = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) * 180 / Math.PI;
  };

  const pruneCorners = (verts, cyclic, floorDeg) => {
    const v = verts.slice();
    for (;;) {
      let worst = -1, least = floorDeg;
      const lo = cyclic ? 0 : 1, hi = cyclic ? v.length : v.length - 1;
      for (let i = lo; i < hi; i++) {
        const t = turnAt(v[(i - 1 + v.length) % v.length], v[i], v[(i + 1) % v.length]);
        if (t < least) { least = t; worst = i; }
      }
      if (worst < 0 || v.length <= (cyclic ? 3 : 2)) return v;
      v.splice(worst, 1);
    }
  };

  const circleFit = (d) => {
    const n = d.length;
    const mx = d.reduce((s, p) => s + p[0], 0) / n, my = d.reduce((s, p) => s + p[1], 0) / n;
    let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
    for (const p of d) {
      const u = p[0] - mx, v = p[1] - my;
      suu += u * u; suv += u * v; svv += v * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
    }
    const det = suu * svv - suv * suv;
    if (Math.abs(det) < 1e-9) return null;
    const b1 = 0.5 * (suuu + suvv), b2 = 0.5 * (svvv + svuu);
    const uc = (b1 * svv - b2 * suv) / det, vc = (suu * b2 - suv * b1) / det;
    const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
    const c = [mx + uc, my + vc];
    const rms = Math.sqrt(d.reduce((s, p) => s + (dist(p, c) - r) ** 2, 0) / n);
    return { c, r, rms: rms / r };
  };

  const ellipseResidual = (d, box) => {
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2, a = box.w / 2, b = box.h / 2;
    if (a < 1 || b < 1) return Infinity;
    return Math.sqrt(d.reduce((s, p) => s + (Math.hypot((p[0] - cx) / a, (p[1] - cy) / b) - 1) ** 2, 0) / d.length);
  };

  const lineFit = (d) => {
    const n = d.length;
    const mx = d.reduce((s, p) => s + p[0], 0) / n, my = d.reduce((s, p) => s + p[1], 0) / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of d) { const u = p[0] - mx, v = p[1] - my; sxx += u * u; sxy += u * v; syy += v * v; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const ux = Math.cos(ang), uy = Math.sin(ang);
    let dev = 0;
    for (const p of d) dev = Math.max(dev, Math.abs(-(p[0] - mx) * uy + (p[1] - my) * ux));
    const along = (p) => (p[0] - mx) * ux + (p[1] - my) * uy;
    const head = along(d[0]) <= along(d[n - 1]) ? 1 : -1;
    return { m: [mx, my], u: [ux * head, uy * head], dev, project: (p) => { const s = along(p); return [mx + ux * s, my + uy * s]; } };
  };

  const bearing = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);

  const classify = (d, cum, box) => {
    const len = cum[cum.length - 1];
    const diag = Math.hypot(box.w, box.h);
    const first = d[0], last = d[d.length - 1];
    if (d.length < 2 || len < 14 || diag < 10) return { kind: "dot", closed: false, fit: { c: [box.x + box.w / 2, box.y + box.h / 2] } };
    const gap = dist(first, last), area = Math.abs(shoelace(d));
    const closed = len > 50 && gap <= Math.max(0.14 * len, 10) && area > 0.02 * len * len;
    const aspect = Math.min(box.w, box.h) / Math.max(box.w, box.h);
    if (closed) {
      const circle = circleFit(d);
      if (circle && circle.rms < 0.075 && aspect > 0.78) return { kind: "circle", closed, fit: { c: circle.c, r: circle.r } };
      if (aspect < 0.95 && ellipseResidual(d, box) < 0.08) return { kind: "ellipse", closed, fit: { c: [box.x + box.w / 2, box.y + box.h / 2], rx: box.w / 2, ry: box.h / 2 } };
      let verts = simplify(d, Math.max(4, 0.045 * diag));
      if (dist(verts[0], verts[verts.length - 1]) < 0.12 * diag) verts.pop();
      verts = pruneCorners(verts, true, 28);
      const n = verts.length;
      if (n >= 3 && n <= 5) {
        const turns = verts.map((v, i) => turnAt(verts[(i - 1 + n) % n], v, verts[(i + 1) % n]));
        if (Math.min(...turns) >= 28) {
          if (n === 3) return { kind: "triangle", closed, fit: { corners: verts } };
          if (n === 4) {
            const square = turns.every((t) => Math.abs(t - 90) < 22);
            return { kind: square ? "rect" : "quad", closed, fit: { corners: verts } };
          }
          return { kind: "polygon", closed, fit: { corners: verts } };
        }
      }
      return { kind: "loop", closed, fit: { c: centroid(d), area: Math.abs(shoelace(d)) } };
    }
    const line = lineFit(d);
    if (line.dev <= Math.max(3, 0.03 * len)) {
      const a = line.project(first), b = line.project(last);
      return { kind: "line", closed, fit: { a, b, angle: bearing(a, b), length: dist(a, b) } };
    }
    let corners = simplify(d, Math.max(4, 0.04 * len));
    corners = pruneCorners(corners, false, 32);
    if (corners.length >= 3 && corners.length <= 6) {
      const turns = corners.slice(1, -1).map((v, i) => turnAt(corners[i], v, corners[i + 2]));
      if (Math.max(...turns) >= 40) return { kind: "polyline", closed, fit: { corners } };
    }
    const chord = dist(first, last);
    let sag = 0, side = 1;
    for (const p of d) { const s = (p[0] - first[0]) * (last[1] - first[1]) - (p[1] - first[1]) * (last[0] - first[0]); const e = chord ? Math.abs(s) / chord : 0; if (e > sag) { sag = e; side = -(Math.sign(s) || 1); } }
    return { kind: "curve", closed, fit: { a: first, b: last, angle: bearing(first, last), chord, sag: side * sag } };
  };

  const fitOut = (fit) => {
    const out = {};
    for (const [k, v] of Object.entries(fit)) {
      out[k] = Array.isArray(v) ? (Array.isArray(v[0]) ? v.map(round2) : round2(v)) : k === "angle" ? Math.round(v * 1000) / 1000 : r1(v);
    }
    return out;
  };

  const reportPts = (d, diag) => {
    let eps = Math.max(2, 0.01 * diag), pts = simplify(d, eps);
    while (pts.length > REPORT_MAX) { eps *= 1.3; pts = simplify(d, eps); }
    return pts.map(round2);
  };

  const bind = (spec) => {
    const d = dense(spec.pts);
    const cum = cumulative(d);
    const len = cum[cum.length - 1] || 0;
    const box = boundsOf(d);
    const shape = classify(d, cum, box);
    const closed = shape.closed;
    const centre = shape.fit.c && (shape.kind === "loop" || shape.kind === "circle") ? shape.fit.c : closed && d.length > 2 ? centroid(d) : [box.x + box.w / 2, box.y + box.h / 2];
    const start = d[0] || [0, 0], end = d[d.length - 1] || [0, 0];

    const locate = (target) => {
      let lo = 0, hi = d.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= target) lo = mid; else hi = mid; }
      return lo;
    };
    const at = (u) => {
      if (d.length < 2) return start.slice();
      const target = clamp01(u) * len, i = locate(target), seg = cum[i + 1] - cum[i];
      return seg > 0 ? mix(d[i], d[i + 1], (target - cum[i]) / seg) : d[i].slice();
    };
    const angle = (u) => {
      const e = Math.min(0.5, 12 / Math.max(len, 1)), a = at(Math.max(0, clamp01(u) - e)), b = at(Math.min(1, clamp01(u) + e));
      return bearing(a, b);
    };
    const offset = (u, away) => {
      const p = at(u), a = angle(u);
      return [p[0] - away * Math.sin(a), p[1] + away * Math.cos(a)];
    };
    const near = (p) => {
      let best = { u: 0, p: start.slice(), d: dist(p, start) };
      for (let i = 0; i + 1 < d.length; i++) {
        const a = d[i], b = d[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
        const q = [a[0] + dx * t, a[1] + dy * t], e = dist(p, q);
        if (e < best.d) best = { u: len > 0 ? (cum[i] + t * Math.sqrt(L2)) / len : 0, p: q, d: e };
      }
      return best;
    };
    const contains = (p) => {
      if (!closed || d.length < 3) return false;
      let inside = false;
      for (let i = 0, j = d.length - 1; i < d.length; j = i++) {
        if ((d[i][1] > p[1]) !== (d[j][1] > p[1]) && p[0] < ((d[j][0] - d[i][0]) * (p[1] - d[i][1])) / (d[j][1] - d[i][1]) + d[i][0]) inside = !inside;
      }
      return inside;
    };
    const meet = (poly) => {
      const pts = (Array.isArray(poly) ? poly : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
      for (let i = 0; i + 1 < d.length; i++) {
        const a = d[i], r = [d[i + 1][0] - a[0], d[i + 1][1] - a[1]];
        for (let j = 1; j < pts.length; j++) {
          const c = pts[j - 1], q = [pts[j][0] - c[0], pts[j][1] - c[1]], den = r[0] * q[1] - r[1] * q[0];
          if (Math.abs(den) < 1e-9) continue;
          const t = ((c[0] - a[0]) * q[1] - (c[1] - a[1]) * q[0]) / den, w = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
          if (t >= 0 && t <= 1 && w >= 0 && w <= 1) return { p: [r1(a[0] + r[0] * t), r1(a[1] + r[1] * t)], u: len > 0 ? (cum[i] + t * Math.sqrt(r[0] * r[0] + r[1] * r[1])) / len : 0 };
        }
      }
      return null;
    };
    const path = (g, u0 = 0, u1 = 1, away = 0) => {
      const a = clamp01(u0), b = clamp01(u1), n = Math.max(2, Math.ceil(Math.abs(b - a) * len / 6));
      for (let k = 0; k <= n; k++) {
        const p = away ? offset(a + (b - a) * k / n, away) : at(a + (b - a) * k / n);
        if (k === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]);
      }
    };

    const entry = {
      id: Board.caps.text(spec.id, "name"), before: spec.before | 0, kind: shape.kind, closed,
      box: { x: r1(box.x), y: r1(box.y), w: r1(box.w), h: r1(box.h) },
      start: round2(start), end: round2(end), centre: round2(centre), len: r1(len),
      fit: fitOut(shape.fit), pts: reportPts(d, Math.hypot(box.w, box.h)),
    };
    const api = Object.freeze({
      id: entry.id, kind: entry.kind, closed, len,
      box: Object.freeze({ ...entry.box }), start, end, centre,
      fit: Object.freeze(shape.fit), at, angle, offset, near, contains, meet, path,
    });
    return { id: entry.id, before: entry.before, dense: d, grid: gridOf(d), api, entry };
  };

  const CELL = 16, SHIFT = 8192, SPAN = 32768;
  const cellKey = (cx, cy) => (cx + SHIFT) * SPAN + (cy + SHIFT);
  const gridOf = (d) => {
    const cells = new Map();
    const put = (cx, cy, i) => {
      const key = cellKey(cx, cy), list = cells.get(key);
      if (list) list.push(i); else cells.set(key, [i]);
    };
    for (let i = 0; i < d.length; i++) {
      const a = i ? d[i - 1] : d[i], b = d[i];
      const x0 = Math.floor(Math.min(a[0], b[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0]) / CELL);
      const y0 = Math.floor(Math.min(a[1], b[1]) / CELL), y1 = Math.floor(Math.max(a[1], b[1]) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) put(cx, cy, i);
    }
    return cells;
  };
  const near = (b, x0, y0, x1, y1, test) => {
    const cx1 = Math.floor(x1 / CELL), cy1 = Math.floor(y1 / CELL);
    for (let cx = Math.floor(x0 / CELL); cx <= cx1; cx++) {
      for (let cy = Math.floor(y0 / CELL); cy <= cy1; cy++) {
        const list = b.grid.get(cellKey(cx, cy));
        if (list) for (const i of list) if (test(i)) return true;
      }
    }
    return false;
  };

  const paint = (g, bound) => {
    g.save();
    g.strokeStyle = COLOR;
    g.fillStyle = COLOR;
    g.lineWidth = WIDTH;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const b of bound) {
      const d = b.dense;
      if (!d.length) continue;
      if (d.length === 1) { g.beginPath(); g.arc(d[0][0], d[0][1], WIDTH / 2, 0, 7); g.fill(); continue; }
      g.beginPath();
      g.moveTo(d[0][0], d[0][1]);
      for (let i = 1; i < d.length; i++) g.lineTo(d[i][0], d[i][1]);
      g.stroke();
    }
    g.restore();
  };

  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const crossing = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  const gapToSegment = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const segGap = (p, q, a, b) => Math.min(gapToSegment(p, a, b), gapToSegment(q, a, b), gapToSegment(a, p, q), gapToSegment(b, p, q));
  const hitsSegment = (list, p, q, pad = 6, spared = null) => {
    const x0 = Math.min(p[0], q[0]) - pad, x1 = Math.max(p[0], q[0]) + pad, y0 = Math.min(p[1], q[1]) - pad, y1 = Math.max(p[1], q[1]) + pad;
    for (const b of list) {
      const d = b.dense;
      if (near(b, x0, y0, x1, y1, (i) => i > 0 && (crossing(p, q, d[i - 1], d[i]) || segGap(p, q, d[i - 1], d[i]) < pad)) && !(spared && spared(b))) return true;
    }
    return false;
  };
  const clipped = (a, b, x0, y0, x1, y1) => {
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    for (const [k, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (k === 0) { if (q < 0) return false; continue; }
      const r = q / k;
      if (k < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return true;
  };
  const hitsBox = (list, box, pad = 2) => {
    const x0 = box.x - pad, y0 = box.y - pad, x1 = box.x + box.w + pad, y1 = box.y + box.h + pad;
    for (const b of list) {
      const d = b.dense;
      if (near(b, x0, y0, x1, y1, (i) => (d[i][0] >= x0 && d[i][0] <= x1 && d[i][1] >= y0 && d[i][1] <= y1) || (i > 0 && clipped(d[i - 1], d[i], x0, y0, x1, y1)))) return true;
    }
    return false;
  };
  const apiOf = (list) => {
    const out = list.map((b) => b.api);
    Object.defineProperty(out, "nearest", {
      value: (p) => {
        let best = null;
        for (const stroke of out) { const hit = stroke.near(p); if (!best || hit.d < best.d) best = { stroke, ...hit }; }
        return best;
      },
    });
    return Object.freeze(out);
  };

  return { WIDTH, COLOR, bind, paint, apiOf, hitsSegment, hitsBox };
})();
