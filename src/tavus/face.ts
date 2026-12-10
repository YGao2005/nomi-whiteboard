import "./face.css";
import { el } from "../ui/dom";

export interface Face {
  element: HTMLElement;
  video: HTMLVideoElement;
  audio: HTMLAudioElement;
  attach(kind: "video" | "audio", track: MediaStreamTrack): void;
  clear(): void;
}

export const createFace = (): Face => {
  const video = el("video", {
    class: "nomi-face-video",
    attrs: { autoplay: "", playsinline: "", muted: "" },
  });
  video.muted = true;
  const audio = el("audio", { attrs: { autoplay: "" } });
  const element = el(
    "div",
    { class: "nomi-face", data: { state: "idle" }, attrs: { "aria-label": "Nomi" } },
    video,
    audio,
  );
  const play = (media: HTMLMediaElement, track: MediaStreamTrack) => {
    media.srcObject = new MediaStream([track]);
    void media.play().catch(() => undefined);
  };
  return {
    element,
    video,
    audio,
    attach(kind, track) {
      play(kind === "video" ? video : audio, track);
      element.dataset["state"] = kind === "video" ? "live" : (element.dataset["state"] ?? "idle");
    },
    clear() {
      video.srcObject = null;
      audio.srcObject = null;
      element.dataset["state"] = "idle";
    },
  };
};
