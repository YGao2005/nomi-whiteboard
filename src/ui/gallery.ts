import "./tokens.css";
import "./ui.css";
import "./gallery.css";
import { el } from "./dom";
import { ICON_NAMES, icon } from "./icons";
import figma from "./figma-tokens.json";
import type { FaceLook, FaceSize } from "../tavus/face";
import { FIXTURES, dockFixture, shellFixture } from "./fixtures";

const params = new URLSearchParams(location.search);
const theme = params.get("theme");
if (theme === "dark") document.documentElement.dataset["theme"] = "dark";

const COLORS = [
  "background",
  "sidebar",
  "surface",
  "control-fill",
  "hover-fill",
  "selected-fill",
  "divider",
  "control-edge",
  "field",
  "field-edge",
  "text-primary",
  "text-secondary",
  "text-tertiary",
  "text-disabled",
  "primary-fill",
  "on-primary",
  "secondary-fill",
  "disabled-fill",
  "success",
  "warning",
  "error",
  "link",
  "inactive-fill",
];

const TYPES = [
  ["h1", "Heading one"],
  ["h2", "Heading two"],
  ["h3", "Heading three"],
  ["body", "Body text reads like this."],
  ["secondary-body", "Secondary body text."],
  ["caption", "Caption"],
  ["label", "Label"],
  ["button-text", "Button text"],
  ["control", "Control"],
  ["answer-serif", "Answer serif text."],
  ["meta", "meta 11 mono"],
  ["display-1", "Display"],
] as const;

const section = (title: string, ...children: Node[]) =>
  el(
    "section",
    { class: "gallery-section", data: { section: title.toLowerCase() } },
    el("h2", { class: "nomi-h3", text: title }),
    ...children,
  );

const colors = section(
  "Colors",
  el(
    "div",
    { class: "gallery-swatches" },
    ...COLORS.map((name) =>
      el(
        "div",
        { class: "gallery-swatch", data: { token: name } },
        el("span", { class: "gallery-chip", attrs: { style: `background: var(--nomi-${name})` } }),
        el("span", { class: "nomi-caption", text: name }),
      ),
    ),
  ),
);

const types = section(
  "Type",
  ...TYPES.map(([name, sample]) =>
    el(
      "div",
      { class: "gallery-type", data: { type: name } },
      el("span", { class: "nomi-meta gallery-name", text: name }),
      el("span", { class: `nomi-${name}`, text: sample }),
    ),
  ),
);

const spacing = section(
  "Spacing and radii",
  el(
    "div",
    { class: "gallery-row" },
    ...Object.keys(figma.Spacing).map((name) =>
      el("span", {
        class: "gallery-space",
        data: { space: name.toLowerCase() },
        attrs: { style: `width: var(--nomi-space-${name.toLowerCase()})` },
      }),
    ),
  ),
  el(
    "div",
    { class: "gallery-row" },
    ...["xs", "s", "m", "l", "xl"].map((name) =>
      el("span", {
        class: "gallery-radius",
        data: { radius: name },
        attrs: { style: `border-radius: var(--nomi-radius-${name})` },
      }),
    ),
  ),
);

const shadows = section(
  "Shadows",
  el(
    "div",
    { class: "gallery-row" },
    ...["panel", "menu", "card"].map((name) =>
      el("span", {
        class: "gallery-shadow",
        data: { shadow: name },
        attrs: { style: `box-shadow: var(--nomi-shadow-${name})` },
      }),
    ),
  ),
);

const icons = section(
  "Icons",
  el(
    "div",
    { class: "gallery-icons" },
    ...ICON_NAMES.map((name) =>
      el(
        "div",
        { class: "gallery-icon", data: { icon: name } },
        icon(name, { size: "l", weight: "m" }),
        icon(name),
        el("span", { class: "nomi-caption", text: name }),
      ),
    ),
  ),
);

const root = document.getElementById("ui");
if (!root) throw new Error("the page has no ui element");
const fixture = params.get("fixture");
const shellView = params.get("shell");
const dockScenario = params.get("dock");
if (fixture !== null) {
  const build = FIXTURES[fixture];
  if (!build) throw new Error(`no fixture ${fixture}`);
  root.append(build());
} else if (dockScenario !== null) {
  root.append(
    dockFixture(
      dockScenario,
      params.get("tip"),
      params.get("timeline"),
      params.get("chrome") === "1",
      params.get("face") === null
        ? null
        : {
            size: (params.get("face") ?? "full") as FaceSize,
            look: (params.get("look") ?? "idle") as FaceLook,
          },
      params.get("chat"),
    ),
  );
} else if (shellView === "transcript" || shellView === "chat") {
  root.append(shellFixture());
} else {
  root.append(el("main", { class: "gallery" }, colors, types, spacing, shadows, icons));
}
void document.fonts.ready.then(() => {
  document.documentElement.dataset["fonts"] = "ready";
});
