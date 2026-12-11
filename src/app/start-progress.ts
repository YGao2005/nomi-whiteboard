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

export interface StartProgress {
  readonly element: HTMLElement;
  readonly hint: HTMLElement;
  readonly over: boolean;
  begin(step: StartStep): void;
  done(step: StartStep): void;
  fail(step: StartStep, text: string, retry?: () => void): void;
  spoke(): void;
  drawing(what: "started" | "inked"): void;
}

export interface StartProgressOptions {
  onLeave: () => void;
  note: (name: string, detail?: string) => void;
}

export const createStartProgress = (options: StartProgressOptions): StartProgress => {
  const rows = new Map<StartStep, HTMLLIElement>();
  const list = el("ol", { class: "nomi-app-steps", attrs: { "aria-live": "polite" } });
  const retry = el("button", {
    class: "nomi-primary-button nomi-control nomi-app-retry",
    text: "Try again",
    attrs: { type: "button" },
  });
  retry.hidden = true;
  const element = el("div", { class: "nomi-app-progress" }, list, retry);
  element.hidden = true;
  const hint = el(
    "p",
    { class: "nomi-app-board-hint nomi-secondary-body", attrs: { role: "status" } },
    icon("toolDraw", { size: "s", weight: "s" }),
    el("span", { text: STEP_TEXT.draw }),
  );
  hint.hidden = true;
  let over = false;
  let drawn: "no" | "started" | "inked" = "no";

  const row = (step: StartStep): HTMLLIElement => {
    const found = rows.get(step);
    if (found) return found;
    const made = el(
      "li",
      { class: "nomi-app-step nomi-body", data: { step, state: "now" } },
      el(
        "span",
        { class: "nomi-app-step-mark", attrs: { "aria-hidden": "true" } },
        icon("check", { size: "s", weight: "s" }),
        icon("warning", { size: "s", weight: "s" }),
      ),
      el("span", { class: "nomi-app-step-text", text: STEP_TEXT[step] }),
    );
    rows.set(step, made);
    const after = ORDER.slice(ORDER.indexOf(step) + 1)
      .map((later) => rows.get(later))
      .find((later) => later !== undefined);
    list.insertBefore(made, after ?? null);
    element.hidden = false;
    return made;
  };

  const set = (step: StartStep, state: "now" | "done" | "failed") => {
    const target = row(step);
    if (target.dataset["state"] === state || target.dataset["state"] === "failed") return;
    target.dataset["state"] = state;
    options.note(`start:${step}`, state);
  };

  return {
    element,
    hint,
    get over() {
      return over;
    },
    begin(step) {
      if (over || rows.has(step)) return;
      set(step, "now");
    },
    done(step) {
      if (over) return;
      set(step, "done");
    },
    fail(step, text, again) {
      if (over) return;
      set(step, "failed");
      const target = row(step);
      const words = target.querySelector(".nomi-app-step-text");
      words?.replaceChildren(text);
      if (!again) return;
      retry.hidden = false;
      retry.onclick = () => {
        retry.hidden = true;
        target.dataset["state"] = "now";
        words?.replaceChildren(STEP_TEXT[step]);
        options.note(`start:${step}`, "retry");
        again();
      };
      retry.focus();
    },
    spoke() {
      if (over) return;
      over = true;
      options.note("start:spoke");
      options.onLeave();
    },
    drawing(what) {
      if (drawn === "inked" || drawn === what) return;
      if (what === "started") this.begin("draw");
      else this.done("draw");
      drawn = what;
      hint.hidden = drawn !== "started";
    },
  };
};

export const tapModel = (
  transport: ModelTransport,
  on: { opened: () => void; first: () => void },
): ModelTransport => {
  let opened = false;
  let first = false;
  return {
    ...(transport.complete ? { complete: transport.complete.bind(transport) } : {}),
    open: (call, sink) => {
      if (!opened) {
        opened = true;
        on.opened();
      }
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
