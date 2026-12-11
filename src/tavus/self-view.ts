import "./self-view.css";
import { el } from "../ui/dom";

export interface SelfView {
  element: HTMLElement;
  show: (track: MediaStreamTrack | null) => void;
}

export const createSelfView = (): SelfView => {
  const video = el("video", { attrs: { autoplay: "", playsinline: "", muted: "" } });
  video.muted = true;
  const element = el("div", { class: "nomi-self", attrs: { "aria-label": "Your camera" } }, video);
  element.hidden = true;
  let shown: MediaStreamTrack | null = null;
  return {
    element,
    show: (track) => {
      if (track !== shown) {
        shown = track;
        video.srcObject = track ? new MediaStream([track]) : null;
        if (track) void video.play().catch(() => undefined);
      }
      element.hidden = track === null;
    },
  };
};
