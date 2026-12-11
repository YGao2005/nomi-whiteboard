import "./tooltip.css";
import { el } from "./dom";

export const TOOLTIP_DELAY_MS = 1000;
const WARM_MS = 500;
const GAP = 6;
const EDGE = 8;
const KEY_MARK = " — ";

export const setTip = (element: HTMLElement, text: string | null): void => {
  element.removeAttribute("title");
  if (text === null || text === "") delete element.dataset["tip"];
  else element.dataset["tip"] = text;
};

let installed: Document | null = null;

export const installTooltips = (doc: Document = document): void => {
  if (installed === doc) return;
  installed = doc;
  const label = el("span", { class: "nomi-tooltip-label" });
  const key = el("span", { class: "nomi-tooltip-key" });
  const bubble = el("div", { class: "nomi-tooltip", attrs: { role: "tooltip" } }, label, key);
  bubble.hidden = true;
  doc.body.append(bubble);
  let target: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let warmUntil = 0;

  const place = (anchor: DOMRect) => {
    const view = doc.documentElement;
    const box = bubble.getBoundingClientRect();
    const below = anchor.bottom + GAP + box.height <= view.clientHeight - EDGE;
    const top = below ? anchor.bottom + GAP : anchor.top - GAP - box.height;
    const centre = anchor.left + anchor.width / 2 - box.width / 2;
    const left = Math.min(Math.max(centre, EDGE), view.clientWidth - EDGE - box.width);
    bubble.style.transform = `translate(${Math.round(left).toString()}px, ${Math.round(top).toString()}px)`;
    bubble.dataset["side"] = below ? "below" : "above";
  };

  const show = () => {
    const text = target?.dataset["tip"];
    if (!target?.isConnected || text === undefined) return;
    const cut = text.indexOf(KEY_MARK);
    label.textContent = cut < 0 ? text : text.slice(0, cut);
    key.textContent = cut < 0 ? "" : text.slice(cut + KEY_MARK.length);
    key.hidden = cut < 0;
    bubble.hidden = false;
    place(target.getBoundingClientRect());
  };

  const hide = () => {
    clearTimeout(timer);
    if (!bubble.hidden) warmUntil = performance.now() + WARM_MS;
    bubble.hidden = true;
    target = null;
  };

  doc.addEventListener("pointerover", (event) => {
    const next = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;
    if (next === target) return;
    hide();
    if (next === null || event.pointerType === "touch") return;
    target = next;
    timer = setTimeout(show, performance.now() < warmUntil ? 0 : TOOLTIP_DELAY_MS);
  });
  doc.addEventListener("pointerleave", hide);
  doc.addEventListener("pointerdown", hide, true);
  doc.addEventListener("keydown", hide, true);
  doc.addEventListener("wheel", hide, { capture: true, passive: true });
  window.addEventListener("blur", hide);
};
