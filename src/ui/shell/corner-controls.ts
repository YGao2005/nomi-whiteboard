import { el } from "../dom";
import { icon } from "../icons";

export type ZoomAction = "out" | "in" | "actual" | "fit";

export interface CornerProps {
  onFollow: (on: boolean) => void;
  onZoom: (action: ZoomAction) => void;
  onBack: () => void;
}

export interface CornerControls {
  element: HTMLElement;
  setFollowing: (following: boolean) => void;
  setPercent: (percent: number) => void;
  setBack: (visible: boolean) => void;
  setZoomShown: (shown: boolean) => void;
}

export const createCornerControls = ({ onFollow, onZoom, onBack }: CornerProps): CornerControls => {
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
      attrs: { type: "button", title: "Back" },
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
      attrs: { type: "button", "aria-label": label, title: label },
      data: { zoom: action },
      on: {
        click: () => {
          onZoom(action);
        },
      },
    });
  const percent = step("100%", "Zoom to 100%", "actual");
  const zoom = el(
    "div",
    { class: "nomi-bar-panel", attrs: { role: "group", "aria-label": "Zoom" } },
    step("−", "Zoom out", "out"),
    percent,
    step("+", "Zoom in", "in"),
    step("Fit", "Zoom to fit", "fit"),
  );

  const setFollowing = (value: boolean) => {
    following = value;
    camera.replaceChildren(
      ...(value ? [el("span", { class: "nomi-pill-dot" })] : []),
      el("span", { text: value ? "Following Nomi" : "Free" }),
    );
    camera.setAttribute("aria-label", value ? "Following Nomi" : "Free");
    camera.setAttribute("aria-pressed", String(value));
    camera.title = value
      ? "Following Nomi. Click to move the camera yourself."
      : "Free camera. Click to follow Nomi.";
  };
  setFollowing(true);

  const element = el(
    "div",
    { class: "nomi-corner" },
    el("div", { class: "nomi-corner-pills" }, camera, back),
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
  };
};
