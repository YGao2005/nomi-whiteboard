import type { ModelTransport } from "../lesson/transport";
import { el } from "../ui/dom";
import { icon } from "../ui/icons";

export type StartStep = "board" | "mic" | "connect" | "join" | "plan" | "draw";

const ORDER: readonly StartStep[] = ["board", "mic", "connect", "join", "plan", "draw"];

export const STEP_TEXT: Record<StartStep, string> = {
  board: "Getting the board ready",
  mic: "Waiting for your microphone",
  connect: "Connecting your tutor",
  join: "Your tutor is joining",
  plan: "Nomi is planning the lesson",
  draw: "The first drawing is on the way",
};

type State = "now" | "done" | "failed";

export interface StartProgress {
  readonly element: HTMLElement;
  readonly over: boolean;
  begin(step: StartStep): void;
  done(step: StartStep): void;
  fail(step: StartStep, text: string, retry?: () => void): void;
  spoke(): void;
  drawing(what: "started" | "inked"): void;
  stop(): void;
}

export interface StartProgressOptions {
  note: (name: string, detail?: string) => void;
}

export const createStartProgress = (options: StartProgressOptions): StartProgress => {
  const states = new Map<StartStep, State>();
  const failed = new Map<StartStep, string>();
  const dots = el("span", { class: "nomi-start-dots" }, el("i"), el("i"), el("i"));
  const mark = el(
    "span",
    { class: "nomi-start-mark", attrs: { "aria-hidden": "true" } },
    dots,
    icon("toolDraw", { size: "s", weight: "s" }),
    icon("warning", { size: "s", weight: "s" }),
  );
  const text = el("span", { class: "nomi-start-text" });
  const retry = el("button", {
    class: "nomi-ghost nomi-control nomi-start-retry",
    text: "Try again",
    attrs: { type: "button" },
  });
  retry.hidden = true;
  const element = el(
    "div",
    { class: "nomi-start-line nomi-body", attrs: { role: "status", "aria-live": "polite" } },
    mark,
    text,
    retry,
  );
  element.hidden = true;
  let over = false;
  let stopped = false;
  let drawn: "no" | "started" | "inked" = "no";
  let shown: StartStep | null = null;

  const current = (): StartStep | null => {
    const broken = ORDER.find((step) => states.get(step) === "failed");
    if (broken) return broken;
    if (over) return drawn === "started" ? "draw" : null;
    return ORDER.find((step) => states.get(step) === "now") ?? shown;
  };

  const render = () => {
    const step = stopped ? null : current();
    element.hidden = step === null;
    if (step === null) return;
    const state = states.get(step) ?? "now";
    element.dataset["step"] = step;
    element.dataset["state"] = state === "done" && !over ? "now" : state;
    const words = failed.get(step) ?? STEP_TEXT[step];
    if (text.textContent === words) return;
    text.textContent = words;
    shown = step;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    text.animate(
      reduce
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "translateY(4px)", filter: "blur(2px)" },
            { opacity: 1, transform: "translateY(0)", filter: "blur(0)" },
          ],
      { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  };

  const set = (step: StartStep, state: State) => {
    const now = states.get(step);
    if (now === state || (now === "done" && state === "now")) return;
    if (state !== "failed") failed.delete(step);
    states.set(step, state);
    options.note(`start:${step}`, state);
    render();
  };

  return {
    element,
    get over() {
      return over;
    },
    begin(step) {
      if (!over) set(step, "now");
    },
    done(step) {
      if (!over) set(step, "done");
    },
    fail(step, words, again) {
      if (over) return;
      failed.set(step, words);
      states.delete(step);
      set(step, "failed");
      retry.hidden = again === undefined;
      if (!again) return;
      retry.onclick = () => {
        retry.hidden = true;
        options.note(`start:${step}`, "retry");
        again();
      };
      retry.focus();
    },
    spoke() {
      if (over) return;
      over = true;
      options.note("start:spoke");
      for (const [step, state] of states) if (state === "failed") states.set(step, "done");
      retry.hidden = true;
      render();
    },
    drawing(what) {
      if (drawn === "inked" || drawn === what) return;
      drawn = what;
      states.set("draw", what === "started" ? "now" : "done");
      options.note("start:draw", what === "started" ? "now" : "done");
      render();
    },
    stop() {
      stopped = true;
      render();
    },
  };
};

export const tapModel = (
  transport: ModelTransport,
  on: { opened: (first: boolean) => void; first: () => void },
): ModelTransport => {
  let opened = false;
  let first = false;
  return {
    ...(transport.complete ? { complete: transport.complete.bind(transport) } : {}),
    open: (call, sink) => {
      on.opened(!opened);
      opened = true;
      return transport.open(call, {
        budget: (low) => {
          sink.budget(low);
        },
        delta: (text) => {
          if (!first && text !== "") {
            first = true;
            on.first();
          }
          sink.delta(text);
        },
        end: () => {
          sink.end();
        },
        fail: (error) => {
          sink.fail(error);
        },
      });
    },
  };
};
