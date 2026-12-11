importScripts("three.min.js", "run.js", "caps.js", "ink.js", "pen.js", "tags.js", "assets.js", "scene3d.js", "kit.js", "engine.js");

const TICK_MS = 33;
const BEAT_MS = 20;
let chain = Promise.resolve();
let lastBeat = 0;

let lastCall = 0;
let worstGap = 0;
let link = null;
const signal = (kind) => { if (link) link.postMessage(kind); };

Board.beat = () => {
  const now = performance.now();
  if (lastCall) worstGap = Math.max(worstGap, now - lastCall);
  lastCall = now;
  if (now - lastBeat < BEAT_MS) return;
  lastBeat = now;
  signal("beat");
  postMessage({ cmd: "beat", at: performance.timeOrigin + now });
};
Board.progress = (info) => {
  signal("tick");
  postMessage({ cmd: "at", ...info });
};

const waiting = new Map();
let requests = 0;
Board.bitmap = (url) => new Promise((resolve, reject) => {
  const req = ++requests;
  waiting.set(req, { resolve, reject });
  postMessage({ cmd: "image", req, url });
});

const handlers = {
  init: (m) => {
    link = m.link;
    link.onmessage = () => link.postMessage("pong");
    Board.engine.attach(m.canvas.getContext("2d"));
    return { webgl: Board.scene3d.init() };
  },
  load: (m) => Board.engine.load(m),
  add: (m) => Board.engine.add(m),
  show: (m) => Board.engine.show(m),
  play: (m) => Board.engine.play(m, (payload) => postMessage({ cmd: "placed", ref: m.ref, ...payload })),
  orbit: (m) => Board.engine.orbit(m),
  frame: (m) => { Board.engine.frame(m.t); return Board.engine.pixels(); },
  audit: (m) => Board.engine.audit(m.t, m.pixels !== false),
  paths: () => Board.engine.paths(),
  labels: () => Board.engine.labels(),
};

const reply = (m, result, began = performance.now()) => {
  const beatGapMs = Math.round(worstGap);
  worstGap = 0;
  lastCall = 0;
  const prof = Object.fromEntries(Object.entries(Board.prof).map(([name, value]) => [name, Math.round(value)]));
  prof.handled = Math.round(performance.now() - began);
  Board.prof = {};
  postMessage({ cmd: "done", ref: m.ref, ...result, beatGapMs, prof }, result && result.data ? [result.data.buffer] : []);
};

onmessage = (event) => {
  const m = event.data;
  if (m.cmd === "pixels") {
    reply(m, Board.engine.pixels());
    return;
  }
  if (m.cmd === "bitmap") {
    const waiter = waiting.get(m.req);
    waiting.delete(m.req);
    if (m.error) waiter.reject(new Error(m.error)); else waiter.resolve(m.bitmap);
    return;
  }
  if (m.cmd === "finish") {
    Board.engine.finish();
    return;
  }
  chain = chain.then(async () => {
    try {
      const began = performance.now();
      Board.prof = {};
      reply(m, await handlers[m.cmd](m), began);
    } catch (error) {
      postMessage({ cmd: "failed", ref: m.ref, error: Board.caps.text((error && error.message) || error, "message") });
    }
  });
};

addEventListener("error", (event) => { if (event.error instanceof Board.late.Late) event.preventDefault(); });
addEventListener("unhandledrejection", (event) => { if (event.reason instanceof Board.late.Late) event.preventDefault(); });

setInterval(() => {
  signal("tick");
  postMessage({ cmd: "tick" });
}, TICK_MS);
