import "./toolbar.css";
import { el } from "../dom";
import { setTip } from "../tooltip";
import { icon } from "../icons";
import { BAR_TOOLS, DIVIDER_AFTER, MORE_TOOLS, toolForKey, type BoardTool } from "./catalog";

export interface ToolbarState {
  tool: string;
  locked: boolean;
  unavailable: ReadonlySet<string>;
}

export interface Toolbar {
  element: HTMLElement;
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

export const SOON_TIP = "Coming soon";

export const createToolbar = (onTool: (id: string) => void, keys = true): Toolbar => {
  let state: ToolbarState = { tool: "selection", locked: false, unavailable: new Set() };
  let trayOpen = false;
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
      el("span", { class: "nomi-tool-glyph" }),
      tool.number === null
        ? null
        : el("span", { class: "nomi-tool-number", text: tool.number, attrs: { "aria-hidden": "true" } }),
    );
    tiles.set(tool.id, button);
    return button;
  };

  const divider = () => el("span", { class: "nomi-bar-divider" });
  const bar = el("div", {
    class: "nomi-bar-panel nomi-toolbar",
    attrs: { role: "toolbar", "aria-label": "Tools" },
  });
  for (const tool of BAR_TOOLS) {
    bar.append(tile(tool));
    if (tool.id === DIVIDER_AFTER) bar.append(divider());
  }
  const more = el(
    "button",
    {
      class: "nomi-tool nomi-tool-more",
      attrs: { type: "button", "aria-label": "More tools", "aria-haspopup": "true" },
      tip: "More tools",
    },
    el("span", { class: "nomi-tool-glyph" }, icon("chevronDown", { size: "l" })),
  );
  const tray = el("div", {
    class: "nomi-bar-panel nomi-toolbar-tray",
    attrs: { role: "toolbar", "aria-label": "More tools" },
  });
  tray.hidden = true;
  for (const tool of MORE_TOOLS) tray.append(tile(tool));
  bar.append(divider(), more);
  const element = el("div", { class: "nomi-toolbar-wrap" }, bar, tray);

  const paint = () => {
    for (const tool of [...BAR_TOOLS, ...MORE_TOOLS]) {
      const button = tiles.get(tool.id);
      if (!button) continue;
      const on = tool.id === "lock" ? state.locked : tool.id === state.tool;
      const unavailable = state.unavailable.has(tool.id);
      button.dataset["on"] = String(on);
      button.disabled = unavailable;
      button.setAttribute("aria-pressed", String(on));
      setTip(button, unavailable ? `${tool.name} — ${SOON_TIP}` : tool.tooltip);
      const glyph = button.querySelector(".nomi-tool-glyph");
      glyph?.replaceChildren(icon(on && tool.iconOn ? tool.iconOn : tool.icon, { size: "l" }));
    }
    const inTray = MORE_TOOLS.some((tool) => tool.id === state.tool);
    more.dataset["on"] = String(inTray || trayOpen);
    more.setAttribute("aria-expanded", String(trayOpen));
    tray.hidden = !trayOpen;
  };

  more.addEventListener("click", () => {
    trayOpen = !trayOpen;
    paint();
  });

  const keydown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isEditable(event.target)) return;
    const tool = toolForKey(event.key);
    if (!tool || state.unavailable.has(tool.id)) return;
    event.preventDefault();
    onTool(tool.id);
  };
  if (keys) window.addEventListener("keydown", keydown);

  paint();
  return {
    element,
    set: (next) => {
      const previous = state.tool;
      state = { ...state, ...next, ...(next.unavailable ? { unavailable: new Set(next.unavailable) } : {}) };
      if (state.tool !== previous) trayOpen = false;
      paint();
    },
    state: () => state,
    destroy: () => {
      window.removeEventListener("keydown", keydown);
    },
  };
};
