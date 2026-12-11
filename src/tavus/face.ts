import "./face.css";
import { el } from "../ui/dom";
import { icon } from "../ui/icons";

export type FaceLook = "idle" | "speaking" | "listening" | "interrupted";
export type FaceSize = "full" | "small" | "off";

export interface Face {
  element: HTMLElement;
  video: HTMLVideoElement;
  audio: HTMLAudioElement;
  attach(kind: "video" | "audio", track: MediaStreamTrack): void;
  clear(): void;
  look(look: FaceLook): void;
  interrupted(): void;
  size(): FaceSize;
  setSize(size: FaceSize): void;
  covers(): boolean;
  onSize: (size: FaceSize) => void;
}

const INTERRUPTED_MS = 900;

export const createFace = (): Face => {
  const video = el("video", {
    class: "nomi-face-video",
    attrs: { autoplay: "", playsinline: "", muted: "" },
  });
  video.muted = true;
  const audio = el("audio", { attrs: { autoplay: "" } });
  const avatar = el("span", { class: "nomi-face-avatar", attrs: { "aria-hidden": "true" } });
  const name = el("span", { class: "nomi-face-name", text: "Nomi" });
  const stopped = el("span", { class: "nomi-face-stopped", text: "stopped" });
  stopped.hidden = true;
  const button = (label: string, glyph: Parameters<typeof icon>[0], next: FaceSize) =>
    el(
      "button",
      {
        class: "nomi-face-control",
        attrs: { type: "button", "aria-label": label },
        tip: label,
        on: {
          click: (event) => {
            event.stopPropagation();
            setSize(next);
          },
        },
      },
      icon(glyph, { size: "s", weight: "s" }),
    );
  const controls = el(
    "div",
    { class: "nomi-face-controls" },
    button("Make it small", "toolLine", "small"),
    button("Face off, voice only", "faceOff", "off"),
  );
  const restore = el(
    "button",
    {
      class: "nomi-face-restore",
      attrs: { type: "button", "aria-label": "Show Nomi's face" },
      tip: "Show Nomi's face",
      on: {
        click: () => {
          setSize("full");
        },
      },
    },
    icon("faceOff", { size: "m", weight: "s" }),
  );
  const tile = el(
    "div",
    { class: "nomi-face-tile" },
    avatar,
    video,
    el("span", { class: "nomi-face-label" }, name, stopped),
    controls,
  );
  const element = el(
    "div",
    {
      class: "nomi-face",
      data: { state: "idle", look: "idle", size: "full" },
      attrs: { "aria-label": "Nomi" },
    },
    tile,
    restore,
    audio,
  );
  tile.addEventListener("click", () => {
    if (element.dataset["size"] === "small") setSize("full");
  });
  let current: FaceLook = "idle";
  let flash: ReturnType<typeof setTimeout> | undefined;
  const play = (media: HTMLMediaElement, track: MediaStreamTrack) => {
    media.srcObject = new MediaStream([track]);
    void media.play().catch(() => undefined);
  };
  const paint = (look: FaceLook) => {
    element.dataset["look"] = look;
    stopped.hidden = look !== "interrupted";
  };
  const setSize = (size: FaceSize) => {
    if (element.dataset["size"] === size) return;
    element.dataset["size"] = size;
    face.onSize(size);
  };
  const face: Face = {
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
    look(look) {
      current = look;
      if (flash === undefined) paint(look);
    },
    interrupted() {
      clearTimeout(flash);
      paint("interrupted");
      flash = setTimeout(() => {
        flash = undefined;
        paint(current);
      }, INTERRUPTED_MS);
    },
    size: () => element.dataset["size"] as FaceSize,
    setSize,
    covers: () => element.isConnected && element.dataset["size"] === "full",
    onSize: () => undefined,
  };
  return face;
};

export const SMALL_WINDOW = 720;

export interface Opens {
  readonly isOpen: boolean;
  subscribe: (listener: () => void) => () => void;
}

export const shrinkWhileOpen = (
  face: Face,
  panel: Opens,
  small = () => window.innerHeight < SMALL_WINDOW,
) => {
  let shrunk = false;
  return panel.subscribe(() => {
    if (panel.isOpen && small() && face.size() === "full") {
      shrunk = true;
      face.setSize("small");
    } else if (!panel.isOpen && shrunk) {
      shrunk = false;
      if (face.size() === "small") face.setSize("full");
    }
  });
};
