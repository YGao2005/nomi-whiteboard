Board.engine = (() => {
  const { run, clock, math, pen, tags, kit, assets, scene3d, caps, ink } = Board;
  const { lerp, ease } = math;
  const { K } = kit;

  const W = 1280, H = 720, BG = "#fbfbf8", INK = "#1d2330", CREDIT_INK = "#a3a8b0";
  const FPS = tags.FPS, FRAME_MS = 16, FADE_OUT = 0.4, CAM_T = 0.8, MAX_T = 60, ZMAX = 4, ZLOW = 0.05, ZMIN = 0.5, ZFIT = 0.3, ZNAMED = 1.15;
  const HOME = { cx: 640, cy: 366, z: 1 }, STAGE = { x0: 40, y0: 92, x1: 1240, y1: 640 }, FRAME_MOST = { w: 1920, h: 1080 };
  const WORLD = { x: -1280, y: -720, w: 5120, h: 2880 }, MS = 8, FINE_MAX = 2048, FINE_PAD = 8;
  const PAD_NAMED = 40, REACH = 6, HOLLOW = 0.2, BOUND = 0.6, TITLE_BAND = 86, ZCLOSE = 0.4, CLOSE_ROUNDS = 6, SLACK = 12;
  const HELPERS = ["part", "thing", "remove", "slide", "view", "keep", "clear"];
  const CARRY_T = 0.05, TITLE_PX = 44;
  const { late } = Board;

  const MAX_CANVAS = 4096;

  class PartCanvas extends OffscreenCanvas {
    constructor(...args) {
      caps.spend("canvases");
      super(...args);
    }
  }
  const kindOf = (error) => (error instanceof caps.Capped ? "capped" : "throw");

  const probe = new OffscreenCanvas(1, 1).getContext("2d");
  const surface = { g: null, s: 1, ox: 0, oy: 0 };
  const control = { finish: false };

  class StepFailure extends Error {
    constructor(errors) {
      super(errors[0].message);
      this.errors = errors;
    }
  }

  const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : 0);
  const message = (error) => String((error && error.message) || error);
  const camAt = (a, b, t, span) => { const s = ease(t / span); return { cx: lerp(a.cx, b.cx, s), cy: lerp(a.cy, b.cy, s), z: a.z * Math.pow(b.z / a.z, s) }; };
  const camNow = (a, t) => {
    let cam = a.from;
    for (const l of a.legs) { if (t < l.start) break; cam = camAt(l.from, l.goal, Math.min(t - l.start, l.span), l.span); }
    return cam;
  };
  const sees = (c, b, slack = 12) => b.x >= c.cx - 640 / c.z - slack && b.x + b.w <= c.cx + 640 / c.z + slack && b.y >= c.cy - 366 / c.z - slack && b.y + b.h <= c.cy + 354 / c.z + slack;
  const fitCam = (b, lo, hi) => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, z: Math.max(lo, Math.min(hi, (STAGE.x1 - STAGE.x0) / b.w, (STAGE.y1 - STAGE.y0) / b.h)) });
  const union = (bs) => {
    const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
    return { x: x0, y: y0, w: Math.max(...bs.map((b) => b.x + b.w)) - x0, h: Math.max(...bs.map((b) => b.y + b.h)) - y0 };
  };
  const pad = (b, n = 24) => b && { x: b.x - n, y: b.y - n, w: b.w + 2 * n, h: b.h + 2 * n };
  const validBox = (b) => !!b && ["x", "y", "w", "h"].every((k) => Number.isFinite(b[k])) && b.w > 0 && b.h > 0;
  const moved = (a, b) => Math.abs(Math.log(a.z / b.z)) > 0.002 || Math.abs(a.cx - b.cx) > 1 || Math.abs(a.cy - b.cy) > 1;

  const homeOf = (frame) => {
    const size = (v, base, most) => Math.max(base, Math.min(most, Number(v) || base));
    const z = frame ? Math.min(W / size(frame.w, W, FRAME_MOST.w), H / size(frame.h, H, FRAME_MOST.h)) : 1;
    return z === 1 ? HOME : { cx: 640 / z, cy: 366 / z, z };
  };

  const setCam = (cam, homeZ = 1) => {
    run.cam = cam;
    run.home = cam.z === 1 && cam.cx === 640 && cam.cy === 366;
    run.homeZ = homeZ;
    pen.setZoom(cam.z);
  };

  const handOf = (g, step) => new Proxy(g, {
    get: (o, k) => { late.check(step); return o[k]; },
    set: (o, k, v) => { late.check(step); o[k] = v; return true; },
  });

  const drawThing = (s, e, g, t) => {
    clock.at(s.seed, e.name, e.startMs + t * 1000);
    run.thing = e.name;
    run.owned = e.owned || null;
    run.step = e.step;
    run.calls = 0;
    run.made.canvases = 0;
    Board.beat();
    g.save();
    g.beginPath();
    g.font = pen.font(20);
    const shift = s.slide.arranged && s.slide.arranged.moved && s.slide.arranged.moved[e.name];
    run.shift = shift ? [Number(shift[0]) || 0, Number(shift[1]) || 0] : null;
    if (run.shift) g.translate(run.shift[0], run.shift[1]);
    try { late.during(() => e.fn(handOf(g, e.step), t)); } finally { g.restore(); run.shift = null; }
  };

  const replay = () => {
    let scene = new Map(), before = new Map();
    const helpers = {
      part: () => {},
      thing: (name, T, fn) => { scene.set(String(name), { T: Number(T) || 0, fn }); },
      remove: (...names) => names.forEach((name) => scene.delete(String(name))),
      slide: () => { before = scene; scene = new Map(); },
      keep: (...names) => { for (const name of names.length ? names.map(String) : [...before.keys()]) if (before.has(name)) scene.set(name, before.get(name)); },
      clear: () => scene.clear(),
      view: () => {},
    };
    return { helpers, lib: () => scene };
  };

  const helpersFor = (i, ops, composing, lib, miss) => {
    let unnamed = 0;
    const next = () => (unnamed++ ? `part-${i}-${unnamed}` : `part-${i}`);
    const draw = (f) => { if (typeof f !== "function") throw new TypeError("the last argument must be a draw function"); return f; };
    const time = (T) => (Number.isFinite(Number(T)) ? Math.max(0, Math.min(MAX_T, Number(T))) : 1);
    const made = (op) => { caps.spend("things"); ops[i].push(op); };
    const top = (helper, make) => (...args) => {
      late.check(i);
      if (!composing()) throw new Error(`${helper}() runs only at the top level of a part, not inside a draw function`);
      make(...args);
    };
    return {
      part: top("part", (T, f) => made({ kind: "draw", name: next(), T: time(T), fn: draw(f) })),
      thing: top("thing", (name, T, f) => made({ kind: "draw", name: String(name), T: time(T), fn: draw(f) })),
      remove: top("remove", (...names) => names.forEach((name) => ops[i].push({ kind: "remove", name: String(name) }))),
      keep: top("keep", (...names) => {
        for (const name of names.length ? names.map(String) : [...lib.keys()]) {
          const old = lib.get(name);
          if (old) ops[i].push({ kind: "draw", name, T: CARRY_T, fn: (g) => old.fn(g, old.T) });
          else miss(i, `keep: the earlier frame has no thing named ${name}`);
        }
      }),
      clear: top("clear", () => ops[i].push({ kind: "clear" })),
      slide: top("slide", (title, T, f, frame) => {
        if (f && typeof f === "object") [f, frame] = [null, f];
        made({ kind: "slide", title: String(title), name: next(), T: time(T), fn: f == null ? null : draw(f), home: homeOf(frame) });
      }),
      view: top("view", (target, ...rest) => {
        const named = typeof target === "string" || Array.isArray(target);
        const [pad, T, at] = named ? rest : [undefined, ...rest];
        ops[i].push({
          kind: "view", box: target,
          pad: Number(pad) >= 0 ? Number(pad) : undefined,
          T: Number(T) > 0 ? Math.min(MAX_T, Number(T)) : 0,
          at: Number(at) >= 0 ? Math.min(MAX_T, Number(at)) : undefined,
        });
      }),
    };
  };

  const compose = (s) => {
    const codes = s.slide.parts;
    run.strokes = s.strokes;
    s.setup = [...s.packErrors];
    s.blank = new Set();
    s.failed = new Set();
    const fail = (step, kind, text) => {
      s.failed.add(step);
      s.setup.push({ step, kind, message: text });
    };
    if (s.refused) fail(codes.length, "capped", `${caps.refusal("parts")}: ${s.refused} later parts were refused`);
    for (const skip of s.skips) {
      fail(skip.step, skip.kind, skip.message);
      if (skip.compose) s.blank.add(skip.step);
    }
    for (let i = s.stopAfter === null ? codes.length : s.stopAfter + 1; i < codes.length; i++) {
      s.blank.add(i);
      fail(i, "skipped", `step ${i} was not run: an earlier step stopped the board`);
    }
    const miss = (step, text) => {
      if (!s.setup.some((e) => e.step === step && e.message === text)) s.setup.push({ step, kind: "throw", message: text });
    };
    codes.forEach((code, i) => {
      if (s.blank.has(i)) return;
      try { new Function(code); } catch (error) {
        s.blank.add(i);
        fail(i, "throw", `syntax error: ${message(error)}`);
      }
    });
    let before = (s.slide.before || []).filter((code) => { try { new Function(code); return true; } catch { return false; } });
    let why = "every part failed";
    for (let attempt = 0; attempt <= codes.length + 1; attempt++) {
      scene3d.reset();
      clock.at(s.seed, "", 0);
      run.made.things = 0;
      run.made.canvases = 0;
      const ops = codes.map(() => []);
      let current = -1, composing = true;
      const carry = replay();
      const head = before.map((code) => `{const {${HELPERS.join(",")}}=__H(-1);{\n${code}\n`).join("");
      const body = head + codes.map((code, i) => `__at(${i});{const {${HELPERS.join(",")}}=__H(${i});{\n${s.blank.has(i) ? "" : code}\n`).join("") + "}}".repeat(before.length + codes.length);
      try {
        late.during(() => new Function("K", "THREE", "Math", "Date", "performance", "OffscreenCanvas", "__at", "__H", body)(
          K, scene3d.three, clock.Math, clock.Date, clock.performance, PartCanvas,
          (i) => { current = i; run.step = i; Board.progress({ part: i }); },
          (i) => (i < 0 ? carry.helpers : helpersFor(i, ops, () => composing, carry.lib(), miss)),
        ));
        composing = false;
        s.steps = ops.map((list) => ({ ops: list }));
        return;
      } catch (error) {
        composing = false;
        if (current < 0) {
          if (before.length) { before = []; continue; }
          why = message(error);
          break;
        }
        s.blank.add(current);
        fail(current, kindOf(error), message(error));
      }
    }
    fail(0, "throw", `the slide could not be composed: ${why}`);
    s.steps = codes.map(() => ({ ops: [] }));
  };

  const MAX_STROKES = 64;
  const bound = (list, have = []) => {
    const seen = new Set(have.map((b) => b.id));
    return (list || []).filter((x) => x && Array.isArray(x.pts) && x.pts.length && !seen.has(String(x.id)) && seen.add(String(x.id))).slice(0, Math.max(0, MAX_STROKES - have.length)).map((x) => ink.bind(x));
  };

  const create = (m, packErrors) => {
    const s = {
      slide: { ...m.slide, parts: m.slide.parts.slice(0, caps.SLIDE.parts) }, refused: Math.max(0, m.slide.parts.length - caps.SLIDE.parts), stopAfter: m.stopAfter === undefined ? null : m.stopAfter,
      seed: m.slide.seed, motion: m.motion, manual: !!m.manual, skips: m.skips || [], packErrors, strokes: bound(m.slide.ink),
      steps: [], blank: new Set(), failed: new Set(), setup: [], errors: [],
      scene: new Map(), stopsOf: [], cam: HOME, home: HOME, camOn: false, applied: -1, shown: -1, clockMs: 0, last: null, placed: null, carry: null, prepared: null, minText: Infinity, smallTag: Infinity, prepMs: 0,
    };
    compose(s);
    return s;
  };

  const arrange = (s, p) => {
    const gone = new Set(((s.slide.arranged && s.slide.arranged.gone) || []).map(String));
    if (!gone.size) return;
    for (const name of gone) p.next.delete(name);
    p.born = p.born.filter((name) => !gone.has(name));
  };

  const reset = (s) => {
    Object.assign(s, { scene: new Map(), stopsOf: [], errors: [], cam: HOME, home: HOME, camOn: false, applied: -1, shown: -1, clockMs: 0, last: null, placed: null, carry: null, prepared: null, minText: Infinity, smallTag: Infinity });
    compose(s);
  };

  const titleEntry = (s, i, title) => ({
    name: "#title", internal: true, T: 0.4, N: 1, step: i, startMs: s.clockMs, rec: kit.newRecord(),
    fn: (g, t) => tags.label(g, title, 64, 64, INK, TITLE_PX, "left", Math.min(1, t / 0.4), 600),
  });

  const plan = (s, i) => {
    const next = new Map(s.scene), born = new Set(), gone = [];
    let T = 0.2, slide = false, look = null, home = s.home;
    const looks = [];
    const entry = (op, index) => ({ name: op.name, T: op.T, fn: op.fn, N: 1, step: i, index, startMs: s.clockMs, rec: kit.newRecord(), fit: undefined, ink: undefined, box: undefined });
    for (const [index, op] of s.steps[i].ops.entries()) {
      if (op.kind === "slide") {
        next.clear(); born.clear(); slide = true; home = op.home;
        next.set("#title", titleEntry(s, i, op.title)); born.add("#title");
        if (op.fn) { next.set(op.name, entry(op, index)); born.add(op.name); }
      } else if (op.kind === "draw") {
        if (next.has(op.name) && !born.has(op.name)) gone.push(next.get(op.name));
        next.delete(op.name); next.set(op.name, entry(op, index)); born.add(op.name);
      } else if (op.kind === "clear") {
        for (const [name, e] of [...next]) {
          if (name === "#title") continue;
          if (!born.has(name)) gone.push(e);
          next.delete(name); born.delete(name);
        }
      } else if (op.kind === "remove" && next.has(op.name)) {
        if (!born.has(op.name)) gone.push(next.get(op.name));
        next.delete(op.name);
      } else if (op.kind === "view" && looks.length < caps.LIMIT.views) { look = op; looks.push(op); }
      T = Math.max(T, op.T || 0, op.kind === "remove" || op.kind === "clear" ? FADE_OUT : 0);
    }
    if (gone.length) T = Math.max(T, FADE_OUT);
    return { next, born: [...born].filter((n) => next.has(n)), gone, T, slide, look, looks, home };
  };

  const claim = (p) => {
    const owner = new Map();
    for (const e of p.next.values()) for (const v of e.rec.views) owner.set(v.key, e);
    for (const e of p.next.values()) e.owned = new Set([...owner].filter(([, o]) => o === e).map(([key]) => key));
    for (const [name, e] of [...p.next]) {
      if (e.internal || !e.rec.views.length || e.owned.size) continue;
      p.next.delete(name);
      if (!p.born.includes(name)) p.gone.push(e);
      p.born = p.born.filter((n) => n !== name);
      p.T = Math.max(p.T, FADE_OUT);
    }
  };

  const describe = (e, error) => `${e.name}: ${message(error)}`;

  const accept = async (s, p) => {
    const things = p.born.map((n) => p.next.get(n)).filter((e) => !e.internal);
    const plain = pen.tool(probe, null);
    setCam(HOME);
    run.mode = "record";
    const record = () => {
      const failures = [], web = [];
      for (const e of things) {
        run.rec = e.rec;
        try { drawThing(s, e, plain, e.T); } catch (error) { throw new StepFailure([{ kind: kindOf(error), message: describe(e, error) }]); } finally { run.rec = null; }
        for (const miss of e.rec.misses) {
          failures.push({ kind: "unknown-asset", message: miss.message, near: miss.near });
          if (miss.web) web.push(miss.web);
        }
        if (e.rec.noWebgl) failures.push({ kind: "no-webgl", message: `${e.name}: this board has no WebGL` });
      }
      return { failures, web };
    };
    assets.freshen();
    let { failures, web } = record();
    if (web.length) {
      await assets.loadWeb(web);
      for (const e of things) e.rec = kit.newRecord();
      ({ failures } = record());
    }
    if (failures.length) throw new StepFailure(failures);
    const used = new Map();
    for (const e of things) for (const [id, item] of e.rec.assets) used.set(id, item);
    await assets.fetchFiles([...used.values()]);
    run.mode = "count";
    for (const e of things) {
      try {
        for (let k = 0; k <= Math.floor(e.T * FPS); k++) {
          await Board.breathe();
          drawThing(s, e, plain, Math.min(e.T, k / FPS));
        }
        const counter = pen.counter();
        drawThing(s, e, pen.tool(probe, counter.share), e.T);
        e.N = counter.count;
      } catch (error) {
        throw new StepFailure([{ kind: kindOf(error), message: describe(e, error) }]);
      }
    }
  };

  const bounds = (data, width, height, cell, ox, oy) => {
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return x1 < 0 ? null : { x: ox + x0 * cell, y: oy + y0 * cell, w: (x1 - x0 + 1) * cell, h: (y1 - y0 + 1) * cell };
  };

  const measureWith = (s, e, canvas, setup) => {
    const c = canvas.getContext("2d", { willReadFrequently: true });
    setup(c);
    setCam(HOME);
    run.mode = "measure";
    run.measure = [];
    const tagBoxes = run.measure;
    try { drawThing(s, e, pen.tool(c, null), e.T); } finally { run.measure = null; }
    return { c, tagBoxes };
  };

  const coarse = (s, e) => {
    const { c, tagBoxes } = measureWith(s, e, new OffscreenCanvas(WORLD.w / MS, WORLD.h / MS), (ctx) => ctx.setTransform(1 / MS, 0, 0, 1 / MS, -WORLD.x / MS, -WORLD.y / MS));
    const { data, width, height } = c.getImageData(0, 0, c.canvas.width, c.canvas.height);
    let hash = 2166136261;
    const cells = [];
    for (let i = 3, k = 0; i < data.length; i += 4, k++) {
      hash = Math.imul(hash ^ data[i], 16777619);
      if (data[i]) cells.push(k);
    }
    e.hash = hash;
    e.cells = Uint32Array.from(cells);
    e.ink = bounds(data, width, height, MS, WORLD.x, WORLD.y);
    const parts = [e.ink, ...tagBoxes].filter(Boolean);
    e.fit = parts.length ? union(parts) : null;
  };

  const fine = (s, e) => {
    const region = pad(e.ink, FINE_PAD), scale = Math.min(1, FINE_MAX / Math.max(region.w, region.h));
    const w = Math.max(1, Math.ceil(region.w * scale)), h = Math.max(1, Math.ceil(region.h * scale));
    const { c } = measureWith(s, e, new OffscreenCanvas(w, h), (ctx) => ctx.setTransform(scale, 0, 0, scale, -region.x * scale, -region.y * scale));
    const { data } = c.getImageData(0, 0, w, h);
    const box = bounds(data, w, h, 1 / scale, region.x, region.y);
    return box || e.ink;
  };

  const REACH_CELLS = 2, COARSE_W = WORLD.w / MS, cellSets = new WeakMap();
  const surrounds = (e, x, y) => {
    if (!cellSets.has(e.cells)) cellSets.set(e.cells, new Set(e.cells));
    const have = cellSets.get(e.cells), col = Math.floor((x - WORLD.x) / MS), row = Math.floor((y - WORLD.y) / MS), rows = WORLD.h / MS;
    const side = (dc, dr) => {
      for (let c = col + dc, r = row + dr; c >= 0 && c < COARSE_W && r >= 0 && r < rows; c += dc, r += dr) if (have.has(r * COARSE_W + c)) return true;
      return false;
    };
    return side(1, 0) && side(-1, 0) && side(0, 1) && side(0, -1);
  };
  const strokeCells = new WeakMap();
  const cellsOfStroke = (b) => {
    if (!strokeCells.has(b)) {
      const have = new Set(), reach = ink.WIDTH / 2, rows = WORLD.h / MS;
      for (const [x, y] of b.dense) {
        for (let r = Math.floor((y - reach - WORLD.y) / MS); r <= Math.floor((y + reach - WORLD.y) / MS); r++) {
          for (let c = Math.floor((x - reach - WORLD.x) / MS); c <= Math.floor((x + reach - WORLD.x) / MS); c++) if (c >= 0 && c < COARSE_W && r >= 0 && r < rows) have.add(r * COARSE_W + c);
        }
      }
      strokeCells.set(b, { cells: Uint32Array.from(have), around: new Map() });
    }
    return strokeCells.get(b);
  };
  const surroundsTip = (b, x, y) => {
    const e = cellsOfStroke(b), key = `${Math.round(x)},${Math.round(y)}`;
    if (!e.around.has(key)) e.around.set(key, surrounds(e, x, y));
    return e.around.get(key);
  };
  const inkNear = (e, x, y) => {
    if (!cellSets.has(e.cells)) cellSets.set(e.cells, new Set(e.cells));
    const col = Math.floor((x - WORLD.x) / MS), row = Math.floor((y - WORLD.y) / MS), have = cellSets.get(e.cells);
    for (let r = row - REACH_CELLS; r <= row + REACH_CELLS; r++) for (let c = col - REACH_CELLS; c <= col + REACH_CELLS; c++) if (have.has(r * COARSE_W + c)) return true;
    return false;
  };

  const fitBox = (s, e) => {
    if (e.fit === undefined) coarse(s, e);
    return e.fit;
  };

  const refresh = (s, e) => {
    const rec = kit.newRecord();
    setCam(HOME);
    run.mode = "record";
    run.rec = rec;
    try {
      drawThing(s, e, pen.tool(probe, null), e.T);
      e.rec = rec;
    } catch (error) {
      e.rec = e.rec || rec;
    } finally {
      run.rec = null;
      run.mode = "live";
    }
    coarse(s, e);
    if (e.box === undefined || e.boxHash !== e.hash) {
      e.box = e.ink ? fine(s, e) : null;
      e.boxHash = e.hash;
    }
    return e.box;
  };

  const frameOf = (cam) => ({ x: cam.cx - 640 / cam.z, y: cam.cy + (TITLE_BAND - 366) / cam.z, w: 1280 / cam.z, h: (720 - TITLE_BAND) / cam.z });
  const background = (b, f) => b.w > BOUND * Math.min(f.w, W) && b.h > BOUND * Math.min(f.h, H - TITLE_BAND);
  const crosses = (f, b) => b.x < f.x + f.w && b.x + b.w > f.x && b.y < f.y + f.h && b.y + b.h > f.y;
  const within = (f, b, slack = 0) => b.x >= f.x - slack && b.y >= f.y - slack && b.x + b.w <= f.x + f.w + slack && b.y + b.h <= f.y + f.h + slack;
  const cutBy = (f, b) => !!b && crosses(f, b) && !within(f, b) && !background(b, f);

  const touching = (s, p) => {
    const fresh = p.born.map((n) => p.next.get(n)).filter((e) => e && !e.internal);
    fresh.forEach((e) => fitBox(s, e));
    const inks = fresh.map((e) => e.ink).filter(Boolean);
    if (!inks.length) return [];
    const w = WORLD.w / MS, h = WORLD.h / MS, reach = new Uint8Array(w * h);
    for (const e of fresh) for (const k of e.cells) {
      const x = k % w, y = (k - x) / w;
      for (let v = Math.max(0, y - REACH); v <= Math.min(h - 1, y + REACH); v++) reach.fill(1, v * w + Math.max(0, x - REACH), v * w + Math.min(w - 1, x + REACH) + 1);
    }
    const all = union(inks), born = new Set(p.born);
    const holds = (e) => e.ink && e.cells.length / ((e.ink.w / MS) * (e.ink.h / MS)) < HOLLOW
      && all.x >= e.ink.x && all.y >= e.ink.y && all.x + all.w <= e.ink.x + e.ink.w && all.y + all.h <= e.ink.y + e.ink.h;
    return [...p.next].filter(([n, e]) => !born.has(n) && n !== "#title" && !e.internal && (fitBox(s, e), e.cells && (e.cells.some((k) => reach[k]) || holds(e)))).map(([n]) => n);
  };

  const inkShows = (e, f) => {
    const w = WORLD.w / MS;
    for (const k of e.cells) {
      const x = WORLD.x + (k % w) * MS, y = WORLD.y + Math.floor(k / w) * MS;
      if (x + MS > f.x && x < f.x + f.w && y + MS > f.y && y < f.y + f.h) return true;
    }
    return false;
  };

  const strays = (s, p, cam) => {
    const frame = frameOf(cam);
    const listed = [...p.next].filter(([n, e]) => n !== "#title" && !e.internal).slice(0, caps.LIMIT.things);
    const solid = listed.filter(([, e]) => fitBox(s, e) && !(e.ink && background(e.ink, frame)));
    return solid.some(([, e]) => e.ink && !within(frame, e.ink, SLACK) && inkShows(e, frame)) ? solid.map(([n]) => n) : null;
  };

  const aim = (s, p) => {
    const fitOf = (names, n) => {
      const boxes = names.filter((x) => x !== "#title" && p.next.has(x)).map((x) => fitBox(s, p.next.get(x))).filter(Boolean);
      return boxes.length ? pad(union(boxes), n) : null;
    };
    const camOn = s.camOn || !!p.look;
    const { home } = p;
    let goal = p.slide ? home : s.cam, T = p.T, span = CAM_T, resolve = null;
    if (camOn) {
      const all = fitOf([...p.next.keys()]), fresh = fitOf(p.born);
      const fitAll = () => (sees(home, all, 0) ? home : fitCam(all, ZFIT, 1));
      let joinedNames = null;
      const joined = () => (joinedNames = joinedNames || [...p.born, ...touching(s, p)]);
      const named = (target) => {
        const one = (t) => (t === "new" ? p.born : t === "joined" ? joined() : [String(t)]);
        return typeof target === "string" ? one(target) : Array.isArray(target) ? target.flatMap(one) : null;
      };
      const closed = (names, n) => {
        const set = new Set(names);
        let cam = fitCam(fitOf([...set], n), ZFIT, ZNAMED);
        for (let round = 0; round < CLOSE_ROUNDS; round++) {
          const frame = frameOf(cam);
          const cut = [...p.next].filter(([x, e]) => !set.has(x) && x !== "#title" && !e.internal && cutBy(frame, fitBox(s, e))).map(([x]) => x);
          if (!cut.length) break;
          const wider = fitCam(fitOf([...set, ...cut], n), ZFIT, ZNAMED);
          if (wider.z < ZCLOSE) break;
          cut.forEach((x) => set.add(x));
          cam = wider;
        }
        return cam;
      };
      resolve = (look) => {
        const names = named(look.box);
        const n = look.pad === undefined ? PAD_NAMED : look.pad;
        const target = names && fitOf(names, n);
        if (names && target) return closed(names, n);
        if (validBox(look.box)) return fitCam(look.box, ZLOW, ZMAX);
        return fitAll();
      };
      if (!all) goal = home;
      else if (p.look) goal = resolve(p.look);
      else if (fresh && !sees(goal, fresh)) goal = fitAll().z >= ZMIN ? fitAll() : fitCam(fresh, ZFIT, ZMIN);
      if (p.look && p.look.T > 0) span = p.look.T;
    } else {
      const loose = strays(s, p, goal);
      const all = loose && fitOf(loose);
      if (all) {
        goal = sees(home, all, 0) ? home : fitCam(all, ZFIT, 1);
        span = Math.max(CAM_T, p.T);
      }
    }
    const from = p.slide ? goal : s.cam;
    let legs = [{ from, goal, start: p.look && p.look.at > 0 ? p.look.at : 0, span }];
    if (resolve && !p.slide && p.looks.length > 1) {
      legs = [];
      let cur = from, end = 0;
      for (const look of p.looks) {
        const next = resolve(look), start = look.at !== undefined ? look.at : end, len = look.T > 0 ? look.T : CAM_T;
        legs.push({ from: cur, goal: next, start, span: len });
        cur = next;
        end = start + len;
      }
      goal = cur;
    }
    const last = legs[legs.length - 1];
    span = last.start + last.span;
    if (legs.some((l) => moved(l.goal, l.from))) T = Math.max(T, span + 0.5);
    if (!moved(goal, from)) goal = from;
    return { camOn, from, goal, span, T, legs };
  };

  const creditLine = (scene) => {
    const lines = new Set();
    for (const e of scene.values()) for (const item of e.rec.assets.values()) if (item.credit) lines.add(item.credit);
    return [...lines].join(" · ");
  };

  const clear = (g) => {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = BG;
    g.fillRect(0, 0, g.canvas.width, g.canvas.height);
    g.restore();
  };

  const stage = (g, body) => {
    clear(g);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    try { body(); } finally { g.restore(); }
  };

  const shown = (s) => s.strokes.filter((b) => b.before <= s.applied + 1);

  const paintInk = (g, cam, strokes) => {
    if (!strokes.length) return;
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    g.translate(640, 366);
    g.scale(cam.z, cam.z);
    g.translate(-cam.cx, -cam.cy);
    ink.paint(g, strokes);
    g.restore();
  };

  const figure = (s, p, a, i) => {
    let known = { count: -1, list: [] };
    const seen = () => {
      if (known.count !== s.strokes.length) known = { count: s.strokes.length, list: s.strokes.filter((b) => b.before <= i) };
      return known.list;
    };
    const born = new Set(p.born), replaced = new Set(p.gone.map((e) => e.name).filter((n) => born.has(n)));
    const pens = new Map(p.born.filter((n) => !replaced.has(n)).map((n) => [n, pen.timing(p.next.get(n).N, p.next.get(n).T)]));
    const credit = creditLine(p.next);
    return {
      T: a.T,
      cam: (t) => camNow(a, t),
      hits: {
        any: () => seen().length > 0,
        box: (b, pad) => ink.hitsBox(seen(), b, pad),
        segment: (p, q, pad, tip) => ink.hitsSegment(seen(), p, q, pad, tip ? (b) => surroundsTip(b, tip[0], tip[1]) : null),
      },
      aimedAt: (pt) => [...p.next].filter(([n, e]) => !e.internal && n !== "#title" && (fitBox(s, e), e.cells && (inkNear(e, pt[0], pt[1]) || surrounds(e, pt[0], pt[1])))).map(([n]) => n),
      over: (g, t) => paintInk(g, camNow(a, t), shown(s)),
      draw: (g, t, settled, omit) => stage(g, () => {
        run.mode = "live";
        run.quiet = false;
        const cam = camNow(a, t), base = g.getTransform();
        const paint = (e) => {
          if (omit && omit.includes(e.name)) return;
          const fresh = !settled && born.has(e.name), at = fresh ? Math.min(t, e.T) : e.T;
          run.persist = !fresh;
          const draw = () => drawThing(s, e, pen.tool(g, s.motion && fresh && pens.has(e.name) ? pens.get(e.name)(at) : null), at);
          if (settled || !replaced.has(e.name)) { draw(); return; }
          g.save();
          g.globalAlpha *= Math.min(1, t / FADE_OUT);
          try { draw(); } finally { g.restore(); }
        };
        g.save();
        g.translate(640, 366);
        g.scale(cam.z, cam.z);
        g.translate(-cam.cx, -cam.cy);
        setCam(cam, p.home.z);
        run.panning = a.goal !== a.from && t < a.span;
        try {
          const fade = Math.max(0, 1 - t / FADE_OUT);
          if (!settled && !p.slide && fade > 0 && p.gone.length) {
            const alpha = g.globalAlpha;
            g.globalAlpha = alpha * fade;
            run.quiet = true;
            try { for (const e of p.gone) drawThing(s, e, pen.tool(g, null), e.T); } finally { g.globalAlpha = alpha; run.quiet = false; }
          }
          for (const [name, e] of p.next) {
            if (name === "#title" && !run.home) continue;
            paint(e);
          }
          if (!omit) ink.paint(g, seen());
          if (!run.home && p.next.has("#title")) {
            g.save();
            g.setTransform(base);
            setCam(HOME);
            g.fillStyle = BG;
            g.fillRect(0, 0, W, 86);
            paint(p.next.get("#title"));
            g.restore();
          }
        } finally {
          g.restore();
          setCam(HOME);
          run.panning = false;
          run.persist = false;
        }
        if (credit) {
          g.save();
          g.font = '12px Inter, -apple-system, sans-serif';
          g.fillStyle = CREDIT_INK;
          g.textAlign = "right";
          g.textBaseline = "bottom";
          g.fillText(credit, 1268, 714);
          g.restore();
        }
      }),
    };
  };

  const failuresOf = (step, error) => {
    if (error instanceof StepFailure) return error.errors.map((e) => ({ step, ...e }));
    if (error instanceof assets.AssetError) return [{ step, kind: "unknown-asset", message: error.message, near: [] }];
    return [{ step, kind: kindOf(error), message: message(error) }];
  };

  const applyStep = async (s, i) => {
    s.applied = i;
    if (s.failed.has(i)) return null;
    Board.progress({ step: i });
    let p, a;
    try {
      p = plan(s, i);
      arrange(s, p);
      await accept(s, p);
      claim(p);
      a = aim(s, p);
    } catch (error) {
      s.errors.push(...failuresOf(i, error));
      return null;
    }
    s.scene = p.next;
    s.home = p.home;
    s.stopsOf[i] = a.legs.map((l) => viewBox(l.goal));
    s.cam = a.goal;
    s.camOn = a.camOn;
    s.clockMs += a.T * 1000;
    s.last = figure(s, p, a, i);
    return s.last;
  };

  const measured = (s, draw) => {
    pen.floor.min = Infinity;
    pen.floor.small = Infinity;
    draw();
    s.minText = pen.floor.min;
    s.smallTag = pen.floor.small;
  };

  const finalDraw = (s, prepared) => measured(s, () => prepared.draw(surface.g, prepared.T));

  const blank = (s) => {
    clear(surface.g);
    paintInk(surface.g, s.cam, shown(s));
  };

  const penRate = (T, { speed, within }) => (within === undefined ? speed : Math.max(speed, T / within));

  const animate = (prepared, rate) => new Promise((resolve) => {
    const start = performance.now();
    const frame = () => {
      const elapsed = rate * (performance.now() - start) / 1000;
      if (control.finish || elapsed >= prepared.T) { resolve(); return; }
      try { prepared.draw(surface.g, elapsed); } catch (error) { run.mode = "live"; }
      setTimeout(frame, FRAME_MS);
    };
    frame();
  });

  const prepareStep = async (s, raw) => {
    const kept = s.carry && !moved(s.carry.cam, s.cam) ? s.carry.map : null;
    const prepared = await tags.prepare(raw, kept);
    s.carry = { cam: s.cam, map: prepared.carry };
    s.placed = prepared.placed;
    s.prepared = prepared;
    return prepared;
  };

  const through = async (s, k) => {
    if (k < s.applied) reset(s);
    let waiting = null;
    for (let i = s.applied + 1; i <= k && i < s.steps.length; i++) {
      if (waiting) s.carry = null;
      const raw = await applyStep(s, i);
      if (raw) waiting = raw;
    }
    if (waiting) await prepareStep(s, waiting);
    if (s.prepared) finalDraw(s, s.prepared); else blank(s);
    s.shown = Math.min(k, s.steps.length - 1);
  };

  const viewBox = (cam) => ({ x: r1(cam.cx - 640 / cam.z), y: r1(cam.cy - 366 / cam.z), w: r1(1280 / cam.z), h: r1(720 / cam.z) });

  const boardBox = (cam, b) => ({ x: (b.x - 640) / cam.z + cam.cx, y: (b.y - 366) / cam.z + cam.cy, w: b.w / cam.z, h: b.h / cam.z });

  const thingReport = (s, e) => {
    const box = refresh(s, e) || { x: 0, y: 0, w: 0, h: 0 };
    const rec = e.rec;
    const kind = rec.view3d ? "3d" : rec.images ? "image" : rec.icons ? "icon" : "ink";
    const out = {
      name: caps.text(e.name, "name"),
      kind,
      step: e.step,
      box: { x: r1(box.x), y: r1(box.y), w: r1(box.w), h: r1(box.h) },
      labels: rec.labels.map((l, i) => {
        const placed = s.placed && s.placed.get(`${e.name}#${i}`);
        const out = { text: caps.text(l.text, "text"), at: l.at.map(r1) };
        if (placed) {
          const b = boardBox(s.cam, placed);
          out.box = { x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) };
          if (placed.leader) out.leader = placed.leader.map((pt) => [r1((pt[0] - 640) / s.cam.z + s.cam.cx), r1((pt[1] - 366) / s.cam.z + s.cam.cy)]);
        }
        return out;
      }),
      parts: caps.list(rec.parts, "parts").map((q) => ({ name: caps.text(q.name, "name"), at: q.at.map(r1), region: caps.list(q.region, "region").map((pt) => pt.map(r1)) })),
    };
    const asset = [...rec.assets.keys()][0];
    if (asset && (kind === "image" || kind === "icon")) out.asset = caps.text(asset, "asset");
    if (kind === "3d") {
      out.turnable = rec.views.some((v) => !v.fixed && (!e.owned || e.owned.has(v.key)));
      const lit = rec.view3d.spheres.filter((sp) => sp.toward).sort((a, b) => b.size - a.size)[0];
      if (lit) out.lit = { toward: lit.toward };
    }
    return out;
  };

  const errorReport = (e) => {
    const out = { ...e, message: caps.text(e.message, "message") };
    if (e.near) out.near = caps.list(e.near, "near").map((n) => caps.text(n, "name"));
    return out;
  };

  const partUnder = (visible, box, skip) => {
    const f = { x: box.x - 3, y: box.y - 3, w: box.w + 6, h: box.h + 6 };
    const found = [...visible].reverse().find((e) => e.cells && e !== skip && inkShows(e, f)) || visible.find((e) => e.cells && inkShows(e, f));
    return found ? ` "${found.name}"` : "";
  };

  const labelFaults = (s, e, visible) => {
    const faults = [];
    const add = (id, text) => faults.push({ id, step: e.step, text });
    e.rec.labels.forEach((l, i) => {
      const placed = s.placed && s.placed.get(`${e.name}#${i}`);
      if (!placed) return;
      const { on } = placed, name = `"${l.text}"`;
      const where = () => boardBox(s.cam, placed);
      if (on.ink) add("label-on-ink", `the label ${name} lies on a stroke of the learner`);
      if (on.inkPointer) add("label-on-ink", `the pointer of the label ${name} meets a stroke of the learner`);
      if (on.part) add("label-on-part", `the label ${name} lies on the part${partUnder(visible, where(), null)}`);
      if (on.partPointer) add("label-on-part", `the pointer of the label ${name} meets a part`);
      if (on.far) add("label-pointer", `the label ${name} is ${Math.round(placed.gap)} px from its part and has no pointer`);
      if (on.apart) add("label-pointer", `a stroke lies between the label ${name} and its part, and it has no pointer`);
    });
    return faults;
  };

  const faultCheck = (id, faults) => {
    const mine = faults.filter((f) => f.id === id);
    return mine.length ? { id, ok: false, step: mine[0].step, detail: caps.text(mine.slice(0, 3).map((f) => f.text).join("; "), "detail") } : { id, ok: true };
  };

  const iconFault = (e, m) => m.match
    ? `${e.name}: no icon "${m.from}" → "${m.match}" drawn; use "${m.match}"`
    : `${e.name}: no icon "${m.from}" → a plain box with the word; use a plainer icon name or draw it by hand${m.near.length ? ` (near: ${m.near.slice(0, 3).join(", ")})` : ""}`;

  const report = (s, k) => {
    caps.begin();
    const visible = [...s.scene.values()].filter((e) => !e.internal);
    const things = caps.list(visible, "things").map((e) => thingReport(s, e));
    const lit = visible.filter((e) => e.rec.view3d).map((e) => ({ e, bad: e.rec.view3d.spheres.filter((sp) => !sp.ok) }));
    const failing = lit.find((x) => x.bad.length);
    const crowded = visible.find((e) => e.rec.cutTags);
    const pictureGap = visible.find((e) => e.rec.pictureMisses.length);
    const partGap = visible.find((e) => e.rec.partMisses.length);
    const iconGaps = visible.filter((e) => e.rec.iconMisses.length);
    const top = [...visible].reverse().find((e) => e.rec.view3d);
    const credits = new Map();
    for (const e of visible) for (const item of e.rec.assets.values()) if (item.credit) credits.set(`${item.key}|${item.credit}`, { text: item.credit, pack: item.key });
    const faults = visible.flatMap((e) => labelFaults(s, e, visible));
    const text = s.minText === Infinity ? "no text drawn" : `smallest text ${r1(s.minText)} px, floor ${r1(pen.floor.px)} px`;
    return caps.finish({
      v: 1,
      step: Math.max(0, k),
      size: { w: r1(W / s.home.z), h: r1(H / s.home.z) },
      view: viewBox(s.cam),
      views: s.stopsOf[k] || [viewBox(s.cam)],
      things,
      light: top && top.rec.view3d.lightAt ? { at: top.rec.view3d.lightAt.map(r1) } : null,
      credits: caps.list([...credits.values()], "credits").map((c) => ({ text: caps.text(c.text, "text"), pack: c.pack })),
      errors: caps.list([...s.setup, ...s.errors].filter((e) => e.step <= k).sort((a, b) => a.step - b.step), "errors").map(errorReport),
      checks: [
        { id: "floor", ok: s.minText >= pen.floor.px - 0.01, detail: text },
        s.smallTag === Infinity
          ? { id: "tag-size", ok: true }
          : { id: "tag-size", ok: false, detail: `a tag asked for ${r1(s.smallTag)} px; tags draw at ${r1(pen.tagPx())} px or more` },
        pictureGap
          ? { id: "picture-missing", ok: false, step: pictureGap.step, detail: caps.text(`${pictureGap.name}: no picture "${pictureGap.rec.pictureMisses[0]}" was found; the board shows a frame, draw it by hand`, "detail") }
          : { id: "picture-missing", ok: true },
        partGap
          ? { id: "picture-part-missing", ok: false, step: partGap.step, detail: caps.text(`${partGap.name}: ${partGap.rec.partMisses[0]}; its tag sits at the middle of the picture, draw it by hand or drop it`, "detail") }
          : { id: "picture-part-missing", ok: true },
        iconGaps.length
          ? { id: "icon-unknown", ok: false, step: iconGaps[0].step, detail: caps.text(iconGaps.flatMap((e) => e.rec.iconMisses.map((m) => iconFault(e, m))).slice(0, 3).join("; "), "detail") }
          : { id: "icon-unknown", ok: true },
        failing
          ? { id: "lit-side", ok: false, step: failing.e.step, detail: caps.text(`${failing.e.name}: the lit side points away from the light`, "detail") }
          : { id: "lit-side", ok: true },
        crowded
          ? { id: "too-many-tags", ok: false, step: crowded.step, detail: caps.text(`${crowded.name}: ${crowded.rec.cutTags + caps.LIMIT.labels} tags; the first ${caps.LIMIT.labels} draw and the rest do not`, "detail") }
          : { id: "too-many-tags", ok: true },
        faultCheck("label-on-ink", faults),
        faultCheck("label-on-part", faults),
        faultCheck("label-pointer", faults),
      ],
      webgl: scene3d.webgl,
      ink: s.strokes.filter((b) => b.before <= k + 1).map((b) => b.entry),
    });
  };

  const state = { s: null };
  late.hook.seen = (step, text) => {
    const s = state.s;
    if (s && !s.setup.some((e) => e.step === step && e.message === text)) s.setup.push({ step, kind: "throw", message: text });
  };

  const attach = (g) => { surface.g = g; };

  const fit = ({ viewPt, backing }) => {
    const shrink = Math.min(1, MAX_CANVAS / Math.max(viewPt.w, viewPt.h) / backing);
    const canvas = surface.g.canvas;
    canvas.width = Math.max(1, Math.round(viewPt.w * backing * shrink));
    canvas.height = Math.max(1, Math.round(viewPt.h * backing * shrink));
    surface.s = Math.min(canvas.width / W, canvas.height / H);
    surface.ox = (canvas.width - W * surface.s) / 2;
    surface.oy = (canvas.height - H * surface.s) / 2;
    surface.g.setTransform(surface.s, 0, 0, surface.s, surface.ox, surface.oy);
    pen.setSurface(surface.s, surface.ox, surface.oy);
    return canvas.width / viewPt.w / surface.s;
  };
  const finish = () => { control.finish = true; };

  const load = async (m) => {
    control.finish = false;
    pen.setFloor(m.floorPt * fit(m));
    assets.setBase(m.packBase);
    const missing = await assets.use(m.slide.packs);
    const s = create(m, missing.map((key) => ({ step: 0, kind: "unknown-asset", message: `the pack ${key} did not load`, near: [] })));
    state.s = s;
    blank(s);
    return { report: report(s, -1) };
  };

  const add = (m) => {
    const s = state.s;
    const had = s.slide.parts.length, fresh = m.parts || [], room = Math.max(0, caps.SLIDE.parts - had);
    s.refused += Math.max(0, fresh.length - room);
    s.slide = { ...s.slide, parts: [...s.slide.parts, ...fresh.slice(0, room)] };
    s.strokes.push(...bound(m.ink, s.strokes));
    s.errors = s.errors.filter((e) => e.step < had);
    compose(s);
    for (const e of s.scene.values()) {
      const op = e.internal ? null : s.steps[e.step].ops[e.index];
      if (op) e.fn = op.fn;
      refresh(s, e);
    }
    return {};
  };

  const show = async (m) => {
    control.finish = false;
    if (!m.keep) scene3d.home();
    const s = state.s;
    await through(s, m.step);
    return { report: report(s, m.step) };
  };

  const play = async (m, placed) => {
    control.finish = false;
    scene3d.home();
    const s = state.s;
    if (s.shown !== m.step - 1 || s.applied !== m.step - 1) await through(s, m.step - 1);
    const started = performance.now();
    const raw = m.step < s.steps.length ? await applyStep(s, m.step) : null;
    if (m.step >= s.steps.length) s.errors.push({ step: m.step, kind: "throw", message: `the slide has no step ${m.step}` });
    const prepared = raw && await prepareStep(s, raw);
    const prepMs = prepared ? performance.now() - started : 0;
    if (prepared) finalDraw(s, prepared);
    s.shown = m.step;
    s.prepMs = prepMs;
    const reporting = performance.now();
    const made = report(s, m.step);
    placed({ report: made, prepMs: Math.round(prepMs), reportMs: Math.round(performance.now() - reporting), T: prepared ? prepared.T : 0 });
    if (prepared && s.motion && !m.quick && !s.manual && prepared.T > 0) {
      await animate(prepared, penRate(prepared.T, m));
      finalDraw(s, prepared);
    }
  };

  const settle = (s) => measured(s, () => s.prepared.draw(surface.g, s.prepared.T, true));

  const orbit = async (m) => {
    control.finish = false;
    const s = state.s;
    if (m.reset) scene3d.home(); else scene3d.turn(m.dx || 0, m.dy || 0, m.px || 0, m.py || 0, m.dz || 0);
    if (!s || !s.last || !s.prepared || s.shown < 0) return {};
    if (!m.end && !m.reset) {
      settle(s);
      return {};
    }
    const still = { ...s.last, T: 0, cam: () => s.last.cam(s.last.T), draw: (g, t, settled, omit) => s.last.draw(g, s.last.T, true, omit) };
    const prepared = await tags.prepare(still, s.carry && s.carry.map);
    s.prepared = prepared;
    s.placed = prepared.placed;
    s.carry = { cam: s.cam, map: prepared.carry };
    settle(s);
    return { report: report(s, s.shown) };
  };

  const frame = (t) => {
    const prepared = state.s && state.s.prepared;
    if (!prepared) return;
    prepared.draw(surface.g, Math.max(0, Math.min(prepared.T, t)));
  };

  const audit = (at, withPixels = true) => {
    const prepared = state.s && state.s.prepared;
    if (!prepared) return { texts: [] };
    const t = at == null ? prepared.T : Math.max(0, Math.min(prepared.T, at));
    pen.audit.list = [];
    pen.audit.on = true;
    try { prepared.draw(surface.g, t); } finally { pen.audit.on = false; }
    const texts = pen.audit.list;
    if (!withPixels) return { texts };
    run.noText = true;
    try { prepared.draw(surface.g, t); } finally { run.noText = false; }
    const shot = pixels();
    prepared.draw(surface.g, prepared.T);
    return { texts, ...shot };
  };

  const labels = () => {
    const s = state.s;
    if (!s || !s.placed) return { labels: [] };
    return { labels: [...s.placed].map(([key, p]) => ({ key, text: p.s, x: p.x, y: p.y, w: p.w, h: p.h, target: p.target, gap: p.gap, leader: !!p.leader, on: p.on })) };
  };

  const paths = () => {
    const s = state.s;
    if (!s) return { things: [], ink: [] };
    setCam(HOME);
    run.mode = "record";
    const things = [];
    try {
      for (const e of s.scene.values()) {
        if (e.internal) continue;
        const found = [];
        run.rec = kit.newRecord();
        try { drawThing(s, e, pen.tool(probe, null, found), e.T); } catch (error) { found.length = 0; } finally { run.rec = null; }
        things.push({ name: e.name, step: e.step, paths: found });
      }
    } finally { run.mode = "live"; }
    return { things, ink: s.strokes.map((b) => ({ id: b.id, before: b.before, pts: b.dense.map((p) => [r1(p[0]), r1(p[1])]) })) };
  };

  const pixels = () => {
    const { width, height } = surface.g.canvas;
    return { width, height, data: surface.g.getImageData(0, 0, width, height).data };
  };

  return { attach, finish, load, add, show, play, orbit, pixels, frame, audit, paths, labels };
})();
