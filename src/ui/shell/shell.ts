import type { Room } from "../../canvas/viewport";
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
import { createLessonPanel, type LessonPanel } from "./lesson-panel";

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
  onSend: (text: string) => void;
  onTyping?: (typing: boolean) => void;
  dock?: Partial<DockEvents>;
  timeline?: Partial<TimelineEvents>;
  micLevel?: () => number | null;
  tips?: Tips;
  chrome?: ChromeEvents;
}

export interface Shell {
  element: HTMLElement;
  panel: LessonPanel;
  corner: CornerControls;
  dock: LessonDock;
  boardMenu: BoardMenu | null;
  tips: Tips;
  setDock: (state: Partial<DockState>) => void;
  setChrome: (state: Partial<ChromeState>) => void;
  setTitle: (text: string) => void;
  boardRoom: () => Room;
  toolbar: Toolbar | null;
  properties: Properties | null;
  slots: {
    top: HTMLElement;
    topRight: HTMLElement;
    lessonBar: HTMLElement;
    face: HTMLElement;
    dock: HTMLElement;
    center: HTMLElement;
    right: HTMLElement;
  };
  destroy: () => void;
}

const SIDE = 16;
const GAP = 8;
const TOGGLE = 28;
const PANEL_MIN = 160;
const COMPACT_HEIGHT = 720;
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
  micLevel,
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
    chrome?.onColor && chrome.onDashed && chrome.onFill
      ? createProperties({
          onColor: chrome.onColor,
          onDashed: chrome.onDashed,
          onFill: chrome.onFill,
          ...(chrome.onBrush ? { onBrush: chrome.onBrush } : {}),
          ...(chrome.onWidth ? { onWidth: chrome.onWidth } : {}),
          ...(chrome.onDelete ? { onDelete: chrome.onDelete } : {}),
        })
      : null;
  const top = el("div", { class: "nomi-shell-top" });
  const topRight = el("div", { class: "nomi-shell-top-right" });
  const title = el("span", { class: "nomi-shell-title" });
  const titlebar = chrome ? el("div", { class: "nomi-shell-titlebar" }, title, topRight) : null;
  const dockSlot = el("div", { class: "nomi-shell-dock" });
  const lessonBar = el("div", { class: "nomi-shell-lessonbar" });
  const faceSlot = el("div", { class: "nomi-shell-face" });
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
  const menuSlot = menu ? el("div", { class: "nomi-shell-menu" }, menu.element) : null;
  const toolbarSlot = toolbar ? el("div", { class: "nomi-shell-toolbar" }, toolbar.element) : null;
  const controls = el(
    "div",
    { class: "nomi-shell-controls" },
    top,
    titlebar ? null : topRight,
    menuSlot,
    toolbarSlot,
    lessonBar,
    faceSlot,
    properties ? el("div", { class: "nomi-shell-properties" }, properties.element) : null,
    toggle,
    bottom,
    dockSlot,
  );
  const stage = el("div", { class: "nomi-shell-stage" }, canvas, controls, titlebar);

  installTooltips();
  const root = el("div", { class: "nomi-shell" });
  if (chrome) root.dataset["chrome"] = "true";
  const px = (value: number) => `${Math.round(value).toString()}px`;
  const dockBottom = () => {
    const room = root.clientWidth;
    const card = Math.min(DOCK_WIDTH, room - 2 * SIDE);
    const raised = (room - card) / 2 < SIDE + corner.element.offsetWidth + SIDE / 2;
    return raised ? SIDE + RAISE : SIDE;
  };
  const placeChrome = () => {
    const room = root.clientWidth;
    root.style.setProperty("--nomi-dock-bottom", px(dockBottom()));
    const width = toolbar?.element.offsetWidth ?? 0;
    const after = menu ? SIDE + menu.element.offsetWidth + GAP : SIDE;
    const before = room - SIDE - lessonBar.offsetWidth - (lessonBar.offsetWidth > 0 ? GAP : 0) - width;
    root.style.setProperty("--nomi-toolbar-left", px(Math.min(Math.max((room - width) / 2, after), before)));
    const barBottom = lessonBar.offsetHeight > 0 ? lessonBar.offsetTop + lessonBar.offsetHeight : 0;
    const above = barBottom > 0 ? barBottom : SIDE + TOGGLE;
    root.style.setProperty("--nomi-face-top", px(above + GAP));
    const compact =
      chrome !== undefined &&
      panel.model.isOpen &&
      faceSlot.childElementCount > 0 &&
      root.clientHeight < COMPACT_HEIGHT;
    root.dataset["chatCompact"] = String(compact);
    const faceBottom = !compact && faceSlot.offsetHeight > 0 ? faceSlot.offsetTop + faceSlot.offsetHeight : 0;
    const panelTop = Math.max(barBottom, faceBottom) + (titlebar?.offsetHeight ?? 0);
    root.style.setProperty("--nomi-panel-top", px(panelTop));
    const height = root.clientHeight;
    const cardTop = dock.element.hidden
      ? height
      : dock.element.getBoundingClientRect().top - root.getBoundingClientRect().top;
    const clear = dock.element.hidden ? SIDE : height - cardTop + GAP;
    const roomy = height - panelTop - 2 * GAP - PANEL_MIN;
    root.style.setProperty("--nomi-panel-bottom", px(Math.max(SIDE, Math.min(clear, roomy))));
  };
  new ResizeObserver(placeChrome).observe(root);
  new ResizeObserver(placeChrome).observe(lessonBar);
  new ResizeObserver(placeChrome).observe(faceSlot);
  const panel = createLessonPanel({
    drawing: stage,
    ...(chrome ? {} : { onSend, ...(onTyping ? { onTyping } : {}) }),
  });
  root.append(panel.element);
  const dock = createLessonDock({
    tips,
    timeline,
    ...(micLevel ? { level: micLevel } : {}),
    onSubmit: (text) => {
      onSend(text);
    },
    onAnswer: () => undefined,
    onHint: () => undefined,
    onMute: () => undefined,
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
    onCatchUp: () => {
      onFollow(true);
    },
    onLost: () => undefined,
    ...dockEvents,
  });
  dockSlot.append(dock.element);
  new ResizeObserver(placeChrome).observe(dock.element);
  canvas.addEventListener(
    "pointerdown",
    () => {
      dock.composer.input.blur();
    },
    true,
  );
  const closeOnEscape = (event: KeyboardEvent) => {
    const target = event.target;
    const editing =
      target instanceof HTMLElement &&
      (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA");
    if (event.key !== "Escape" || editing || !panel.model.isOpen) return;
    panel.close();
  };
  if (chrome) window.addEventListener("keydown", closeOnEscape);
  const syncToggle = () => {
    toggle.hidden = panel.model.isOpen || dock.state().running;
  };
  panel.model.subscribe(syncToggle);
  panel.model.subscribe(placeChrome);
  syncToggle();

  return {
    element: root,
    panel,
    corner,
    dock,
    boardMenu: menu,
    tips,
    setDock: (state) => {
      const shown = !dock.element.hidden;
      dock.set(state);
      syncToggle();
      if (shown === dock.element.hidden) placeChrome();
    },
    setChrome: (state) => {
      toolbar?.set({
        ...(state.tool === undefined ? {} : { tool: state.tool }),
      });
      properties?.set({
        ...(state.tool === undefined ? {} : { tool: state.tool }),
        ...(state.selected === undefined ? {} : { selected: state.selected }),
        ...(state.brush === undefined ? {} : { brush: state.brush }),
        ...(state.color === undefined ? {} : { color: state.color }),
        ...(state.dashed === undefined ? {} : { dashed: state.dashed }),
        ...(state.fill === undefined ? {} : { fill: state.fill }),
        ...(state.width === undefined ? {} : { width: state.width }),
      });
      if (state.canUndo !== undefined || state.canRedo !== undefined) {
        corner.setUndo(state.canUndo ?? false, state.canRedo ?? false);
      }
    },
    setTitle: (text) => {
      title.textContent = text;
    },
    boardRoom: () => {
      const frame = root.getBoundingClientRect();
      const above = (toolbarSlot ? [menuSlot, toolbarSlot, lessonBar] : [top, topRight]).flatMap((part) =>
        part && part.offsetHeight > 0 ? [part.getBoundingClientRect().bottom] : [],
      );
      const restTop = frame.bottom - dockBottom() - dock.restHeight();
      const cardTop = dock.element.hidden
        ? restTop
        : Math.min(dock.element.getBoundingClientRect().top, restTop);
      const face = faceSlot.getBoundingClientRect();
      return {
        top: Math.max(frame.top, ...above) + GAP,
        bottom: cardTop - GAP,
        avoid:
          face.width > 0 && face.height > 0
            ? [{ x: face.left - GAP, y: face.top - GAP, w: face.width + 2 * GAP, h: face.height + 2 * GAP }]
            : [],
      };
    },
    toolbar,
    properties,
    slots: { top, topRight, lessonBar, face: faceSlot, dock: dockSlot, center, right },
    destroy: () => {
      window.removeEventListener("keydown", closeOnEscape);
      panel.destroy();
      dock.destroy();
      toolbar?.destroy();
      menu?.destroy();
    },
  };
};
