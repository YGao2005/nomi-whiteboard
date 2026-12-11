import "../toolbar/toolbar.css";
import { el } from "../dom";

export interface LessonStepsState {
  step: string | null;
  stepKey: string | null;
  skipped: readonly string[];
}

export interface LessonSteps {
  element: HTMLElement;
  set: (state: LessonStepsState) => void;
}

export const STEP_ORDER = ["warmup", "prime", "learn", "teach", "practice", "check", "wrap"] as const;

export const createLessonSteps = (): LessonSteps => {
  const label = el("span", { class: "nomi-meta nomi-lesson-step" });
  const bar = el(
    "span",
    { class: "nomi-step-bar", attrs: { role: "img" } },
    ...STEP_ORDER.map((name) => el("span", { class: "nomi-step-segment", data: { step: name } })),
  );
  const element = el("div", { class: "nomi-lesson-steps" }, bar, label);
  return {
    element,
    set: ({ step, stepKey, skipped }) => {
      const at = stepKey === null ? -1 : STEP_ORDER.indexOf(stepKey as (typeof STEP_ORDER)[number]);
      bar.hidden = at < 0;
      bar.setAttribute("aria-label", step ?? "");
      STEP_ORDER.forEach((name, index) => {
        const segment = bar.children[index];
        if (segment instanceof HTMLElement) {
          segment.dataset["state"] = skipped.includes(name)
            ? "skipped"
            : index < at
              ? "done"
              : index === at
                ? "current"
                : "ahead";
        }
      });
      label.hidden = step === null;
      label.textContent = step ?? "";
    },
  };
};
