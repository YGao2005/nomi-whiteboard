const WINDOW_MS = 800;
const LOOP_MS = 5000;
const POLL_MS = 25;
let armed = false;
let lastBeat = 0;
let lastTick = 0;
let probedAt = 0;
let stalled = false;

let link = null;

const heard = (tick) => {
  const now = performance.now();
  if (!armed) lastTick = now;
  armed = true;
  lastBeat = now;
  stalled = false;
  if (tick) lastTick = now;
};

onmessage = (event) => {
  const message = event.data;
  if (message === "stop") {
    armed = false;
    probedAt = 0;
    return;
  }
  if (typeof message === "object") {
    if (link) link.close();
    link = message.link;
    probedAt = 0;
    link.onmessage = (signal) => {
      if (!armed) return;
      if (signal.data === "pong") probedAt = 0;
      heard(signal.data === "tick");
    };
    return;
  }
  heard(message === "tick");
};

setInterval(() => {
  if (!armed || stalled) return;
  const now = performance.now();
  if (link && !probedAt) {
    probedAt = now;
    link.postMessage("ping");
  }
  const unanswered = !link || now - probedAt > WINDOW_MS;
  const rule = unanswered && now - lastBeat > WINDOW_MS ? "beat" : now - lastTick > LOOP_MS ? "tick" : null;
  if (!rule) return;
  stalled = true;
  postMessage(rule);
}, POLL_MS);
