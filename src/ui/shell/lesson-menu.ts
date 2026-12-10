import "../toolbar/toolbar.css";
import { el } from "../dom";
import { icon } from "../icons";

export interface LessonMenuState {
  paused: boolean;
  voice: boolean;
  captions: boolean;
  canUndoTurn: boolean;
  step: string | null;
  stepKey: string | null;
  skipped: readonly string[];
}

export interface LessonMenuEvents {
  onPause: () => void;
  onContinue: () => void;
  onVoice: (on: boolean) => void;
  onCaptions: (on: boolean) => void;
  onShowTips: () => void;
  onUndoTurn: () => void;
  onEnd: () => void;
}

export interface LessonMenu {
  element: HTMLElement;
  set: (state: Partial<LessonMenuState>) => void;
  destroy: () => void;
}

export const STEP_ORDER = ["warmup", "prime", "learn", "teach", "practice", "check", "wrap"] as const;

export const createLessonMenu = (events: LessonMenuEvents): LessonMenu => {
  let state: LessonMenuState = {
    paused: false,
    voice: true,
    captions: true,
    canUndoTurn: false,
    step: null,
    stepKey: null,
    skipped: [],
  };
  const step = el("span", { class: "nomi-meta nomi-lesson-step" });
  const bar = el(
    "span",
    { class: "nomi-step-bar", attrs: { role: "img" } },
    ...STEP_ORDER.map((name) => el("span", { class: "nomi-step-segment", data: { step: name } })),
  );
  const button = el(
    "button",
    {
      class: "nomi-icon-button",
      attrs: {
        type: "button",
        "aria-label": "Lesson menu",
        title: "Lesson menu",
        "aria-haspopup": "menu",
        "aria-expanded": "false",
      },
    },
    icon("more"),
  );
  const list = el("div", { class: "nomi-menu-list nomi-lesson-menu-list", attrs: { role: "menu" } });
  const confirm = el(
    "div",
    { class: "nomi-lesson-confirm", attrs: { role: "alertdialog", "aria-label": "End this lesson?" } },
    el("span", { class: "nomi-secondary-body", text: "End this lesson?" }),
    el("button", {
      class: "nomi-secondary-button nomi-control",
      text: "Keep going",
      attrs: { type: "button" },
      on: {
        click: () => {
          paint();
        },
      },
    }),
    el("button", {
      class: "nomi-primary-button nomi-control",
      text: "End lesson",
      attrs: { type: "button" },
      on: {
        click: () => {
          events.onEnd();
        },
      },
    }),
  );
  confirm.hidden = true;
  const wrap = el(
    "div",
    { class: "nomi-lesson-menu" },
    bar,
    step,
    el("div", { class: "nomi-menu-wrap" }, button, list),
    confirm,
  );

  const close = () => {
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  const item = (text: string, action: () => void) =>
    el("button", {
      class: "nomi-menu-item nomi-control",
      text,
      attrs: { type: "button", role: "menuitem" },
      on: {
        click: () => {
          close();
          action();
        },
      },
    });

  const paint = () => {
    confirm.hidden = true;
    button.parentElement?.removeAttribute("hidden");
    const at = state.stepKey === null ? -1 : STEP_ORDER.indexOf(state.stepKey as (typeof STEP_ORDER)[number]);
    bar.hidden = at < 0;
    bar.setAttribute("aria-label", state.step ?? "");
    STEP_ORDER.forEach((name, index) => {
      const segment = bar.children[index];
      if (segment instanceof HTMLElement) {
        segment.dataset["state"] = state.skipped.includes(name)
          ? "skipped"
          : index < at
            ? "done"
            : index === at
              ? "current"
              : "ahead";
      }
    });
    step.hidden = state.step === null;
    step.textContent = state.step ?? "";
    list.replaceChildren(
      item(state.paused ? "Continue" : "Pause", () => {
        if (state.paused) events.onContinue();
        else events.onPause();
      }),
      item(state.voice ? "Stop speaking" : "Speak aloud", () => {
        events.onVoice(!state.voice);
      }),
      ...(state.voice
        ? [
            item(state.captions ? "Hide captions" : "Show captions", () => {
              events.onCaptions(!state.captions);
            }),
          ]
        : []),
      item("Show tips again", events.onShowTips),
      ...(state.canUndoTurn ? [item("Undo Nomi's turn", events.onUndoTurn)] : []),
      item("End lesson", () => {
        button.parentElement?.setAttribute("hidden", "");
        confirm.hidden = false;
      }),
    );
  };

  close();
  paint();
  button.addEventListener("click", () => {
    const open = list.hidden;
    list.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  });
  const outside = (event: PointerEvent) => {
    if (!list.hidden && event.target instanceof Node && !wrap.contains(event.target)) close();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !list.hidden) close();
  };
  window.addEventListener("pointerdown", outside);
  window.addEventListener("keydown", escape);

  return {
    element: wrap,
    set: (next) => {
      state = { ...state, ...next };
      if (confirm.hidden) paint();
    },
    destroy: () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    },
  };
};
