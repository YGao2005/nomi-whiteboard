import { BOARD_SIZE, type BoardHost, type Played } from "../host/board-host";
import type { Report, Slide } from "../host/messages";
import type { Viewport } from "./viewport";

export const FRAME_GAP = 320;

export interface FrameBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FrameSlot = "new" | "current";

export const framePlace = (
  placed: readonly FrameBox[],
  current: number | null,
  slot: FrameSlot,
  size: { w: number; h: number } = BOARD_SIZE,
): FrameBox => {
  const there = current === null ? undefined : placed[current];
  if (slot === "current" && there) return { ...there, w: size.w, h: size.h };
  const first = placed[0];
  if (!first) return { x: 0, y: 0, w: size.w, h: size.h };
  const right = Math.max(...placed.map((box) => box.x + box.w));
  return { x: right + FRAME_GAP, y: first.y, w: size.w, h: size.h };
};

export const framesExtent = (placed: readonly FrameBox[]): FrameBox | null => {
  const first = placed[0];
  if (!first) return null;
  const left = Math.min(...placed.map((box) => box.x));
  const top = Math.min(...placed.map((box) => box.y));
  const right = Math.max(...placed.map((box) => box.x + box.w));
  const bottom = Math.max(...placed.map((box) => box.y + box.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
};

interface Kept {
  slide: Slide;
  box: FrameBox;
}

const px = (value: number) => `${value.toString()}px`;

export class SlideFrames {
  following = true;
  private readonly kept = new Map<string, Kept>();
  private order: string[] = [];
  private liveId: string | null = null;
  private latest: string | null = null;
  private readonly pictures = new Map<string, HTMLImageElement>();

  constructor(
    private readonly viewport: Viewport,
    private readonly host: BoardHost,
  ) {
    Object.assign(host.element.style, { position: "absolute", top: "0", pointerEvents: "none" });
    viewport.world.append(host.element);
  }

  get live(): string | null {
    return this.liveId;
  }

  get newest(): string | null {
    return this.latest;
  }

  boxes(): FrameBox[] {
    return this.order.flatMap((id) => this.kept.get(id)?.box ?? []);
  }

  box(id: string): FrameBox | null {
    return this.kept.get(id)?.box ?? null;
  }

  place(id: string, slot: FrameSlot = "new"): FrameBox {
    const known = this.kept.get(id);
    if (known) return known.box;
    const at = this.latest === null ? -1 : this.order.indexOf(this.latest);
    const box = framePlace(this.boxes(), at < 0 ? null : at, slot);
    this.kept.set(id, { slide: { v: 1, parts: [], packs: [], seed: 0 }, box });
    this.order.push(id);
    return box;
  }

  async load(slide: Slide, options: { id: string; slot?: FrameSlot; motion?: boolean }): Promise<Report> {
    const box = this.place(options.id, options.slot);
    this.latest = options.id;
    await this.freezeLive(options.id, box);
    this.kept.set(options.id, { slide, box });
    this.liveId = options.id;
    this.moveFrame(box);
    this.drop(options.id);
    const fresh = this.order.length > 1;
    if (this.following && fresh) this.glide(options.id);
    return this.host.load(slide);
  }

  add(parts: string[]): void {
    const kept = this.liveId === null ? undefined : this.kept.get(this.liveId);
    if (kept) kept.slide = { ...kept.slide, parts: [...kept.slide.parts, ...parts] };
    this.host.add(parts);
  }

  play(step: number, options: { speed?: number; within?: number } = {}): Promise<Played> {
    return this.host.play(step, options);
  }

  show(step: number): Promise<Report> {
    return this.host.show(step);
  }

  async goTo(id: string, step?: number): Promise<Report | null> {
    const kept = this.kept.get(id);
    if (!kept) return null;
    if (id === this.liveId) {
      this.glide(id);
      return step === undefined ? null : this.host.show(step);
    }
    await this.freezeLive(id, kept.box);
    this.liveId = id;
    this.moveFrame(kept.box);
    this.drop(id);
    this.glide(id);
    await this.host.load(kept.slide);
    return this.host.show(step ?? Math.max(kept.slide.parts.length - 1, 0));
  }

  backToLesson(): Promise<Report | null> {
    this.following = true;
    return this.latest === null ? Promise.resolve(null) : this.goTo(this.latest);
  }

  glide(id: string): void {
    const box = this.box(id);
    if (box) this.viewport.flyTo(this.viewport.fitBox(box));
  }

  fitAll(): void {
    const all = framesExtent(this.boxes());
    if (all) this.viewport.flyTo(this.viewport.fitBox(all));
  }

  async snapshotLive(): Promise<void> {
    if (this.liveId === null) return;
    await this.freezeLive(null, this.box(this.liveId));
  }

  private async freezeLive(next: string | null, nextBox: FrameBox | null): Promise<void> {
    const id = this.liveId;
    const kept = id === null ? undefined : this.kept.get(id);
    if (id === null || !kept || id === next) return;
    const last = kept.slide.parts.length - 1;
    if (last >= 0) await this.host.show(last);
    const picture = document.createElement("img");
    picture.src = await this.host.snapshot();
    picture.alt = id;
    picture.className = "slot-picture";
    picture.dataset["frame"] = id;
    Object.assign(picture.style, {
      left: px(kept.box.x),
      top: px(kept.box.y),
      width: px(kept.box.w),
      height: px(kept.box.h),
    });
    this.pictures.get(id)?.remove();
    this.pictures.set(id, picture);
    this.viewport.world.insertBefore(picture, this.host.element);
    if (nextBox && nextBox.x === kept.box.x && nextBox.y === kept.box.y) this.drop(id);
  }

  private moveFrame(box: FrameBox): void {
    Object.assign(this.host.element.style, { left: px(box.x), top: px(box.y) });
  }

  private drop(id: string): void {
    this.pictures.get(id)?.remove();
    this.pictures.delete(id);
  }
}
