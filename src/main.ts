import "./ui/tokens.css";
import "./ui/ui.css";
import "./style.css";
import { Viewport } from "./canvas/viewport";
import { BoardHost } from "./host/board-host";
import { loadDeck } from "./replay/deck";
import { Replay, type ReplayStatus } from "./replay/replay";
import { createShell } from "./ui/shell/shell";

const params = new URLSearchParams(location.search);
const speed = Number(params.get("speed") ?? "1");
const deckName = params.get("deck") ?? "lesson-replay";

const app = document.getElementById("app");
if (!app) throw new Error("the page has no app element");

const viewport = new Viewport();
let replay: Replay | null = null;
let following = true;

const shell = createShell({
  canvas: viewport.element,
  onFollow: (on) => {
    following = on;
    if (replay) replay.follow = on;
    shell.corner.setFollowing(on);
  },
  onZoom: (action) => {
    const rect = viewport.element.getBoundingClientRect();
    const x = rect.width / 2;
    const y = rect.height / 2;
    if (action === "fit") replay?.fitAll();
    else if (action === "actual") viewport.zoomAt(1 / viewport.view.zoom, x, y);
    else viewport.zoomAt(action === "in" ? 1.25 : 0.8, x, y);
    if (action !== "fit") userMoved();
  },
  onBack: () => undefined,
  onSend: (text) => {
    const id = `person-${(shell.panel.transcript.lines().length + 1).toString()}`;
    shell.panel.transcript.set([...shell.panel.transcript.lines(), { id, who: "person", text }]);
    shell.panel.chat.set([...shell.panel.chat.turns(), { id, who: "person", text }]);
  },
});
const notice = document.createElement("span");
notice.className = "nomi-pill";
notice.setAttribute("role", "status");
shell.slots.top.append(notice);
app.append(shell.element);

const userMoved = () => {
  following = false;
  if (replay) replay.follow = false;
  shell.corner.setFollowing(false);
};

new MutationObserver(() => {
  shell.corner.setPercent(viewport.view.zoom * 100);
}).observe(viewport.element, { attributes: true, attributeFilter: ["data-zoom"] });

const show = (status: ReplayStatus) => {
  app.dataset["replay"] = status.state;
  app.dataset["slide"] = String(status.slide);
  app.dataset["step"] = String(status.step);
  app.dataset["things"] = String(status.things);
  app.dataset["errors"] = String(status.errors);
  app.dataset["failedChecks"] = String(status.failedChecks);
  app.dataset["problems"] = status.problems.join(" | ");
  notice.textContent = status.message;
};

const start = async () => {
  const deck = await loadDeck(deckName);
  replay = new Replay(viewport, new BoardHost(), deck, { speed }, show);
  replay.follow = following;
  viewport.onUserMove = userMoved;
  if (params.get("frames") === "1") Object.assign(window, { nomiFrames: replay.frames });
  await replay.run();
};

if (params.get("lesson") === "1") {
  void import("./lesson/page/page").then(({ runLessonPage }) => runLessonPage(app, params));
} else if (params.get("live") === "1") {
  void import("./lesson/live").then(({ runLive }) => runLive(app, params));
} else {
  start().catch((error: unknown) => {
    show({
      state: "error",
      slide: 0,
      step: 0,
      things: 0,
      errors: 0,
      failedChecks: 0,
      problems: [],
      message: error instanceof Error ? error.message : String(error),
    });
  });
}
