import { el } from "../ui/dom";
import type { GhostPen } from "./tour";

export interface PenTarget {
  line: DOMRect;
  word: DOMRect;
}

const SVG = "http://www.w3.org/2000/svg";

const loop = (cx: number, cy: number, rx: number, ry: number): string => {
  const points: string[] = [];
  for (let i = 0; i <= 44; i++) {
    const t = -2.4 + (i / 44) * (Math.PI * 2 + 0.35);
    const k = 1 + 0.05 * Math.sin(i * 0.9);
    points.push(`${(cx + rx * k * Math.cos(t)).toFixed(1)} ${(cy + ry * k * Math.sin(t)).toFixed(1)}`);
  }
  return `M${points.join("L")}`;
};

export const textTarget = (element: Element | null): PenTarget | null => {
  const text = element?.firstChild;
  if (!element || !text || text.nodeType !== Node.TEXT_NODE) return null;
  const content = text.textContent ?? "";
  const range = document.createRange();
  range.selectNodeContents(text);
  const line = range.getBoundingClientRect();
  const words = [...content.matchAll(/[\p{L}\p{N}']+/gu)];
  const longest = words.reduce<RegExpExecArray | RegExpMatchArray | null>(
    (best, word) => (!best || word[0].length > best[0].length ? word : best),
    null,
  );
  if (!longest || longest.index === undefined) return { line, word: line };
  range.setStart(text, longest.index);
  range.setEnd(text, longest.index + longest[0].length);
  const word = range.getBoundingClientRect();
  return { line, word: word.width > 0 ? word : line };
};

export const createGhostPen = (host: HTMLElement, target: () => PenTarget | null): GhostPen => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "ghost-ink");
  svg.setAttribute("aria-hidden", "true");
  const hand = el(
    "div",
    { class: "ghost-hand", attrs: { "aria-hidden": "true" } },
    el("span", { class: "ghost-arrow" }),
    el("span", { class: "ghost-name", text: "You" }),
  );
  const chip = el("div", { class: "ghost-ask", attrs: { "aria-hidden": "true" } }, "Ask about this");
  const layer = el("div", { class: "ghost-layer", attrs: { "data-ghost": "" } }, hand, chip);
  layer.prepend(svg);
  const local = (x: number, y: number): [number, number] => {
    const box = host.getBoundingClientRect();
    return [x - box.left, y - box.top];
  };
  const stroke = (d: string) => {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    path.setAttribute("pathLength", "1");
    path.setAttribute("class", "ghost-stroke");
    svg.append(path);
  };
  const place = (node: HTMLElement, x: number, y: number) => {
    node.style.left = `${x.toFixed(1)}px`;
    node.style.top = `${y.toFixed(1)}px`;
  };
  const mount = () => {
    if (!layer.isConnected) host.append(layer);
    layer.classList.remove("ghost-gone");
  };
  return {
    underline() {
      const found = target();
      if (!found) return;
      mount();
      const [x1, y] = local(found.line.left, found.line.bottom + 6);
      const [x2] = local(found.line.right, 0);
      const mid = (x2 - x1) / 3;
      stroke(
        `M${x1.toFixed(1)} ${y.toFixed(1)}C${(x1 + mid).toFixed(1)} ${(y + 10).toFixed(1)} ${(x2 - mid).toFixed(1)} ${(y - 8).toFixed(1)} ${x2.toFixed(1)} ${(y + 3).toFixed(1)}`,
      );
      place(hand, x1, y);
      requestAnimationFrame(() => {
        hand.classList.add("ghost-moving");
        place(hand, x2, y + 3);
      });
    },
    circle() {
      const found = target();
      if (!found) return;
      mount();
      const [x1, y1] = local(found.word.left - 14, found.word.top - 6);
      const [x2, y2] = local(found.word.right + 14, found.word.bottom + 6);
      stroke(loop((x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 2, (y2 - y1) / 2));
      place(hand, x2 - 10, (y1 + y2) / 2);
      place(chip, x2 + 8, y1 - 34);
      chip.classList.add("ghost-shown");
    },
    fade() {
      layer.classList.add("ghost-gone");
    },
    clear() {
      svg.replaceChildren();
      hand.classList.remove("ghost-moving");
      chip.classList.remove("ghost-shown");
      layer.remove();
    },
  };
};
