import { frameFor } from "./frame";
import type { Skeleton } from "./talker2";

const LEFT = 8;
const TOP = 16;
const WIDTH = 84;
const HEIGHT = 66;

export const createSkeleton = (host: () => HTMLElement | null): Skeleton => {
  let layer: HTMLElement | null = null;
  let cells: HTMLElement[] = [];
  const clear = () => {
    layer?.remove();
    layer = null;
    cells = [];
  };
  return {
    plan(labels) {
      clear();
      const parent = host();
      if (!parent || labels.length === 0) return;
      const { cols, rows } = frameFor(labels.length);
      layer = document.createElement("div");
      layer.className = "nomi-skeleton";
      layer.dataset["skeleton"] = "";
      cells = labels.map((label, i) => {
        const cell = document.createElement("span");
        cell.className = "nomi-skeleton-label";
        cell.textContent = label;
        cell.hidden = true;
        cell.style.left = `${(LEFT + ((i % cols) + 0.5) * (WIDTH / cols)).toFixed(1)}%`;
        cell.style.top = `${(TOP + (Math.floor(i / cols) + 0.5) * (HEIGHT / rows)).toFixed(1)}%`;
        layer?.append(cell);
        return cell;
      });
      parent.append(layer);
    },
    show(index) {
      const cell = cells[index];
      if (cell) cell.hidden = false;
    },
    drop(index) {
      cells[index]?.remove();
    },
    clear,
  };
};
