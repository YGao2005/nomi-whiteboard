import "../toolbar/toolbar.css";
import { el } from "../dom";
import { setTip } from "../tooltip";
import { icon, type IconName } from "../icons";

export type ZoomAction = "out" | "in" | "actual" | "fit" | "selection";

export interface CornerProps {
  onFollow: (on: boolean) => void;
  onZoom: (action: ZoomAction) => void;
  onBack: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  withMenu?: boolean;
}

export interface CornerControls {
  element: HTMLElement;
  setFollowing: (following: boolean) => void;
  setPercent: (percent: number) => void;
  setBack: (visible: boolean) => void;
  setZoomShown: (shown: boolean) => void;
  setUndo: (canUndo: boolean, canRedo: boolean) => void;
}

export const createCornerControls = ({
  onFollow,
  onZoom,
  onBack,
  onUndo,
  onRedo,
  withMenu = false,
}: CornerProps): CornerControls => {
  let following = true;

  const camera = el("button", {
    class: "nomi-pill nomi-pill-button",
    attrs: { type: "button", "aria-label": "Following Nomi", "aria-pressed": "true" },
    on: {
      click: () => {
        onFollow(!following);
      },
    },
  });
  const back = el(
    "button",
    {
      class: "nomi-pill nomi-pill-button",
      attrs: { type: "button" },
      tip: "Back",
      data: { shown: "false" },
      on: { click: onBack },
    },
    icon("back", { size: "s" }),
    el("span", { text: "Back" }),
  );

  const step = (text: string, label: string, action: ZoomAction) =>
    el("button", {
      class: "nomi-ghost nomi-control",
      text,
      attrs: { type: "button", "aria-label": label },
      tip: label,
      data: { zoom: action },
      on: {
        click: () => {
          onZoom(action);
        },
      },
    });
  const glyph = (name: IconName, label: string, action: () => void) =>
    el(
      "button",
      {
        class: "nomi-tool",
        attrs: { type: "button", "aria-label": label },
        tip: label,
        on: { click: action },
      },
      el("span", { class: "nomi-tool-glyph" }, icon(name, { size: "l" })),
    );
  const percent = step("100%", "Zoom to 100%", "actual");
  percent.classList.add("nomi-percent");
  const undo = glyph("undo", "Undo", () => {
    onUndo?.();
  });
  const redo = glyph("retry", "Redo", () => {
    onRedo?.();
  });
  setTip(undo, "Undo — ⌘Z");
  setTip(redo, "Redo — ⇧⌘Z");
  undo.disabled = true;
  redo.disabled = true;
  const hasHistory = withMenu || onUndo !== undefined || onRedo !== undefined;
  const zoom = el(
    "div",
    { class: "nomi-bar-panel nomi-view-bar", attrs: { role: "group", "aria-label": "Zoom" } },
    glyph("zoomOut", "Zoom out", () => {
      onZoom("out");
    }),
    percent,
    glyph("zoomIn", "Zoom in", () => {
      onZoom("in");
    }),
    withMenu ? null : step("Fit", "Zoom to fit", "fit"),
    hasHistory ? el("span", { class: "nomi-bar-divider" }) : null,
    hasHistory ? undo : null,
    hasHistory ? redo : null,
  );

  const setFollowing = (value: boolean) => {
    following = value;
    camera.replaceChildren(
      ...(value ? [el("span", { class: "nomi-pill-dot" })] : []),
      el("span", { text: value ? "Following Nomi" : "Free" }),
    );
    camera.setAttribute("aria-label", value ? "Following Nomi" : "Free");
    camera.setAttribute("aria-pressed", String(value));
    setTip(
      camera,
      value ? "Following Nomi. Click to move the camera yourself." : "Free camera. Click to follow Nomi.",
    );
  };
  setFollowing(true);

  const element = el(
    "div",
    { class: "nomi-corner" },
    withMenu ? null : el("div", { class: "nomi-corner-pills" }, camera, back),
    zoom,
  );

  return {
    element,
    setFollowing,
    setPercent: (value) => {
      percent.textContent = `${Math.round(value).toString()}%`;
    },
    setBack: (visible) => {
      back.dataset["shown"] = String(visible);
    },
    setZoomShown: (shown) => {
      zoom.hidden = !shown;
    },
    setUndo: (canUndo, canRedo) => {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
  };
};
