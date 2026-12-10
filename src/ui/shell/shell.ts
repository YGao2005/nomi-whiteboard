import { el } from "../dom";
import { icon } from "../icons";
import { createCornerControls, type CornerControls, type CornerProps } from "./corner-controls";
import { createLessonDock, type DockEvents, type DockState, type LessonDock } from "../dock/lesson-dock";
import type { TimelineEvents } from "../dock/timeline";
import { createTips, memoryStore, type TipStore, type Tips } from "../dock/tips";
import { createLessonPanel, type LessonPanel, type PanelView } from "./lesson-panel";

export interface ShellProps extends CornerProps {
  canvas: HTMLElement;
  onSend: (text: string, view: PanelView) => void;
  onTyping?: (typing: boolean) => void;
  dock?: Partial<DockEvents>;
  timeline?: Partial<TimelineEvents>;
  tips?: Tips;
}

export interface Shell {
  element: HTMLElement;
  panel: LessonPanel;
  corner: CornerControls;
  dock: LessonDock;
  tips: Tips;
  setDock: (state: Partial<DockState>) => void;
  slots: { top: HTMLElement; dock: HTMLElement; center: HTMLElement; right: HTMLElement };
  destroy: () => void;
}

const browserStore = (): TipStore => {
  try {
    return window.localStorage;
  } catch {
    return memoryStore();
  }
};

export const createShell = ({
  canvas,
  onFollow,
  onZoom,
  onBack,
  onSend,
  onTyping,
  dock: dockEvents = {},
  timeline = {},
  tips = createTips(browserStore()),
}: ShellProps): Shell => {
  const corner = createCornerControls({ onFollow, onZoom, onBack });
  const top = el("div", { class: "nomi-shell-top" });
  const dockSlot = el("div", { class: "nomi-shell-dock" });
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
    dockSlot,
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
  const dock = createLessonDock({
    tips,
    timeline,
    onSubmit: (text) => {
      onSend(text, "chat");
    },
    onAnswer: () => undefined,
    onHint: () => undefined,
    onMute: () => undefined,
    onTranscript: () => {
      panel.open("transcript");
    },
    onDropHeard: () => undefined,
    onDraw: () => undefined,
    onDone: () => undefined,
    onNotice: () => undefined,
    onTyping: (on) => {
      onTyping?.(on);
    },
    onFocusBoard: () => {
      canvas.focus();
    },
    ...dockEvents,
  });
  dockSlot.append(dock.element);
  const syncToggle = () => {
    toggle.hidden = panel.model.isOpen || dock.state().running;
  };
  panel.model.subscribe(syncToggle);
  syncToggle();

  return {
    element: root,
    panel,
    corner,
    dock,
    tips,
    setDock: (state) => {
      dock.set(state);
      syncToggle();
    },
    slots: { top, dock: dockSlot, center, right },
    destroy: () => {
      panel.destroy();
      dock.destroy();
    },
  };
};
