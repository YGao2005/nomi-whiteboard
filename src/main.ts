import "./style.css";
import { Viewport } from "./canvas/viewport";
import { BoardHost } from "./host/board-host";
import { loadDeck } from "./replay/deck";
import { Replay, type ReplayStatus } from "./replay/replay";

const params = new URLSearchParams(location.search);
const speed = Number(params.get("speed") ?? "1");
const deckName = params.get("deck") ?? "lesson-replay";

const app = document.getElementById("app");
if (!app) throw new Error("the page has no app element");

const bar = document.createElement("header");
bar.className = "bar";
const title = document.createElement("span");
title.className = "bar-title";
title.textContent = "Nomi whiteboard";
const state = document.createElement("span");
state.className = "bar-state";
state.setAttribute("role", "status");
const fit = document.createElement("button");
fit.textContent = "Fit all";
const follow = document.createElement("button");
follow.textContent = "Follow";
follow.setAttribute("aria-pressed", "true");
bar.append(title, state, fit, follow);

const viewport = new Viewport();
app.append(bar, viewport.element);

const show = (status: ReplayStatus) => {
  app.dataset["replay"] = status.state;
  app.dataset["slide"] = String(status.slide);
  app.dataset["step"] = String(status.step);
  app.dataset["things"] = String(status.things);
  app.dataset["errors"] = String(status.errors);
  app.dataset["failedChecks"] = String(status.failedChecks);
  app.dataset["problems"] = status.problems.join(" | ");
  state.textContent = status.message;
};

const start = async () => {
  const deck = await loadDeck(deckName);
  const replay = new Replay(viewport, new BoardHost(), deck, { speed }, show);
  viewport.onUserMove = () => {
    replay.follow = false;
    follow.setAttribute("aria-pressed", "false");
  };
  fit.addEventListener("click", () => {
    replay.fitAll();
  });
  follow.addEventListener("click", () => {
    replay.follow = !replay.follow;
    follow.setAttribute("aria-pressed", String(replay.follow));
  });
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
