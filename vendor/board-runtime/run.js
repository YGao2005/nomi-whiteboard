self.Board = {};

Board.run = {
  mode: "live",
  rec: null,
  measure: null,
  cam: { cx: 640, cy: 366, z: 1 },
  home: true,
  homeZ: 1,
  panning: false,
  quiet: false,
  persist: false,
  thing: "",
  owned: null,
  step: 0,
  strokes: [],
  call: 0,
  calls: 0,
  made: { things: 0, meshes: 0, canvases: 0 },
  live: 0,
};

Board.late = (() => {
  class Late extends Error {}
  const text = "drawing after the part ended: draw inside the draw function and use its t argument for motion";
  const hook = { seen: () => {} };
  const check = (step) => {
    if (Board.run.live > 0) return;
    hook.seen(step === undefined ? Board.run.step : step, text);
    throw new Late(text);
  };
  const during = (f) => {
    Board.run.live++;
    try { return f(); } finally { Board.run.live--; }
  };
  return { Late, hook, check, during };
})();

Board.beat = () => {};
Board.prof = {};
Board.lap = (name, since) => { Board.prof[name] = (Board.prof[name] || 0) + performance.now() - since; };
Board.breathe = (() => {
  const SLICE_MS = 30;
  const channel = new MessageChannel();
  const waiting = [];
  channel.port1.onmessage = () => waiting.shift()();
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise((resolve) => { waiting.push(resolve); channel.port2.postMessage(0); });
    since = performance.now();
  };
})();
Board.progress = () => {};
Board.bitmap = () => Promise.reject(new Error("this board has no image route"));

Board.math = (() => {
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ease = (s) => { s = clamp(s); return s * s * (3 - 2 * s); };
  const lerp = (a, b, s) => a + (b - a) * s;
  const seg = (t, a, b) => ease((t - a) / (b - a));
  return { clamp, ease, lerp, seg };
})();

Board.clock = (() => {
  const EPOCH = 1767225600000;
  const state = { ms: 0, random: () => 0 };

  const hashText = (text) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  const mix = (a, b) => {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ b;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return (h ^ (h >>> 15)) >>> 0;
  };
  const mulberry = (seed) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const at = (seed, name, ms) => {
    state.random = mulberry(mix(seed, hashText(name)));
    state.ms = ms;
  };
  const nowMs = () => EPOCH + Math.round(state.ms);

  const SandboxMath = Object.create(Math, { random: { value: () => state.random() } });
  function SandboxDate(...args) {
    if (!new.target) return new Date(nowMs()).toString();
    return Reflect.construct(Date, args.length ? args : [nowMs()], new.target);
  }
  SandboxDate.prototype = Date.prototype;
  SandboxDate.now = nowMs;
  SandboxDate.parse = Date.parse;
  SandboxDate.UTC = Date.UTC;
  const sandboxPerformance = { now: () => state.ms, timeOrigin: EPOCH };

  return { at, Math: SandboxMath, Date: SandboxDate, performance: sandboxPerformance };
})();
