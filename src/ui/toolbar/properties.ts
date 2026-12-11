import "./toolbar.css";
import { el } from "../dom";
import { setTip } from "../tooltip";
import { icon, type IconName } from "../icons";
import { INK_NAMES, INK_VARIABLES, propertiesFor, type PropertySections } from "./catalog";

export const WIDTH_SAMPLES = [
  { name: "Thin", px: 1.5 },
  { name: "Medium", px: 3 },
  { name: "Bold", px: 5 },
] as const;

export type Brush = "pen" | "highlighter";

export interface PropertiesState {
  tool: string;
  selected: number;
  brush: Brush;
  color: number;
  dashed: boolean;
  fill: number | null;
  width: number;
}

export interface PropertiesEvents {
  onBrush?: (brush: Brush) => void;
  onColor: (index: number) => void;
  onDashed: (dashed: boolean) => void;
  onFill: (index: number | null) => void;
  onWidth?: (index: number) => void;
  onDelete?: () => void;
}

export interface Properties {
  element: HTMLElement;
  set: (state: Partial<PropertiesState>) => void;
  sections: () => PropertySections | null;
}

export const createProperties = (events: PropertiesEvents): Properties => {
  let state: PropertiesState = {
    tool: "selection",
    selected: 0,
    brush: "pen",
    color: 0,
    dashed: false,
    fill: null,
    width: 1,
  };
  const element = el("div", {
    class: "nomi-bar-panel nomi-properties",
    attrs: { role: "group", "aria-label": "Properties" },
  });
  let shown: PropertySections | null = null;

  const pick = (button: HTMLButtonElement, name: string, on: boolean, action: () => void) => {
    button.className = "nomi-pick";
    button.type = "button";
    setTip(button, name);
    button.setAttribute("aria-label", name);
    button.setAttribute("aria-pressed", String(on));
    button.dataset["on"] = String(on);
    button.addEventListener("click", action);
    return button;
  };
  const tile = (glyph: IconName, name: string, on: boolean, action: () => void) =>
    pick(el("button", {}, icon(glyph)), name, on, action);
  const swatch = (variable: string | null, name: string, on: boolean, action: () => void) =>
    pick(
      el(
        "button",
        {},
        el("span", {
          class: variable === null ? "nomi-swatch nomi-swatch-none" : "nomi-swatch",
          attrs: { style: variable === null ? "" : `background: var(${variable})` },
        }),
      ),
      name,
      on,
      action,
    );
  const section = (title: string, ...tiles: HTMLElement[]) =>
    el(
      "div",
      { class: "nomi-property-section" },
      el("span", {
        class: "nomi-caption nomi-property-title",
        text: title,
        attrs: { "aria-hidden": "true" },
      }),
      el("div", { class: "nomi-property-row" }, ...tiles),
    );
  const sample = (dashed: boolean) =>
    el("span", { class: dashed ? "nomi-line-sample nomi-line-dashed" : "nomi-line-sample" });

  const paint = () => {
    shown = propertiesFor(state.tool, state.selected, events.onBrush !== undefined);
    element.hidden = shown === null;
    if (shown === null) {
      element.replaceChildren();
      return;
    }
    const parts: HTMLElement[] = [];
    if (shown.brush) {
      parts.push(
        section(
          "Brush",
          tile("edit", "Pen", state.brush === "pen", () => {
            events.onBrush?.("pen");
          }),
          tile("editLine", "Highlighter", state.brush === "highlighter", () => {
            events.onBrush?.("highlighter");
          }),
        ),
      );
    }
    if (shown.stroke) {
      parts.push(
        section(
          "Stroke",
          ...INK_VARIABLES.map((variable, index) =>
            swatch(variable, `${INK_NAMES[index] ?? ""} ink`, state.color === index, () => {
              events.onColor(index);
            }),
          ),
        ),
      );
    }
    if (shown.fill) {
      parts.push(
        section(
          "Fill",
          swatch(null, "No fill", state.fill === null, () => {
            events.onFill(null);
          }),
          ...INK_VARIABLES.map((variable, index) =>
            swatch(variable, `${INK_NAMES[index] ?? ""} fill`, state.fill === index, () => {
              events.onFill(index);
            }),
          ),
        ),
      );
    }
    if (shown.width && events.onWidth) {
      const onWidth = events.onWidth;
      parts.push(
        section(
          "Stroke width",
          ...WIDTH_SAMPLES.map((sample, index) => {
            const line = el("span", {
              class: "nomi-width-sample",
              attrs: { style: `height: ${sample.px.toString()}px` },
            });
            return pick(el("button", {}, line), sample.name, state.width === index, () => {
              onWidth(index);
            });
          }),
        ),
      );
    }
    if (shown.style) {
      const solid = el("button", {}, sample(false));
      const dashed = el("button", {}, sample(true));
      parts.push(
        section(
          "Stroke style",
          pick(solid, "Solid line", !state.dashed, () => {
            events.onDashed(false);
          }),
          pick(dashed, "Dashed line", state.dashed, () => {
            events.onDashed(true);
          }),
        ),
      );
    }
    if (shown.remove && events.onDelete) {
      const onDelete = events.onDelete;
      const remove = tile("trash", "Delete", false, onDelete);
      setTip(remove, "Delete — ⌫");
      parts.push(section("Actions", remove));
    }
    element.replaceChildren(...parts);
  };
  paint();
  return {
    element,
    set: (next) => {
      state = { ...state, ...next };
      paint();
    },
    sections: () => shown,
  };
};
