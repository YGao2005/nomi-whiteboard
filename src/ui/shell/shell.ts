import { el } from "../dom";
import { icon } from "../icons";
import { createCornerControls, type CornerControls, type CornerProps } from "./corner-controls";
import { createLessonPanel, type LessonPanel, type PanelView } from "./lesson-panel";

export interface ShellProps extends CornerProps {
  canvas: HTMLElement;
  onSend: (text: string, view: PanelView) => void;
  onTyping?: (typing: boolean) => void;
}

export interface Shell {
  element: HTMLElement;
  panel: LessonPanel;
  corner: CornerControls;
  slots: { top: HTMLElement; dock: HTMLElement; center: HTMLElement; right: HTMLElement };
  destroy: () => void;
}

export const createShell = ({ canvas, onFollow, onZoom, onBack, onSend, onTyping }: ShellProps): Shell => {
  const corner = createCornerControls({ onFollow, onZoom, onBack });
  const top = el("div", { class: "nomi-shell-top" });
  const dock = el("div", { class: "nomi-shell-dock" });
  const center = el("div", { class: "nomi-shell-center" });
  const right = el("div", { class: "nomi-shell-right" });
  const toggle = el(
    "button",
    {
      class: "nomi-icon-button nomi-shell-toggle",
      attrs: { type: "button", "aria-label": "Open the transcript", title: "Open the transcript" },
      data: { style: "square" },
      on: {
        click: () => {
          panel.open();
        },
      },
    },
    icon("panelRight"),
  );
  const bottom = el(
    "div",
    { class: "nomi-shell-bottom" },
    dock,
    el(
      "div",
      { class: "nomi-shell-row" },
      el("div", { class: "nomi-shell-left" }, corner.element),
      center,
      right,
    ),
  );
  const controls = el("div", { class: "nomi-shell-controls" }, top, toggle, bottom);
  const stage = el("div", { class: "nomi-shell-stage" }, canvas, controls);

  const root = el("div", { class: "nomi-shell" });
  const panel = createLessonPanel({
    drawing: stage,
    onSend,
    ...(onTyping ? { onTyping } : {}),
    onCovered: (width) => {
      root.style.setProperty("--nomi-covered", `${width.toString()}px`);
      root.dataset["covered"] = String(width > 0);
    },
  });
  root.append(panel.element);
  root.dataset["covered"] = "false";
  panel.model.subscribe(() => {
    toggle.hidden = panel.model.isOpen;
  });

  return { element: root, panel, corner, slots: { top, dock, center, right }, destroy: panel.destroy };
};
