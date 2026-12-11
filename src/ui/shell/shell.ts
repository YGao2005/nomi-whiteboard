import { el } from "../dom";
import { installTooltips } from "../tooltip";
import { icon } from "../icons";
import { createToolbar, type Toolbar, type ToolbarState } from "../toolbar/toolbar";
import {
  createProperties,
  type Properties,
  type PropertiesEvents,
  type PropertiesState,
} from "../toolbar/properties";
import { createBoardMenu, type BoardMenu } from "./board-menu";
import { createCornerControls, type CornerControls, type CornerProps } from "./corner-controls";
import {
  createLessonDock,
  DOCK_WIDTH,
  type DockEvents,
  type DockState,
  type LessonDock,
} from "../dock/lesson-dock";
import type { TimelineEvents } from "../dock/timeline";
import { createTips, memoryStore, type TipStore, type Tips } from "../dock/tips";
import { createLessonPanel, type LessonPanel, type PanelView } from "./lesson-panel";

export interface ChromeEvents extends Partial<PropertiesEvents> {
  onTool: (id: string) => void;
  keys?: boolean;
}

export interface ChromeState extends ToolbarState, PropertiesState {
  canUndo: boolean;
  canRedo: boolean;
}

export interface ShellProps extends CornerProps {
  canvas: HTMLElement;
  onSend: (text: string, view: PanelView) => void;
  onTyping?: (typing: boolean) => void;
  dock?: Partial<DockEvents>;
  timeline?: Partial<TimelineEvents>;
  tips?: Tips;
  chrome?: ChromeEvents;
}

export interface Shell {
  element: HTMLElement;
  panel: LessonPanel;
  corner: CornerControls;
  dock: LessonDock;
  tips: Tips;
  boardMenu: BoardMenu | null;
  setDock: (state: Partial<DockState>) => void;
  setChrome: (state: Partial<ChromeState>) => void;
  setTitle: (text: string) => void;
  dockRoom: () => number;
  toolbar: Toolbar | null;
  properties: Properties | null;
  slots: {
    top: HTMLElement;
    topRight: HTMLElement;
    dock: HTMLElement;
    center: HTMLElement;
    right: HTMLElement;
  };
  destroy: () => void;
}

const SIDE = 16;
const RAISE = 52;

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
  chrome,
  onUndo,
  onRedo,
}: ShellProps): Shell => {
  const corner = createCornerControls({
    onFollow,
    onZoom,
    onBack,
    ...(onUndo ? { onUndo } : {}),
    ...(onRedo ? { onRedo } : {}),
    withMenu: chrome !== undefined,
  });
  const menu: BoardMenu | null = chrome ? createBoardMenu(onZoom) : null;
  const toolbar: Toolbar | null = chrome ? createToolbar(chrome.onTool, chrome.keys ?? true) : null;
  const properties: Properties | null =
    chrome?.onBrush && chrome.onColor && chrome.onDashed && chrome.onFill
      ? createProperties({
          onBrush: chrome.onBrush,
          onColor: chrome.onColor,
          onDashed: chrome.onDashed,
          onFill: chrome.onFill,
        })
      : null;
  const top = el("div", { class: "nomi-shell-top" });
  const topRight = el("div", { class: "nomi-shell-top-right" });
  const title = el("span", { class: "nomi-shell-title" });
  const titlebar = chrome ? el("div", { class: "nomi-shell-titlebar" }, title, topRight) : null;
  const dockSlot = el("div", { class: "nomi-shell-dock" });
  const center = el("div", { class: "nomi-shell-center" });
  const right = el("div", { class: "nomi-shell-right" });
  const toggle = el(
    "button",
    {
      class: "nomi-icon-button nomi-shell-toggle",
      attrs: { type: "button", "aria-label": "Open the transcript" },
      tip: "Open the transcript",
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
    el(
      "div",
      { class: "nomi-shell-row" },
      el("div", { class: "nomi-shell-left" }, corner.element),
      center,
      right,
    ),
  );
  const controls = el(
    "div",
    { class: "nomi-shell-controls" },
    top,
    titlebar ? null : topRight,
    menu ? el("div", { class: "nomi-shell-menu" }, menu.element) : null,
    toolbar ? el("div", { class: "nomi-shell-toolbar" }, toolbar.element) : null,
    properties ? el("div", { class: "nomi-shell-properties" }, properties.element) : null,
    toggle,
    bottom,
    dockSlot,
  );
  const stage = el("div", { class: "nomi-shell-stage" }, canvas, controls, titlebar);

  installTooltips();
  const root = el("div", { class: "nomi-shell" });
  if (chrome) root.dataset["chrome"] = "true";
  const dockBottom = () => {
    const covered = Number.parseFloat(root.style.getPropertyValue("--nomi-covered")) || 0;
    const room = root.clientWidth - covered;
    const card = Math.min(DOCK_WIDTH, room - 2 * SIDE);
    const raised = (room - card) / 2 < SIDE + corner.element.offsetWidth + SIDE / 2;
    return raised ? SIDE + RAISE : SIDE;
  };
  const placeDock = () => {
    root.style.setProperty("--nomi-dock-bottom", `${dockBottom().toString()}px`);
  };
  new ResizeObserver(placeDock).observe(root);
  const panel = createLessonPanel({
    drawing: stage,
    onSend,
    ...(onTyping ? { onTyping } : {}),
    onCovered: (width) => {
      root.style.setProperty("--nomi-covered", `${width.toString()}px`);
      root.dataset["covered"] = String(width > 0);
      placeDock();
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
  canvas.addEventListener(
    "pointerdown",
    () => {
      dock.composer.input.blur();
    },
    true,
  );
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
    boardMenu: menu,
    setDock: (state) => {
      dock.set(state);
      syncToggle();
    },
    setChrome: (state) => {
      toolbar?.set({
        ...(state.tool === undefined ? {} : { tool: state.tool }),
        ...(state.locked === undefined ? {} : { locked: state.locked }),
        ...(state.unavailable === undefined ? {} : { unavailable: state.unavailable }),
      });
      properties?.set({
        ...(state.tool === undefined ? {} : { tool: state.tool }),
        ...(state.selected === undefined ? {} : { selected: state.selected }),
        ...(state.brush === undefined ? {} : { brush: state.brush }),
        ...(state.color === undefined ? {} : { color: state.color }),
        ...(state.dashed === undefined ? {} : { dashed: state.dashed }),
        ...(state.fill === undefined ? {} : { fill: state.fill }),
      });
      if (state.canUndo !== undefined || state.canRedo !== undefined) {
        corner.setUndo(state.canUndo ?? false, state.canRedo ?? false);
      }
    },
    setTitle: (text) => {
      title.textContent = text;
    },
    dockRoom: () => (dock.element.hidden ? 0 : dockBottom() + dock.restHeight()),
    toolbar,
    properties,
    slots: { top, topRight, dock: dockSlot, center, right },
    destroy: () => {
      panel.destroy();
      dock.destroy();
      toolbar?.destroy();
      menu?.destroy();
    },
  };
};
