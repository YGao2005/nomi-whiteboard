import type { Camera, Viewport } from "../../canvas/viewport";
import { BOARD_SIZE, BoardHost, type Played } from "../../host/board-host";
import type { Report, Slide } from "../../host/messages";
import type { Cue, LessonBoard, SlideStage } from "../controller/ports";
import type { Area, Move } from "../types";

const SLOT_GAP = 240;
const SLOT_W = BOARD_SIZE.w + SLOT_GAP;
const LABEL_H = 56;
const DIMMED = "0.35";

interface Slot {
  n: number;
  title: string;
  label: HTMLDivElement;
  host: BoardHost | null;
}

const slotArea = (n: number): Area => ({ x: (n - 1) * SLOT_W, y: 0, w: BOARD_SIZE.w, h: BOARD_SIZE.h });

const union = (areas: Area[]): Area => {
  const left = Math.min(...areas.map((a) => a.x));
  const top = Math.min(...areas.map((a) => a.y));
  const right = Math.max(...areas.map((a) => a.x + a.w));
  const bottom = Math.max(...areas.map((a) => a.y + a.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
};

const place = (element: HTMLElement, area: Area): void => {
  Object.assign(element.style, {
    position: "absolute",
    left: `${area.x.toString()}px`,
    top: `${area.y.toString()}px`,
    width: `${area.w.toString()}px`,
    height: `${area.h.toString()}px`,
  });
};

export class PlainBoard implements LessonBoard {
  following = true;
  readonly slots = new Map<string, Slot>();
  private cue: HTMLDivElement | null = null;

  constructor(private readonly viewport: Viewport) {
    viewport.onUserMove = () => {
      this.following = false;
    };
  }

  view(): Area {
    const { width, height } = this.viewport.element.getBoundingClientRect();
    const { x, y, zoom } = this.viewport.view;
    return { x: -x / zoom, y: -y / zoom, w: width / zoom, h: height / zoom };
  }

  zoom(): number {
    return this.viewport.view.zoom;
  }

  slideArea(slides: string[]): Area | null {
    const areas = slides.flatMap((id) => {
      const slot = this.slots.get(id);
      return slot ? [slotArea(slot.n)] : [];
    });
    return areas.length === 0 ? null : union(areas);
  }

  placeSlide(id: string, n: number, title: string): void {
    const known = this.slots.get(id);
    if (known) {
      known.title = title;
      known.label.textContent = `${n.toString()}. ${title}`;
      return;
    }
    const label = document.createElement("div");
    label.className = "slot-label";
    label.textContent = `${n.toString()}. ${title}`;
    label.dataset["slide"] = id;
    Object.assign(label.style, { left: `${slotArea(n).x.toString()}px`, top: `${(-LABEL_H).toString()}px` });
    this.viewport.world.append(label);
    this.slots.set(id, { n, title, label, host: null });
  }

  hostFor(id: string): BoardHost {
    const slot = this.slots.get(id);
    if (!slot) throw new Error(`no slot for ${id}`);
    if (!slot.host) {
      slot.host = new BoardHost();
      Object.assign(slot.host.element.style, {
        position: "absolute",
        top: "0",
        left: `${slotArea(slot.n).x.toString()}px`,
      });
      slot.host.element.dataset["slide"] = id;
      this.viewport.world.append(slot.host.element);
    }
    return slot.host;
  }

  run(move: Move): Promise<void> {
    return new Promise((resolve) => {
      const target: Camera = this.viewport.fitBox(move.target);
      this.viewport.flyTo(target, resolve);
    });
  }

  fitAll(): void {
    const areas = [...this.slots.values()].map((slot) => slotArea(slot.n));
    if (areas.length === 0) return;
    const all = union(areas);
    this.viewport.flyTo(this.viewport.fitBox({ ...all, y: all.y - LABEL_H, h: all.h + LABEL_H }));
  }

  showCue(cue: Cue | null): void {
    this.cue?.remove();
    this.cue = null;
    if (!cue) return;
    const mark = document.createElement("div");
    mark.className = "lesson-cue";
    mark.textContent = cue.label;
    place(mark, cue.target);
    this.viewport.world.append(mark);
    this.cue = mark;
  }

  ring(area: Area, ms: number, muted: boolean): void {
    const ring = document.createElement("div");
    ring.className = muted ? "lesson-ring lesson-ring-muted" : "lesson-ring";
    place(ring, area);
    this.viewport.world.append(ring);
    setTimeout(() => {
      ring.remove();
    }, ms);
  }

  dim(slides: string[], on: boolean): void {
    for (const id of slides) {
      const host = this.slots.get(id)?.host;
      if (host) host.element.style.opacity = on ? DIMMED : "1";
    }
  }

  removeSlides(ids: string[]): void {
    for (const id of ids) {
      const slot = this.slots.get(id);
      if (!slot) continue;
      slot.label.remove();
      slot.host?.element.remove();
      this.slots.delete(id);
    }
  }

  undoPerson(): void {}

  drawnArea(): Area | null {
    return null;
  }

  submitInk(): void {
    return;
  }
}

export interface PlayedStep {
  slide: string;
  step: number;
  ok: boolean;
}

export class PlainStage implements SlideStage {
  readonly history: PlayedStep[] = [];
  private current: BoardHost | null = null;
  private slide = "";

  constructor(private readonly board: PlainBoard) {}

  async load(slide: Slide, options: { motion?: boolean; id?: string } = {}): Promise<Report> {
    const host = this.board.hostFor(options.id ?? "");
    this.current = host;
    this.slide = options.id ?? "";
    await host.ready();
    return host.load(slide, options);
  }

  add(parts: string[]): void {
    this.host().add(parts);
  }

  async play(step: number, options: { speed?: number; within?: number } = {}): Promise<Played> {
    const slide = this.slide;
    const played = await this.host().play(step, options);
    const { checks, errors } = played.report;
    this.history.push({ slide, step, ok: errors.length === 0 && checks.every((check) => check.ok) });
    return played;
  }

  show(step: number): Promise<Report> {
    return this.host().show(step);
  }

  private host(): BoardHost {
    if (!this.current) throw new Error("no slide is loaded");
    return this.current;
  }
}
