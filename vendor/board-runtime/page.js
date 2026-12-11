(() => {
  const INIT_TIMEOUT_MS = 20000;
  const SIZE = { w: 1280, h: 720 };
  const MAX_STOPS = 2;
  const PLAY_LIMITS = { speed: { min: 0.5, max: 8 }, within: { min: 0.25, max: 60 } };
  const PNG_PREFIX = "data:image/png;base64,";
  const stage = document.getElementById("stage");
  const look = (element, rules) => Object.assign(element.style, rules);
  look(document.documentElement, { margin: "0", background: "#fbfbf8", overflow: "hidden" });
  look(document.body, { margin: "0" });
  look(stage, { position: "fixed", inset: "0" });
  const watchdog = new Worker("watchdog.js");
  const packBase = location.protocol === "nomi-run:" ? "nomi-run://pack/" : new URL("../pack/", location.href).href;

  const run = { worker: null, armed: false, webgl: false, refs: 0, pending: new Map(), at: null, sentAt: 0, load: null, slideId: null, loaded: false, parts: 0, strokes: 0, skips: [], stopAfter: null, loadReply: null, report: null, turnable: false, shown: null, busy: 0, gap: 0, heard: 0, began: 0, lag: 0, workerGap: 0 };
  const PIXELS_TIMEOUT_MS = 20000;
  const stats = { starts: 0, stops: [], prepMs: 0, reportMs: 0, gaps: [] };
  let queue = Promise.resolve();

  const emit = (message) => {
    const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.board;
    if (handler) handler.postMessage(message);
    else if (board.onmessage) board.onmessage(message);
  };

  const emitReport = (id, report) => {
    run.report = report;
    run.turnable = report.things.some((thing) => thing.turnable);
    emit({ cmd: "report", id, report });
  };

  const settle = (message) => {
    const waiter = run.pending.get(message.ref);
    if (!waiter) return;
    run.pending.delete(message.ref);
    clearTimeout(waiter.timer);
    if (message.cmd === "failed") waiter.reject(new Error(message.error)); else waiter.resolve(message);
  };

  const fromWorker = (worker, message) => {
    if (worker !== run.worker) return;
    if (run.armed) {
      const now = performance.now();
      run.gap = Math.max(run.gap, now - run.heard);
      run.heard = now;
    }
    if (message.cmd === "beat") run.lag = Math.max(run.lag, performance.timeOrigin + performance.now() - message.at);
    if (message.cmd === "done") run.workerGap = Math.max(run.workerGap, message.beatGapMs || 0);
    if (message.cmd === "tick" || message.cmd === "beat") return;
    if (message.cmd === "at") { run.at = message; return; }
    if (message.cmd === "image") { serveImage(worker, message); return; }
    if (message.cmd === "placed") { const waiter = run.pending.get(message.ref); if (waiter && waiter.placed) waiter.placed(message); return; }
    if (message.cmd === "done") run.prof = message.prof || null;
    settle(message);
  };

  const serveImage = async (worker, { req, url }) => {
    let reply;
    try {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.src = url;
      await image.decode();
      const bitmap = await createImageBitmap(image);
      reply = [{ cmd: "bitmap", req, bitmap }, [bitmap]];
    } catch (error) {
      reply = [{ cmd: "bitmap", req, error: `${(error && error.message) || "the picture did not load"} ${url}` }, []];
    }
    if (worker === run.worker) worker.postMessage(...reply);
  };

  const stall = (worker, why, rule = null) => {
    if (worker !== run.worker) return;
    stats.stops.push({ why, rule, at: run.at, sinceCommandMs: performance.now() - run.sentAt, sinceHeardMs: performance.now() - run.heard, worker: run.workerGap, lag: run.lag });
    worker.terminate();
    run.worker = null;
    run.armed = false;
    run.loaded = false;
    watchdog.postMessage("stop");
    const error = Object.assign(new Error(`the board worker stopped: ${why}`), { stalled: true, why });
    for (const waiter of run.pending.values()) { clearTimeout(waiter.timer); waiter.reject(error); }
    run.pending.clear();
  };

  watchdog.onmessage = (event) => stall(run.worker, "runaway", event.data);

  const ask = (message, { transfer = [], timeoutMs = 0, placed = null } = {}) => new Promise((resolve, reject) => {
    const worker = run.worker;
    if (!worker) { reject(new Error("the board worker is not running")); return; }
    const ref = ++run.refs;
    const timer = timeoutMs ? setTimeout(() => stall(worker, "crash"), timeoutMs) : 0;
    run.pending.set(ref, { resolve, reject, timer, placed });
    worker.postMessage({ ...message, ref }, transfer);
  });

  const spawn = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE.w;
    canvas.height = SIZE.h;
    look(canvas, { display: "block", width: "100%", height: "100%", objectFit: "contain" });
    stage.replaceChildren(canvas);
    const surface = canvas.transferControlToOffscreen();
    const link = new MessageChannel();
    watchdog.postMessage({ link: link.port1 }, [link.port1]);
    const worker = new Worker("worker.js");
    run.worker = worker;
    worker.onmessage = (event) => fromWorker(worker, event.data);
    worker.onerror = () => stall(worker, "crash");
    const reply = await ask({ cmd: "init", canvas: surface, link: link.port2 }, { transfer: [surface, link.port2], timeoutMs: INIT_TIMEOUT_MS });
    run.webgl = reply.webgl;
    run.armed = true;
    run.heard = performance.now();
    watchdog.postMessage("go");
    stats.starts++;
  };

  const ensureWorker = async () => { if (!run.worker) await spawn(); };

  const ensureLoaded = async () => {
    if (run.loaded) return;
    const { slide, floorPt, viewPt, backing, motion } = run.load;
    const { manual } = test;
    if (manual) { run.armed = false; watchdog.postMessage("stop"); }
    run.loadReply = await ask({ cmd: "load", slide, floorPt, viewPt, backing, motion, manual, packBase, skips: run.skips, stopAfter: run.stopAfter });
    run.loaded = true;
    run.parts = slide.parts.length;
    run.strokes = (slide.ink || []).length;
    if (run.shown !== null) await ask({ cmd: "show", step: run.shown });
  };

  const grow = async () => {
    const { parts, ink = [] } = run.load.slide;
    if (run.parts >= parts.length && run.strokes >= ink.length) return;
    await ask({ cmd: "add", parts: parts.slice(run.parts), ink: ink.slice(run.strokes) });
    run.parts = parts.length;
    run.strokes = ink.length;
  };

  const culprit = (command) => {
    const at = run.at;
    if (at && at.part !== undefined) return { step: at.part, compose: true };
    if (at && at.step !== undefined) return { step: at.step, compose: false };
    return { step: command.step || 0, compose: command.cmd === "load" };
  };

  const exec = async (command, body) => {
    const hit = [];
    for (;;) {
      run.at = null;
      run.sentAt = performance.now();
      try {
        await ensureWorker();
        await ensureLoaded();
        return await body();
      } catch (error) {
        if (!error.stalled) throw error;
        const found = culprit(command);
        run.skips.push({ ...found, kind: error.why === "crash" ? "crash" : "runaway", message: `step ${found.step} stopped the board: ${error.why}` });
        hit.push(found.step);
        if (hit.length > MAX_STOPS) return null;
        if (hit.length === MAX_STOPS) run.stopAfter = Math.min(run.stopAfter ?? Infinity, Math.max(...hit));
      }
    }
  };

  const later = () => (run.stopAfter === null ? [] : [{ step: run.stopAfter + 1, kind: "skipped", message: `the steps after step ${run.stopAfter} were not run: an earlier step stopped the board` }]);

  const stopped = (command, extra = []) => ({
    v: 1, step: Math.max(0, command.step || 0), size: { w: SIZE.w, h: SIZE.h }, view: { x: 0, y: 0, w: SIZE.w, h: SIZE.h }, views: [{ x: 0, y: 0, w: SIZE.w, h: SIZE.h }],
    things: [], light: null, credits: [], checks: ["floor", "tag-size", "lit-side", "too-many-tags", "label-on-ink", "label-on-part", "label-pointer"].map((id) => ({ id, ok: true })),
    errors: [...run.skips, ...later(), ...extra].map((skip) => ({ step: skip.step, kind: skip.kind, message: skip.message })), webgl: run.webgl, ink: [],
  });

  const noteGap = (command) => {
    stats.gaps.push({ cmd: command.cmd, step: command.step, ms: Math.round(run.gap), total: Math.round(performance.now() - run.began), worker: run.workerGap, lag: Math.round(run.lag), prof: run.prof });
    run.prof = null;
    if (stats.gaps.length > 60) stats.gaps.shift();
  };

  const encode = ({ data, width, height }) => {
    const copy = document.createElement("canvas");
    copy.width = width;
    copy.height = height;
    copy.getContext("2d").putImageData(new ImageData(data, width, height), 0, 0);
    const url = copy.toDataURL("image/png");
    if (!url.startsWith(PNG_PREFIX)) throw new Error("the picture of the board could not be made");
    return url.slice(PNG_PREFIX.length);
  };

  const handle = async (command, turn) => {
    run.gap = 0;
    run.lag = 0;
    run.workerGap = 0;
    run.heard = performance.now();
    run.began = run.heard;
    if (command.cmd === "snapshot") {
      const png = await exec(command, async () => {
        watchdog.postMessage("stop");
        try {
          return encode(await ask({ cmd: "pixels" }, { timeoutMs: PIXELS_TIMEOUT_MS }));
        } finally {
          if (run.worker) { run.heard = performance.now(); watchdog.postMessage("go"); }
        }
      });
      if (png) emit({ cmd: "snapshot", id: command.id, png }); else emitReport(command.id, stopped(command));
      return;
    }
    if (command.cmd === "load") {
      run.load = command;
      run.shown = null;
      run.skips = [];
      run.stopAfter = null;
      run.loaded = false;
      await exec(command, async () => null);
      noteGap(command);
      emitReport(command.id, run.loaded ? run.loadReply.report : stopped(command));
      return;
    }
    if (command.cmd === "add") {
      const slide = run.load.slide;
      run.load = { ...run.load, slide: { ...slide, parts: [...slide.parts, ...(command.parts || [])], ink: [...(slide.ink || []), ...(command.ink || [])] } };
      await exec(command, grow);
      noteGap(command);
      return;
    }
    if (command.cmd === "orbit") {
      if (turn) turn.started = true;
      const answers = command.end || command.reset;
      if (!run.turnable) {
        if (answers) emitReport(command.id, run.report || stopped(command));
        return;
      }
      const moves = turn || fold(zero(), command);
      const reply = await exec(command, () => ask({ cmd: "orbit", dx: moves.dx, dy: moves.dy, px: moves.px, py: moves.py, dz: moves.dz, end: !!command.end, reset: !!command.reset }));
      noteGap(command);
      if (answers) emitReport(command.id, reply && reply.report ? reply.report : stopped(command));
      return;
    }
    const placed = (message) => {
      stats.prepMs = message.prepMs;
      stats.T = message.T;
      stats.reportMs = message.reportMs;
      emitReport(command.id, message.report);
    };
    const reply = await exec(command, () => ask({ cmd: command.cmd, step: command.step, speed: command.speed ?? 1, within: command.within, keep: !!command.keep, quick: run.busy > 1 }, { placed: command.cmd === "play" ? placed : null }));
    noteGap(command);
    if (reply) run.shown = command.step;
    if (command.cmd === "show") emitReport(command.id, reply ? reply.report : stopped(command));
    else {
      if (!reply) emitReport(command.id, stopped(command));
      emit({ cmd: "played", id: command.id, step: command.step });
    }
  };

  const failed = (command, error) => {
    if (command.cmd === "add") { console.error(error); return; }
    if (command.cmd === "orbit" && !command.end && !command.reset) return;
    emitReport(command.id, stopped(command, [{ step: command.step || 0, kind: "throw", message: String(error && error.message || error) }]));
    if (command.cmd === "play") emit({ cmd: "played", id: command.id, step: command.step });
  };

  const playFault = (command) => {
    for (const [name, { min, max }] of Object.entries(PLAY_LIMITS)) {
      const value = command[name];
      if (value === undefined || (typeof value === "number" && value >= min && value <= max)) continue;
      return { step: command.step || 0, kind: "throw", message: `the ${name} of a play must be a number from ${min} to ${max}` };
    }
    return null;
  };

  const refuse = (command, fault) => {
    emit({ cmd: "report", id: command.id, report: stopped(command, [fault]) });
    emit({ cmd: "played", id: command.id, step: command.step });
  };

  let turning = null;
  const AXES = ["dx", "dy", "px", "py", "dz"];
  const zero = () => Object.fromEntries(AXES.map((axis) => [axis, 0]));
  const fold = (into, command) => { for (const axis of AXES) into[axis] += command[axis] || 0; return into; };

  const receive = (command) => {
    const fault = command.cmd === "play" ? playFault(command) : null;
    if (fault) { queue = queue.then(() => refuse(command, fault)); return; }
    if (command.cmd === "load") run.slideId = command.id;
    else if (command.cmd === "add" && command.id !== run.slideId) return;
    const move = command.cmd === "orbit" && !command.end && !command.reset;
    if (move && !run.turnable) return;
    if (move && turning && !turning.started) {
      fold(turning, command);
      return;
    }
    const turn = move ? { ...fold(zero(), command), started: false } : null;
    turning = turn;
    if (run.busy && run.worker) run.worker.postMessage({ cmd: "finish" });
    run.busy++;
    queue = queue.then(() => handle(command, turn)).catch((error) => failed(command, error)).finally(() => { run.busy--; });
  };

  const revive = () => (queue = queue.then(() => (run.load ? exec({ cmd: "revive" }, async () => null) : ensureWorker())).catch(() => null));

  const inspect = async (message) => {
    for (let tries = 0; ; tries++) {
      if (!run.worker || (run.load && !run.loaded)) await revive();
      try {
        return await ask(message);
      } catch (error) {
        if (!error.stalled || tries >= MAX_STOPS) throw error;
      }
    }
  };

  const pixels = () => inspect({ cmd: "pixels" });

  const test = {
    manual: false,
    frame: async (t) => ask({ cmd: "frame", t }),
    audit: async (t, pixels = true) => { await queue; return inspect({ cmd: "audit", t, pixels }); },
    paths: async () => { await queue; return inspect({ cmd: "paths" }); },
  };
  const board = window.board = { receive, onmessage: null, pixels, stats, test };

  queue = ensureWorker().then(() => emit({ cmd: "ready", webgl: run.webgl })).catch((error) => console.error(error));
})();
