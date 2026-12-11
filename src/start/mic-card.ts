import { el } from "../ui/dom";
import { icon } from "../ui/icons";
import { askMic, promptsDone, type MicResult } from "../tavus/mic";
import { PRIVACY } from "./screen";

type Face = "ask" | "blocked" | "missing";

const SVG = "http://www.w3.org/2000/svg";

const drawn = (paths: string[], size: number, width: number): SVGSVGElement => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(width));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const d of paths) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
};

const arrowUpLeft = () => drawn(["M17 17L7 7", "M7 15V7h8"], 22, 1.6);
const siteSettings = () => {
  const svg = drawn(["M4 7h9M17 7h3M4 17h3M11 17h9"], 13, 1.8);
  for (const [cx, cy] of [
    [15, 7],
    [9, 17],
  ] as const) {
    const dot = document.createElementNS(SVG, "circle");
    dot.setAttribute("cx", String(cx));
    dot.setAttribute("cy", String(cy));
    dot.setAttribute("r", "2");
    svg.append(dot);
  }
  return svg;
};

const small = (glyph: Node, text: string) => el("div", { class: "mic-small" }, glyph, el("span", { text }));

const sheetFor = (face: Face, retry: () => void): HTMLElement => {
  const again = el("button", {
    class: "start-button start-button-primary start-button-big",
    text: "Try again",
    attrs: { type: "button" },
    on: { click: retry },
  });
  if (face === "ask")
    return el(
      "section",
      {
        class: "start-sheet mic-sheet",
        attrs: { role: "dialog", "aria-label": "Camera and microphone", "data-mic": face },
      },
      el("div", { class: "mic-glyph mic-glyph-ask" }, arrowUpLeft()),
      el("h2", { class: "start-h2", text: "Click Allow at the top of the window" }),
      el("p", {
        class: "start-text",
        text: "Nomi uses your microphone to talk with you, and your camera so it can see what you draw and how it's going. Turn your sound on.",
      }),
      small(icon("look", { size: "s" }), "No camera? That's fine. Nomi works with the microphone alone."),
      small(icon("info", { size: "s" }), PRIVACY),
    );
  if (face === "blocked")
    return el(
      "section",
      {
        class: "start-sheet mic-sheet",
        attrs: { role: "dialog", "aria-label": "Camera and microphone", "data-mic": face },
      },
      el("div", { class: "mic-glyph mic-glyph-warn" }, icon("microphoneOff", { size: "l" })),
      el("h2", { class: "start-h2", text: "Nomi can't hear you yet" }),
      el("p", { class: "start-text", text: "Your browser blocked the microphone. To turn it on:" }),
      el(
        "ol",
        { class: "mic-steps" },
        el(
          "li",
          {},
          el("i", { text: "1" }),
          el(
            "span",
            {},
            "Click ",
            el("span", { class: "mic-inline", attrs: { "aria-label": "site settings" } }, siteSettings()),
            " at the left of the web address.",
          ),
        ),
        el(
          "li",
          {},
          el("i", { text: "2" }),
          el(
            "span",
            {},
            "Turn on ",
            el("b", { text: "Microphone" }),
            " and ",
            el("b", { text: "Camera" }),
            ".",
          ),
        ),
        el("li", {}, el("i", { text: "3" }), el("span", { text: "Click Try again." })),
      ),
      el("div", { class: "start-acts" }, again),
    );
  return el(
    "section",
    {
      class: "start-sheet mic-sheet",
      attrs: { role: "dialog", "aria-label": "Camera and microphone", "data-mic": face },
    },
    el("div", { class: "mic-glyph mic-glyph-warn" }, icon("microphoneOff", { size: "l" })),
    el("h2", { class: "start-h2", text: "No microphone found" }),
    el("p", {
      class: "start-text",
      text: "Nomi talks with you out loud, so it needs one. Plug in a headset or a microphone, then click Try again.",
    }),
    el("div", { class: "start-acts" }, again),
  );
};

export interface MicOptions {
  host: HTMLElement;
  ask?: () => Promise<MicResult>;
  granted?: () => Promise<boolean>;
  onState?: (state: string) => void;
}

export interface Media {
  track: MediaStreamTrack;
  camera: boolean;
}

export const takeMic = (options: MicOptions): Promise<Media> => {
  const ask = options.ask ?? (() => askMic());
  const first = ask();
  const layer = el(
    "div",
    { class: "mic-layer", attrs: { "data-mic-layer": "" } },
    el("div", { class: "mic-scrim" }),
  );
  let done = false;
  const show = (face: Face) => {
    if (done) return;
    options.onState?.(face);
    const sheet = sheetFor(face, () => {
      show("ask");
      void settle(ask());
    });
    layer.replaceChildren(el("div", { class: "mic-scrim" }), sheet);
    if (!layer.isConnected) options.host.append(layer);
    sheet.querySelector<HTMLButtonElement>("button")?.focus();
  };
  let resolve: (media: Media) => void = () => undefined;
  const result = new Promise<Media>((ok) => {
    resolve = ok;
  });
  const settle = async (pending: Promise<MicResult>) => {
    const found = await pending;
    if (done) return;
    if (found.state === "ok") {
      done = true;
      layer.remove();
      options.onState?.("ok");
      resolve({ track: found.track, camera: found.camera });
      return;
    }
    show(found.state);
  };
  void (options.granted ?? (() => promptsDone()))().then((granted) => {
    if (!granted && !layer.isConnected) show("ask");
  });
  void settle(first);
  return result;
};
