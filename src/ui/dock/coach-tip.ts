import { el } from "../dom";
import type { TipName, Tips } from "./tips";

const MARGIN = 8;

export interface TipAnchor {
  name: TipName;
  target: HTMLElement;
  dismiss: () => void;
  side?: "above" | "trailing";
}

export interface TipLayer {
  show: (name: TipName | null, text: string) => void;
}

export const createTipLayer = (anchors: readonly TipAnchor[]): TipLayer => {
  let shown: HTMLElement | null = null;
  const clear = () => {
    shown?.remove();
    shown = null;
  };
  return {
    show: (name, text) => {
      clear();
      const anchor = anchors.find((candidate) => candidate.name === name);
      if (!anchor) return;
      const bubble = el(
        "button",
        {
          class: "nomi-coach-tip",
          attrs: { type: "button", role: "status", "aria-label": `${text} Dismiss tip` },
          data: { tip: anchor.name, side: anchor.side ?? "above" },
          on: { click: anchor.dismiss },
        },
        el("span", { class: "nomi-coach-tip-text", text }),
        el("span", { class: "nomi-coach-tip-caret" }),
      );
      anchor.target.append(bubble);
      shown = bubble;
      const rect = bubble.getBoundingClientRect();
      const over = rect.right - (window.innerWidth - MARGIN);
      const under = MARGIN - rect.left;
      const shift = anchor.side === "trailing" ? 0 : over > 0 ? -over : under > 0 ? under : 0;
      bubble.style.setProperty("--nomi-tip-shift", `${shift.toString()}px`);
    },
  };
};

export const TIP_MS = 6000;
export const TIP_GAP_MS = 30_000;

export const watchTips = (tips: Tips, layer: TipLayer, context: () => Parameters<Tips["current"]>[0]) => {
  let showing: TipName | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let resting = false;
  const render = () => {
    if (resting && tips.seen().length === 0) {
      resting = false;
      clearTimeout(rest);
    }
    const ctx = context();
    const name = resting ? null : tips.current(ctx);
    layer.show(name, name ? tips.text(name, ctx.hears) : "");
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
