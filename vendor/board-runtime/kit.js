Board.kit = (() => {
  const { run, math, tags, assets, scene3d, caps, ink } = Board;
  const ICON_SIDE = { s: 32, m: 56, l: 96 };
  const TAG_PAD = 40;
  const STROKE_WIDTH = 8.33;

  const newRecord = () => ({ assets: new Map(), icons: 0, images: 0, labels: [], parts: [], misses: [], pictureMisses: [], partMisses: [], iconMisses: [], view3d: null, views: [], cutTags: 0, noWebgl: false });

  const mapper = (g) => {
    const m = g.getTransform();
    return (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
  };
  const asBox = (target) => {
    if (Array.isArray(target)) return { x: target[0], y: target[1], w: 0, h: 0 };
    const t = target.ink || target;
    return { x: t.x, y: t.y, w: t.w || 0, h: t.h || 0 };
  };
  const pad = (b, n) => ({ x: b.x - n, y: b.y - n, w: b.w + 2 * n, h: b.h + 2 * n });

  const tag = (g, text, target, opts) => {
    run.call = run.calls++;
    if (run.call >= caps.LIMIT.labels) {
      if (run.mode === "record") run.rec.cutTags++;
      return;
    }
    const a = asBox(target);
    if (run.mode === "record") {
      if (!(opts && opts.hide)) run.rec.labels.push({ text: String(text), at: mapper(g)(a.x + a.w / 2, a.y + a.h / 2) });
      return;
    }
    if (run.mode === "measure") {
      if (run.measure && !(opts && opts.hide)) run.measure.push(pad(a, TAG_PAD));
      return;
    }
    if (run.mode !== "live" || run.quiet || (opts && opts.hide)) return;
    if (opts && opts.size) Board.pen.noteTag(opts.size);
    const flagged = { ...opts, persist: run.persist };
    const d = run.shift || [0, 0];
    if (run.home) return tags.tag(g, text, { x: a.x + d[0], y: a.y + d[1], w: a.w, h: a.h }, flagged);
    if (run.panning) return;
    const { cam } = run, z = cam.z;
    const x = (a.x + d[0] - cam.cx) * z + 640, y = (a.y + d[1] - cam.cy) * z + 366, w = a.w * z, h = a.h * z;
    if (x + w / 2 < 0 || x + w / 2 > 1280 || y + h / 2 < 90 || y + h / 2 > 656) return;
    tags.tag(g, text, { x, y, w, h }, { ...flagged, size: (opts && opts.size || tags.TAG_PX) * Math.min(1, z / run.homeZ) });
  };

  const poly = (g, pts) => {
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    pts.slice(1).forEach((p) => g.lineTo(p[0], p[1]));
    g.closePath();
  };
  const head = (g, x, y, ang, s) => {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - s * Math.cos(ang - 0.45), y - s * Math.sin(ang - 0.45));
    g.lineTo(x - s * Math.cos(ang + 0.45), y - s * Math.sin(ang + 0.45));
    g.closePath();
    g.fill();
  };

  const miss = (found) => {
    if (run.mode === "record") { run.rec.misses.push(found.miss); return; }
    throw new assets.AssetError(found.miss.message);
  };

  const INK_SCAN = 96, INK_ALPHA = 24;
  const inkBounds = new Map();
  const paintIcon = (g, data, box, color) => {
    const s = box.w / data.box[2];
    const m = new DOMMatrix().translate(box.x, box.y).scale(s).translate(-data.box[0], -data.box[1]);
    const filled = data.style !== "stroke";
    const rule = data.style === "evenodd" ? "evenodd" : "nonzero";
    g.save();
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = STROKE_WIDTH * s;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const { path, length } of data.paths) {
      const placed = new Path2D();
      placed.addPath(path, m);
      if (filled) { if (g.fillShape) g.fillShape(placed, rule); else g.fill(placed, rule); }
      else if (g.strokeShape) g.strokeShape(placed, length * s);
      else g.stroke(placed);
    }
    g.restore();
  };
  const inkOf = (item, data) => {
    if (inkBounds.has(item.id)) return inkBounds.get(item.id);
    const scan = new OffscreenCanvas(INK_SCAN, INK_SCAN).getContext("2d", { willReadFrequently: true });
    paintIcon(scan, data, { x: 0, y: 0, w: INK_SCAN, h: INK_SCAN }, "#000");
    const px = scan.getImageData(0, 0, INK_SCAN, INK_SCAN).data;
    let x0 = INK_SCAN, y0 = INK_SCAN, x1 = -1, y1 = -1;
    for (let y = 0; y < INK_SCAN; y++) for (let x = 0; x < INK_SCAN; x++) if (px[(y * INK_SCAN + x) * 4 + 3] > INK_ALPHA) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const out = x1 < 0 ? { x0: 0, y0: 0, x1: 1, y1: 1 } : { x0: x0 / INK_SCAN, y0: y0 / INK_SCAN, x1: (x1 + 1) / INK_SCAN, y1: (y1 + 1) / INK_SCAN };
    inkBounds.set(item.id, out);
    return out;
  };

  const ICON_PLACEHOLDER = { ink: "#8a93a6", line: 3, round: 0.18 };

  const iconPlaceholder = (g, words, box) => {
    const { x, y, w, h } = box, r = w * ICON_PLACEHOLDER.round, side = w - 2 * r;
    if (run.mode !== "record") {
      const frame = new Path2D(`M${x + r} ${y}h${side}a${r} ${r} 0 0 1 ${r} ${r}v${side}a${r} ${r} 0 0 1 ${-r} ${r}h${-side}a${r} ${r} 0 0 1 ${-r} ${-r}v${-side}a${r} ${r} 0 0 1 ${r} ${-r}z`);
      g.save();
      g.strokeStyle = ICON_PLACEHOLDER.ink;
      g.lineWidth = ICON_PLACEHOLDER.line;
      g.lineJoin = "round";
      if (g.strokeShape) g.strokeShape(frame, 4 * side + 2 * Math.PI * r); else g.stroke(frame);
      g.restore();
    }
    tag(g, String(words).slice(0, 60), box, { color: ICON_PLACEHOLDER.ink });
    return box;
  };

  const noteIcon = (words, found) => {
    if (run.mode !== "record") return;
    const from = String(words);
    if (run.rec.iconMisses.some((m) => m.from === from)) return;
    run.rec.iconMisses.push({ from, match: found.item ? found.item.name : null, near: found.miss ? found.miss.near : [] });
  };

  const icon = (g, words, cx, cy, size = "m", color = "#1d2330") => {
    const side = ICON_SIDE[size] || Number(size) || ICON_SIDE.m;
    const box = { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
    if (g == null) return box;
    const found = assets.find("icon", words);
    if (found.miss || found.from !== undefined) noteIcon(words, found);
    if (found.miss) return iconPlaceholder(g, words, box);
    if (run.mode === "record") {
      run.rec.assets.set(found.item.id, found.item);
      run.rec.icons++;
      return box;
    }
    const data = assets.file(found.item);
    paintIcon(g, data, box, color);
    const ink = inkOf(found.item, data);
    Object.defineProperty(box, "ink", { value: { x: box.x + ink.x0 * side, y: box.y + ink.y0 * side, w: (ink.x1 - ink.x0) * side, h: (ink.y1 - ink.y0) * side } });
    return box;
  };

  const image = (g, name, cx, cy, h) => put(g, assets.find("image", name), name, cx, cy, h);

  const PLACEHOLDER = { ratio: 4 / 3, ink: "#8a93a6", line: 3 };

  const placeholder = (g, what, cx, cy, h) => {
    const w = h * PLACEHOLDER.ratio, x0 = cx - w / 2, y0 = cy - h / 2;
    const box = { x: x0, y: y0, w, h, at: () => [cx, cy] };
    if (g == null) return box;
    if (run.mode === "record") run.rec.pictureMisses.push(String(what));
    else {
      const frame = new Path2D(`M${x0} ${y0}h${w}v${h}h${-w}z`);
      g.save();
      g.strokeStyle = PLACEHOLDER.ink;
      g.lineWidth = PLACEHOLDER.line;
      g.lineJoin = "round";
      if (g.strokeShape) g.strokeShape(frame, 2 * (w + h)); else g.stroke(frame);
      g.restore();
    }
    tag(g, `picture missing: ${String(what).slice(0, 60)}`, [cx, cy], { color: PLACEHOLDER.ink });
    return box;
  };

  const picture = (g, what, parts, cx, cy, h) => {
    const name = assets.webName(what);
    const found = assets.find("image", name, Array.isArray(parts) ? parts.map(String) : []);
    if (found.miss && (run.mode !== "record" || assets.gone(name))) return placeholder(g, what, cx, cy, h);
    if (found.miss) found.miss.message = `no picture "${what}"`;
    return put(g, found, what, cx, cy, h);
  };

  const put = (g, found, name, cx, cy, h) => {
    if (found.miss) {
      miss(found);
      return { x: cx, y: cy, w: 0, h: 0, at: () => [cx, cy] };
    }
    const item = found.item, parts = item.parts || [];
    const w = h * (item.aspect || 1), x0 = cx - w / 2, y0 = cy - h / 2;
    const placed = {
      x: x0, y: y0, w, h,
      at: (part) => {
        const p = parts.find((q) => q.name === part);
        if (p) return [x0 + p.at[0] * w, y0 + p.at[1] * h];
        const message = `"${name}" has no part "${part}"; parts: ${parts.map((q) => q.name).join(", ")}`;
        if (!(item.absent || []).includes(part)) throw new Error(message);
        if (run.mode === "record") run.rec.partMisses.push(message);
        return [cx, cy];
      },
    };
    if (g == null) return placed;
    if (run.mode === "record") {
      const to = mapper(g);
      run.rec.assets.set(item.id, item);
      run.rec.images++;
      for (const p of parts) run.rec.parts.push({ name: p.name, at: to(x0 + p.at[0] * w, y0 + p.at[1] * h), region: p.region.map(([u, v]) => to(x0 + u * w, y0 + v * h)) });
    } else {
      g.drawImage(assets.file(item), x0, y0, w, h);
    }
    return placed;
  };

  const beating = (f) => (...args) => {
    Board.beat();
    return f(...args);
  };

  let seen = { list: null, step: -1, count: -1, api: null };
  const inkAt = () => {
    const list = run.strokes;
    if (seen.list !== list || seen.step !== run.step || seen.count !== list.length) seen = { list, step: run.step, count: list.length, api: ink.apiOf(list.filter((b) => b.before <= run.step)) };
    return seen.api;
  };

  const K = Object.freeze({
    clamp: beating(math.clamp),
    ease: beating(math.ease),
    lerp: beating(math.lerp),
    seg: beating(math.seg),
    tag: beating(tag),
    poly: beating(poly),
    head: beating(head),
    icon: beating(icon),
    image: beating(image),
    picture: beating(picture),
    ball: beating(scene3d.made.ball),
    rod: beating(scene3d.made.rod),
    path: beating(scene3d.made.path),
    arrow: beating(scene3d.made.arrow),
    box: beating(scene3d.made.box),
    group: beating(scene3d.made.group),
    fly: beating(scene3d.fly),
    view3d: beating((g, camera, box, opts) => scene3d.view3d(g, camera, box, opts)),
    get ink() { return inkAt(); },
    get scene() { return scene3d.scene; },
    get light() { return scene3d.light; },
    get ambient() { return scene3d.ambient; },
  });

  return { K, newRecord };
})();
