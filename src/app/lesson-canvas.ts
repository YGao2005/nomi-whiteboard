import type { Camera, Viewport } from "../canvas/viewport";
import { BOARD_SIZE, type BoardHost, type Played } from "../host/board-host";
import type { Report, Slide } from "../host/messages";
import type { Cue, LessonBoard, SlideStage } from "../lesson/controller/ports";
import type { Area, Move } from "../lesson/types";

export const SLOT_GAP = 240;
export const SLOT_W = BOARD_SIZE.w + SLOT_GAP;
export const LABEL_H = 56;
const GRID = 20;
const GRID_SMALLEST = 12;

interface Slot {
  id: string;
  n: number;
  title: string;
  index: number;
  label: HTMLElement;
  picture: HTMLImageElement | null;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type ZoomMove = "out" | "in" | "actual" | "fit" | "selection";

export class LessonCanvas implements LessonBoard, SlideStage {
  following = true;
  onUserMove: (() => void) | null = null;
  onZoom: ((zoom: number) => void) | null = null;
  insets: () => Insets = () => ({ top: 0, right: 0, bottom: 0, left: 0 });
  private readonly slots = new Map<string, Slot>();
  private readonly frame: HTMLIFrameElement;
  private shown: string | null = null;
  private mounted = false;
  private rings = new Set<HTMLElement>();
  private revealTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly viewport: Viewport,
    private readonly host: BoardHost,
  ) {
    this.frame = host.element;
    Object.assign(this.frame.style, {
      position: "absolute",
      top: "0",
      left: "0",
      pointerEvents: "none",
      visibility: "hidden",
    });
    viewport.panOnDrag = true;
    viewport.element.dataset["drag"] = "pan";
    viewport.element.classList.add("nomi-grid");
    this.paintGrid();
    viewport.onUserMove = () => {
      this.following = false;
      this.onUserMove?.();
    };
    new MutationObserver(() => {
      this.onZoom?.(viewport.view.zoom);
      this.paintGrid();
    }).observe(viewport.element, { attributes: true, attributeFilter: ["data-zoom", "data-x", "data-y"] });
  }

  private paintGrid(): void {
    const { x, y, zoom } = this.viewport.view;
    let gap = GRID;
    while (gap * zoom < GRID_SMALLEST) gap *= 2;
    const size = gap * zoom;
    const style = this.viewport.element.style;
    style.backgroundSize = `${size.toString()}px ${size.toString()}px`;
    style.backgroundPosition = `${(x % size).toString()}px ${(y % size).toString()}px`;
  }

  async ready(): Promise<void> {
    if (!this.mounted) {
      this.viewport.world.append(this.frame);
      this.mounted = true;
    }
    await this.host.ready();
  }

  view(): Area {
    const { x, y, zoom } = this.viewport.view;
    const rect = this.viewport.element.getBoundingClientRect();
    return { x: -x / zoom, y: -y / zoom, w: rect.width / zoom, h: rect.height / zoom };
  }

  zoom(): number {
    return this.viewport.view.zoom;
  }

  slideArea(slides: string[]): Area | null {
    const boxes = slides.flatMap((id) => {
      const slot = this.slots.get(id);
      return slot ? [this.box(slot.index)] : [];
    });
    return boxes.reduce<Area | null>((all, box) => (all ? union(all, box) : box), null);
  }

  placeSlide(id: string, n: number, title: string): void {
    const known = this.slots.get(id);
    if (known) {
      known.n = n;
      known.title = title;
      known.label.textContent = `${n.toString()}. ${title}`;
      return;
    }
    const index = this.slots.size;
    const label = document.createElement("div");
    label.className = "slot-label";
    label.textContent = `${n.toString()}. ${title}`;
    Object.assign(label.style, {
      left: `${(index * SLOT_W).toString()}px`,
      top: `${(-LABEL_H).toString()}px`,
    });
    this.viewport.world.append(label);
    this.slots.set(id, { id, n, title, index, label, picture: null });
    if (this.following) this.flyTo(this.box(index));
  }

  run(move: Move): Promise<void> {
    return new Promise((resolve) => {
      this.viewport.flyTo(this.camera(move.target, 24), resolve);
    });
  }

  showCue(cue: Cue | null): void {
    this.viewport.element.dataset["cue"] = cue ? cue.label : "";
  }

  ring(area: Area, ms: number, muted: boolean): void {
    const ring = document.createElement("div");
    ring.className = muted ? "nomi-ring nomi-ring-muted" : "nomi-ring";
    Object.assign(ring.style, {
      left: `${area.x.toString()}px`,
      top: `${area.y.toString()}px`,
      width: `${area.w.toString()}px`,
      height: `${area.h.toString()}px`,
    });
    this.viewport.world.append(ring);
    this.rings.add(ring);
    setTimeout(() => {
      ring.remove();
      this.rings.delete(ring);
    }, ms);
  }

  dim(slides: string[], on: boolean): void {
    for (const id of slides) this.slots.get(id)?.label.classList.toggle("slot-dim", on);
  }

  removeSlides(ids: string[]): void {
    for (const id of ids) {
      const slot = this.slots.get(id);
      if (!slot) continue;
      slot.label.remove();
      slot.picture?.remove();
      this.slots.delete(id);
      if (this.shown === id) this.shown = null;
    }
  }

  undoPerson(): void {
    return;
  }

  drawnArea(): Area | null {
    return null;
  }

  async load(slide: Slide, options: { motion?: boolean; id?: string } = {}): Promise<Report> {
    const id = options.id ?? `slide-${(this.slots.size + 1).toString()}`;
    if (!this.slots.has(id)) this.placeSlide(id, this.slots.size + 1, "");
    await this.keepPicture();
    this.cover();
    const slot = this.slots.get(id);
    if (slot) {
      this.frame.style.left = `${(slot.index * SLOT_W).toString()}px`;
      if (this.following) this.flyTo(this.box(slot.index));
    }
    this.shown = id;
    return this.host.load(slide, options.motion === undefined ? {} : { motion: options.motion });
  }

  private cover(): void {
    this.frame.style.visibility = "hidden";
    clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => {
      this.reveal();
    }, 2500);
  }

  private reveal(): void {
    clearTimeout(this.revealTimer);
    this.frame.style.visibility = "visible";
  }

  add(parts: string[]): void {
    this.host.add(parts);
  }

  play(step: number, options: { speed?: number; within?: number } = {}): Promise<Played> {
    this.reveal();
    return this.host.play(step, options);
  }

  async show(step: number): Promise<Report> {
    const report = await this.host.show(step);
    this.reveal();
    return report;
  }

  zoomBy(move: ZoomMove): void {
    const rect = this.viewport.element.getBoundingClientRect();
    const x = rect.width / 2;
    const y = rect.height / 2;
    if (move === "fit" || move === "selection") {
      this.viewport.flyTo(this.camera(this.everything(move === "selection"), 24));
    } else if (move === "actual") {
      this.viewport.zoomAt(1 / this.viewport.view.zoom, x, y);
    } else {
      this.viewport.zoomAt(move === "in" ? 1.25 : 0.8, x, y);
    }
    if (move === "in" || move === "out" || move === "actual") this.dropFollow();
  }

  follow(on: boolean): void {
    this.following = on;
    if (on) this.refit();
  }

  refit(): void {
    const current = this.shown === null ? undefined : this.slots.get(this.shown);
    if (current) this.flyTo(this.box(current.index));
  }

  private dropFollow(): void {
    this.following = false;
    this.onUserMove?.();
  }

  private everything(onlyCurrent: boolean): Area {
    const current = this.shown === null ? undefined : this.slots.get(this.shown);
    if (onlyCurrent && current) return this.box(current.index);
    const last = Math.max(this.slots.size - 1, 0);
    return { x: 0, y: -LABEL_H, w: last * SLOT_W + BOARD_SIZE.w, h: BOARD_SIZE.h + LABEL_H };
  }

  private box(index: number): Area {
    return { x: index * SLOT_W, y: 0, w: BOARD_SIZE.w, h: BOARD_SIZE.h };
  }

  private flyTo(box: Area): void {
    this.viewport.flyTo(this.camera(box, 24));
  }

  private camera(box: Area, margin: number): Camera {
    const rect = this.viewport.element.getBoundingClientRect();
    const { top, right, bottom, left } = this.insets();
    const width = Math.max(rect.width - left - right - 2 * margin, 1);
    const height = Math.max(rect.height - top - bottom - 2 * margin, 1);
    const zoom = Math.min(width / box.w, height / box.h, 1);
    return {
      zoom,
      x: left + margin + (width - box.w * zoom) / 2 - box.x * zoom,
      y: top + margin + (height - box.h * zoom) / 2 - box.y * zoom,
    };
  }

  private async keepPicture(): Promise<void> {
    const id = this.shown;
    if (id === null) return;
    const slot = this.slots.get(id);
    if (!slot) return;
    const picture = document.createElement("img");
    picture.src = await this.host.snapshot();
    picture.alt = slot.title;
    picture.className = "slot-picture";
    Object.assign(picture.style, {
      left: `${(slot.index * SLOT_W).toString()}px`,
      width: `${BOARD_SIZE.w.toString()}px`,
      height: `${BOARD_SIZE.h.toString()}px`,
    });
    slot.picture?.remove();
    this.viewport.world.insertBefore(picture, this.frame);
    slot.picture = picture;
  }
}

const union = (a: Area, b: Area): Area => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
