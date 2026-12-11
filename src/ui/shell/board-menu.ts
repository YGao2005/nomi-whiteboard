import "../toolbar/toolbar.css";
import { el } from "../dom";
import { icon } from "../icons";
import type { ZoomAction } from "./corner-controls";

export interface BoardMenu {
  element: HTMLElement;
  setUndoTurn: (undo: (() => void) | null) => void;
  setSession: (items: readonly (readonly [string, () => void])[]) => void;
  destroy: () => void;
}

const ITEMS: [ZoomAction, string][] = [
  ["fit", "Zoom to fit"],
  ["selection", "Zoom to selection"],
  ["actual", "Zoom to 100%"],
];

export const createBoardMenu = (onZoom: (action: ZoomAction) => void): BoardMenu => {
  const list = el("div", { class: "nomi-menu-list", attrs: { role: "menu" } });
  const button = el(
    "button",
    {
      class: "nomi-menu-button",
      attrs: {
        type: "button",
        "aria-label": "Board menu",
        "aria-haspopup": "menu",
        "aria-expanded": "false",
      },
      tip: "Menu",
    },
    icon("menu", { size: "l" }),
  );
  const element = el("div", { class: "nomi-bar-panel nomi-menu-wrap" }, button, list);
  const close = () => {
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  const item = (label: string, action: () => void) =>
    el("button", {
      class: "nomi-menu-item nomi-control",
      text: label,
      attrs: { type: "button", role: "menuitem" },
      on: {
        click: () => {
          close();
          action();
        },
      },
    });
  let undoTurn: (() => void) | null = null;
  const lessonHeading = el("div", {
    class: "nomi-menu-heading",
    text: "Lesson",
    attrs: { role: "presentation" },
  });
  const undoItem = item("Undo Nomi's turn", () => {
    undoTurn?.();
  });
  const viewHeading = el("div", {
    class: "nomi-menu-heading",
    text: "View",
    attrs: { role: "presentation" },
  });
  const session = el("div", { class: "nomi-menu-group", attrs: { role: "presentation" } });
  list.replaceChildren(
    session,
    lessonHeading,
    undoItem,
    viewHeading,
    ...ITEMS.map(([action, label]) =>
      item(label, () => {
        onZoom(action);
      }),
    ),
  );
  const setUndoTurn = (undo: (() => void) | null) => {
    undoTurn = undo;
    lessonHeading.hidden = undo === null;
    undoItem.hidden = undo === null;
    viewHeading.hidden = undo === null;
  };
  setUndoTurn(null);
  close();
  button.addEventListener("click", () => {
    const open = list.hidden;
    list.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  });
  const outside = (event: PointerEvent) => {
    if (!list.hidden && event.target instanceof Node && !element.contains(event.target)) close();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !list.hidden) close();
  };
  window.addEventListener("pointerdown", outside);
  window.addEventListener("keydown", escape);
  const setSession = (items: readonly (readonly [string, () => void])[]) => {
    session.replaceChildren(...items.map(([label, action]) => item(label, action)));
  };
  return {
    element,
    setUndoTurn,
    setSession,
    destroy: () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    },
  };
};
