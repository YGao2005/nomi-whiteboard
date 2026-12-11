import type { Report, Slide } from "../../host/messages";
import type { SlideStage } from "./ports";

export interface PlayOp {
  slide: string;
  step: number;
  isNew: boolean;
  title: string;
  load: Slide | null;
  add: string[] | null;
}

interface Pen {
  slide: string;
  step: number;
  placed: boolean;
}

interface Held {
  slide: string;
  content: Slide;
}

export interface SlidesHooks {
  reduceMotion(): boolean;
  speed(): number;
  onFault(message: string): void;
  onReport(slide: string, json: string): void;
  onPenEnded(): void;
  onPlaced(): void;
}

const penKey = (pen: Pick<Pen, "slide" | "step">): string => `${pen.slide}#${String(pen.step)}`;

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const tailOf = (held: Slide, next: Slide): string[] | null => {
  if (next.parts.length <= held.parts.length) return null;
  if (!held.parts.every((part, at) => part === next.parts[at])) return null;
  if (held.seed !== next.seed || !sameJson(held.packs, next.packs) || !sameJson(held.before, next.before)) {
    return null;
  }
  return next.parts.slice(held.parts.length);
};

export const slideOf = (value: unknown): Slide | null => {
  if (typeof value !== "object" || value === null) return null;
  const slide = value as Partial<Slide>;
  return {
    v: 1,
    parts: slide.parts ?? [],
    packs: slide.packs ?? [],
    seed: slide.seed ?? 0,
    before: slide.before ?? [],
    ...(slide.ink ? { ink: slide.ink } : {}),
  };
};

export const playOf = (json: string): PlayOp | null => {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (value["op"] !== "play" || typeof value["slide"] !== "string" || typeof value["step"] !== "number") {
    return null;
  }
  return {
    slide: value["slide"],
    step: value["step"],
    isNew: value["new"] === true,
    title: typeof value["title"] === "string" ? value["title"] : "",
    load: slideOf(value["load"]),
    add: Array.isArray(value["add"]) ? (value["add"] as string[]) : null,
  };
};

export class LessonSlides {
  intended: string | null = null;

  private stored = new Map<string, Slide>();
  private reached = new Map<string, number>();
  private reports = new Map<string, string>();
  private pens = new Map<string, Pen>();
  private tail: Promise<void> = Promise.resolve();
  private epoch = 0;
  private shown: string | null = null;
  private held: Held | null = null;
  private picked: string | null = null;
  private latest: string | null = null;
  private atStep: number | null = null;

  constructor(
    private readonly stage: SlideStage,
    private readonly hooks: SlidesHooks,
  ) {}

  get penOpen(): boolean {
    return this.pens.size > 0;
  }

  get unplaced(): boolean {
    return [...this.pens.values()].some((pen) => !pen.placed);
  }

  get report(): string | null {
    const slide = this.shown ?? this.intended;
    return slide === null ? null : (this.reports.get(slide) ?? null);
  }

  reportOf(slide: string): string | null {
    return this.reports.get(slide) ?? null;
  }

  has(slide: string): boolean {
    return this.stored.has(slide);
  }

  play(op: PlayOp, before?: Promise<void>): void {
    const known = this.stored.get(op.slide);
    if (op.load) this.stored.set(op.slide, op.load);
    else if (op.add && known) this.stored.set(op.slide, { ...known, parts: [...known.parts, ...op.add] });
    const content = this.stored.get(op.slide);
    if (!content) {
      this.hooks.onFault(`play ${op.slide}: the slide was never loaded`);
      return;
    }
    this.reached.set(op.slide, op.step);
    this.latest = op.slide;
    if (this.picked !== null && this.picked !== op.slide) return;
    this.intended = op.slide;
    const pen: Pen = { slide: op.slide, step: op.step, placed: false };
    this.pens.set(penKey(pen), pen);
    this.enqueue(async (alive) => {
      try {
        await before;
        if (!alive()) return;
        const tail = op.load ? this.tailOnStage(op.slide, op.load) : null;
        if (tail) {
          this.stage.add(tail);
          this.held = { slide: op.slide, content };
        } else if (op.load || this.shown !== op.slide) {
          await this.open(op.slide, content, null, pen, alive);
        } else if (op.add) {
          this.stage.add(op.add);
          this.held = { slide: op.slide, content };
        }
        if (!alive()) return;
        const played = await this.stage.play(op.step, {
          speed: this.hooks.speed(),
          onPlaced: () => {
            this.placed(pen);
          },
        });
        if (!alive()) return;
        this.noteReport(op.slide, played.report);
        this.atStep = op.step;
        this.ended(pen);
      } catch (error) {
        if (!alive()) return;
        this.hooks.onFault(`play ${op.slide} step ${String(op.step)}: ${message(error)}`);
        this.ended(pen);
      }
    });
  }

  display(slide: string): void {
    const content = this.stored.get(slide);
    if (!content || this.intended === slide) return;
    this.latest ??= slide;
    this.intended = slide;
    const step = this.atStep;
    this.enqueue(async (alive) => {
      try {
        await this.open(slide, content, step, null, alive);
      } catch (error) {
        if (alive()) this.hooks.onFault(`show ${slide}: ${message(error)}`);
      }
    });
  }

  pick(slide: string): void {
    if (!this.stored.has(slide)) return;
    this.picked = slide === this.latest ? null : slide;
    this.display(slide);
  }

  follow(): void {
    this.picked = null;
    if (this.latest !== null) this.display(this.latest);
  }

  finish(slide: string, step: number): void {
    if (this.intended !== slide || !this.pens.has(penKey({ slide, step }))) return;
    this.enqueue(async (alive) => {
      try {
        const report = await this.stage.show(step);
        if (alive()) this.noteReport(slide, report);
      } catch (error) {
        if (alive()) this.hooks.onFault(`show ${slide} step ${String(step)}: ${message(error)}`);
      }
      if (alive()) this.ended({ slide, step });
    });
  }

  redraw(slide: string, person: Pick<Slide, "ink" | "arranged">): void {
    const content = this.stored.get(slide);
    if (!content) return;
    const next = { ...content, ...person };
    this.stored.set(slide, next);
    if (this.shown !== slide || this.intended !== slide) return;
    const step = this.reached.get(slide) ?? null;
    this.enqueue(async (alive) => {
      try {
        await this.open(slide, next, step, null, alive);
      } catch (error) {
        if (alive()) this.hooks.onFault(`redraw ${slide}: ${message(error)}`);
      }
    });
  }

  replace(slides: Map<string, Slide>): void {
    this.stored = new Map(slides);
    for (const slide of [...this.reached.keys()]) if (!slides.has(slide)) this.reached.delete(slide);
    if (this.intended !== null && !slides.has(this.intended)) this.intended = null;
    if (this.picked !== null && !slides.has(this.picked)) this.picked = null;
    if (this.latest !== null && !slides.has(this.latest)) this.latest = null;
  }

  reset(): void {
    this.epoch++;
    this.tail = Promise.resolve();
    this.stored = new Map();
    this.reached = new Map();
    this.reports = new Map();
    this.pens = new Map();
    this.shown = null;
    this.held = null;
    this.intended = null;
    this.picked = null;
    this.latest = null;
    this.atStep = null;
  }

  private async open(
    slide: string,
    content: Slide,
    upTo: number | null,
    keeping: Pen | null,
    alive: () => boolean,
  ): Promise<void> {
    const before = this.pens.size;
    this.pens = new Map(keeping && this.pens.has(penKey(keeping)) ? [[penKey(keeping), keeping]] : []);
    this.shown = slide;
    this.held = null;
    this.atStep = null;
    const loaded = await this.stage.load(content, { motion: !this.hooks.reduceMotion(), id: slide });
    if (!alive()) return;
    this.held = { slide, content };
    this.noteReport(slide, loaded);
    if (keeping === null && upTo !== null) {
      const report = await this.stage.show(upTo);
      if (!alive()) return;
      this.noteReport(slide, report);
    }
    this.atStep = keeping?.step ?? upTo;
    if (before > 0 && this.pens.size === 0) this.hooks.onPenEnded();
  }

  private tailOnStage(slide: string, next: Slide): string[] | null {
    if (this.shown !== slide || this.held?.slide !== slide) return null;
    return tailOf(this.held.content, next);
  }

  private placed(pen: Pen): void {
    if (pen.placed || this.pens.get(penKey(pen)) !== pen) return;
    pen.placed = true;
    if (!this.unplaced) this.hooks.onPlaced();
  }

  private noteReport(slide: string, report: Report): void {
    const json = JSON.stringify(report);
    this.reports.set(slide, json);
    this.hooks.onReport(slide, json);
  }

  private enqueue(job: (alive: () => boolean) => Promise<void>): void {
    const mine = this.epoch;
    const alive = () => mine === this.epoch;
    this.tail = this.tail.then(async () => {
      if (alive()) await job(alive);
    });
  }

  private ended(pen: Pick<Pen, "slide" | "step">): void {
    if (!this.pens.delete(penKey(pen)) || this.pens.size > 0) return;
    this.hooks.onPenEnded();
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
