import { Viewport } from "../../canvas/viewport";
import { load } from "../brain";
import { RealClock } from "../clock";
import { LessonController } from "../controller/controller";
import { ClockSpeaker } from "../controller/speakers";
import { memoryStore } from "../controller/rules";
import { ReplayTransport } from "../transport";
import type { Fixtures } from "../types";
import { PlainBoard, PlainStage } from "./plain-board";

const files = import.meta.glob("./decks/*/*.jsonl", {
  query: "?raw",
  import: "default",
});

const deckFiles = async (name: string): Promise<Fixtures> => {
  const found = Object.entries(files).filter(([path]) => path.includes(`/decks/${name}/`));
  if (found.length === 0) throw new Error(`no replay deck named ${name}`);
  return Promise.all(
    found.map(async ([path, read]): Promise<[string, string]> => [
      path.replace(/^.*\//, "").replace(/\.jsonl$/, ""),
      await read(),
    ]),
  );
};

declare global {
  interface Window {
    lessonPage?: { controller: LessonController; stage: PlainStage; board: PlainBoard };
  }
}

export const runLessonPage = async (app: HTMLElement, search: URLSearchParams): Promise<LessonController> => {
  const deck = search.get("deck") ?? "caching-draw";
  const lineMs = Number(search.get("lineMs") ?? "60");
  const wordMs = Number(search.get("wordMs") ?? "30");
  const set = (key: string, value: string) => {
    app.dataset[key] = value;
  };
  set("lesson", "starting");
  set("error", "");
  const viewport = new Viewport();
  app.replaceChildren(viewport.element);
  const board = new PlainBoard(viewport);
  const clock = new RealClock();
  await load();
  const stage = new PlainStage(board);
  const controller = new LessonController({
    clock,
    transport: new ReplayTransport({ fixtures: await deckFiles(deck), clock, lineMs }),
    board,
    stage,
    speaker: new ClockSpeaker(clock, wordMs),
    store: memoryStore(),
    onFatal: (error) => {
      set("lesson", "error");
      set("error", error.message);
    },
  });
  const show = () => {
    const { state } = controller;
    set("lesson", state.lane);
    set("frames", state.frames.map((frame) => frame.id).join(","));
    set("question", String(state.questionOpen));
    const debug = controller.debugState();
    set("notes", (debug["notes"] as string[]).join(" | "));
    set("onCanvas", String(debug["onCanvas"]));
    set("ended", state.endedHow ?? "");
    set("played", String(stage.history.length));
  };
  window.lessonPage = { controller, stage, board };
  controller.subscribe(show);
  controller.start({ kind: "lesson", concept: "caching", conceptual: true });
  show();
  return controller;
};
