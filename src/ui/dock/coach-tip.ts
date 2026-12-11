import { el } from "../dom";
import { TIP_PLACES, type TipName, type TipTarget, type Tips } from "./tips";

const MARGIN = 8;
const GAP = 4;
const CARET = 12;

export interface TipLayerProps {
  host: HTMLElement;
  target: (target: TipTarget) => HTMLElement | null;
  dismiss: (name: TipName) => void;
}

export interface TipLayer {
  show: (name: TipName | null, text: string) => void;
  placed: (name: TipName) => boolean;
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(value, high));

export const createTipLayer = ({ host, target, dismiss }: TipLayerProps): TipLayer => {
  let shown: { name: TipName; text: string; bubble: HTMLElement } | null = null;
  let frame = 0;
  const clear = () => {
    cancelAnimationFrame(frame);
    shown?.bubble.remove();
    shown = null;
  };
  const follow = (bubble: HTMLElement, anchor: HTMLElement, side: "above" | "below") => {
    let last = "";
    const place = () => {
      const near = anchor.getBoundingClientRect();
      const room = host.getBoundingClientRect();
      const width = bubble.offsetWidth;
      const height = bubble.offsetHeight;
      const visible = near.width > 0 && near.height > 0;
      const centre = near.left + near.width / 2 - room.left;
      const left = clamp(centre - width / 2, MARGIN, room.width - width - MARGIN);
      const edge = side === "above" ? near.top - height - GAP : near.bottom + GAP;
      const top = clamp(edge - room.top, MARGIN, room.height - height - MARGIN);
      const key = [visible, left, top, centre - left].join();
      if (key !== last) {
        last = key;
        bubble.style.visibility = visible ? "" : "hidden";
        bubble.style.left = `${left.toString()}px`;
        bubble.style.top = `${top.toString()}px`;
        bubble.style.setProperty(
          "--nomi-tip-caret",
          `${clamp(centre - left, CARET, width - CARET).toString()}px`,
        );
      }
      frame = requestAnimationFrame(place);
    };
    place();
  };
  return {
    placed: (name) => target(TIP_PLACES[name].target) !== null,
    show: (name, text) => {
      if (shown && shown.name === name && shown.text === text) return;
      clear();
      if (!name) return;
      const place = TIP_PLACES[name];
      const anchor = target(place.target);
      if (!anchor) return;
      const bubble = el(
        "button",
        {
          class: "nomi-coach-tip",
          attrs: { type: "button", role: "status", "aria-label": `${text} Dismiss tip` },
          data: { tip: name, target: place.target, side: place.side },
          on: {
            click: () => {
              dismiss(name);
            },
          },
        },
        el("span", { class: "nomi-coach-tip-text", text }),
        el("span", { class: "nomi-coach-tip-caret" }),
      );
      host.append(bubble);
      shown = { name, text, bubble };
      follow(bubble, anchor, place.side);
    },
  };
};

export const TIP_MS = 6000;
export const TIP_GAP_MS = 30_000;

export const watchTips = (
  tips: Tips,
  layer: TipLayer,
  context: () => Omit<Parameters<Tips["current"]>[0], "placed">,
) => {
  let showing: TipName | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let resting = false;
  const render = () => {
    if (resting && tips.seen().length === 0) {
      resting = false;
      clearTimeout(rest);
    }
    const name = resting ? null : tips.current({ ...context(), placed: layer.placed });
    layer.show(name, name ? tips.text(name) : "");
    if (name === showing) return;
    showing = name;
    clearTimeout(timer);
    if (name === null) return;
    timer = setTimeout(() => {
      resting = true;
      rest = setTimeout(() => {
        resting = false;
        render();
      }, TIP_GAP_MS);
      tips.see(name);
    }, TIP_MS);
  };
  render();
  const unsubscribe = tips.subscribe(render);
  return {
    render,
    dismiss: () => {
      if (showing !== null) tips.see(showing);
    },
    stop: () => {
      clearTimeout(timer);
      clearTimeout(rest);
      unsubscribe();
    },
  };
};
