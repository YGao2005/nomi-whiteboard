import { el } from "../dom";
import { icon, type IconName } from "../icons";
import { STATUS_LABELS, type LessonStatus } from "./status";

export interface StatusPillProps {
  onMute: (on: boolean) => void;
}

export interface StatusPill {
  element: HTMLElement;
  set: (status: LessonStatus, hears: boolean) => void;
}

const SYMBOLS: Partial<Record<LessonStatus, IconName>> = {
  muted: "microphoneOff",
  thinking: "hourglass",
  drawing: "edit",
  talking: "waveform",
  paused: "pause",
};

const wave = () =>
  el(
    "span",
    { class: "nomi-wave" },
    ...[0, 1, 2, 3].map((n) =>
      el("span", { class: "nomi-wave-bar", attrs: { style: `--nomi-wave-index: ${n.toString()}` } }),
    ),
  );

export const createStatusPill = ({ onMute }: StatusPillProps): StatusPill => {
  const slot = el("span", { class: "nomi-status-symbol" });
  const label = el("span", { class: "nomi-status-label" });
  const key = el("kbd", { class: "nomi-inline-key", text: "M", attrs: { "aria-label": "M key" } });
  const element = el("button", { class: "nomi-status-pill", attrs: { type: "button" } }, slot, label, key);
  let status: LessonStatus = "none";
  element.addEventListener("click", () => {
    if (element.dataset["mutable"] === "true") onMute(status !== "muted");
  });
  return {
    element,
    set: (next, hears) => {
      status = next;
      element.hidden = next === "none";
      element.dataset["status"] = next;
      element.dataset["live"] = String(next === "listening");
      element.dataset["mutable"] = String(hears);
      element.disabled = !hears;
      key.hidden = !hears;
      label.textContent = STATUS_LABELS[next];
      const symbol = SYMBOLS[next];
      slot.replaceChildren(next === "listening" ? wave() : icon(symbol ?? "microphone"));
      const muted = next === "muted";
      element.title = hears ? (muted ? "Unmute (M)" : "Mute (M)") : STATUS_LABELS[next];
      element.setAttribute("aria-label", hears ? (muted ? "Unmute" : "Mute") : STATUS_LABELS[next]);
      element.setAttribute("aria-description", STATUS_LABELS[next]);
    },
  };
};
