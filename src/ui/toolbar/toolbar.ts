import "./toolbar.css";
import { el } from "../dom";
import { setTip } from "../tooltip";
import { icon } from "../icons";
import { BOARD_TOOLS, DIVIDER_AFTER, toolForKey, type BoardTool } from "./catalog";

export interface ToolbarState {
  tool: string;
}

export interface Toolbar {
  element: HTMLElement;
  tile: (id: string) => HTMLElement | null;
  set: (state: Partial<ToolbarState>) => void;
  state: () => ToolbarState;
  destroy: () => void;
}

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT");

export const createToolbar = (onTool: (id: string) => void, keys = true): Toolbar => {
  let state: ToolbarState = { tool: "selection" };
  const tiles = new Map<string, HTMLButtonElement>();

  const tile = (tool: BoardTool): HTMLButtonElement => {
    const button = el(
      "button",
      {
        class: "nomi-tool",
        attrs: { type: "button", "aria-label": tool.name },
        data: { tool: tool.id },
        on: {
          click: () => {
            onTool(tool.id);
          },
        },
      },
      el("span", { class: "nomi-tool-glyph" }, icon(tool.icon, { size: "l" })),
      tool.number === null
        ? null
        : el("span", { class: "nomi-tool-number", text: tool.number, attrs: { "aria-hidden": "true" } }),
    );
    setTip(button, tool.tooltip);
    tiles.set(tool.id, button);
    return button;
  };

  const element = el("div", {
    class: "nomi-bar-panel nomi-toolbar",
    attrs: { role: "toolbar", "aria-label": "Tools" },
  });
  for (const tool of BOARD_TOOLS) {
    element.append(tile(tool));
    if (tool.id === DIVIDER_AFTER) element.append(el("span", { class: "nomi-bar-divider" }));
  }

  const paint = () => {
    for (const tool of BOARD_TOOLS) {
      const button = tiles.get(tool.id);
      if (!button) continue;
      const on = tool.id === state.tool;
      button.dataset["on"] = String(on);
      button.setAttribute("aria-pressed", String(on));
    }
  };

  const keydown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isEditable(event.target)) return;
    const tool = toolForKey(event.key);
    if (!tool) return;
    event.preventDefault();
    onTool(tool.id);
  };
  if (keys) window.addEventListener("keydown", keydown);

  paint();
  return {
    element,
    tile: (id) => tiles.get(id) ?? null,
    set: (next) => {
      state = { ...state, ...next };
      paint();
    },
    state: () => state,
    destroy: () => {
      window.removeEventListener("keydown", keydown);
    },
  };
};
