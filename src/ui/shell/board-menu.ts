import "../toolbar/toolbar.css";
import { el } from "../dom";
import { icon } from "../icons";
import type { ZoomAction } from "./corner-controls";

export interface BoardMenu {
  element: HTMLElement;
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
        title: "Board menu",
        "aria-haspopup": "menu",
        "aria-expanded": "false",
      },
    },
    icon("menu", { size: "l" }),
  );
  const element = el("div", { class: "nomi-bar-panel nomi-menu-wrap" }, button, list);
  const close = () => {
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  list.replaceChildren(
    ...ITEMS.map(([action, label]) =>
      el("button", {
        class: "nomi-menu-item nomi-control",
        text: label,
        attrs: { type: "button", role: "menuitem" },
        on: {
          click: () => {
            close();
            onZoom(action);
          },
        },
      }),
    ),
  );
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
  return {
    element,
    destroy: () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    },
  };
};
