import { framesExtent, SlideFrames } from "../canvas/frames";
import type { Viewport } from "../canvas/viewport";
import type { BoardHost } from "../host/board-host";
import type { Report } from "../host/messages";
import type { Deck } from "./deck";

const LABEL_H = 56;

export interface ReplayStatus {
  state: "loading" | "playing" | "done" | "error";
  slide: number;
  step: number;
  things: number;
  errors: number;
  failedChecks: number;
  problems: string[];
  message: string;
}

export interface ReplayOptions {
  speed: number;
}

export class Replay {
  private readonly lastReports: Report[] = [];
  readonly frames: SlideFrames;

  constructor(
    private readonly viewport: Viewport,
    host: BoardHost,
    private readonly deck: Deck,
    private readonly options: ReplayOptions,
    private readonly onStatus: (status: ReplayStatus) => void,
  ) {
    this.host = host;
    this.frames = new SlideFrames(viewport, host);
  }

  private readonly host: BoardHost;

  get follow(): boolean {
    return this.frames.following;
  }

  set follow(on: boolean) {
    this.frames.following = on;
  }

  fitAll(): void {
    const all = framesExtent(this.frames.boxes());
    if (all) this.viewport.flyTo(this.viewport.fitBox({ ...all, y: all.y - LABEL_H, h: all.h + LABEL_H }));
  }

  async run(): Promise<void> {
    const { world } = this.viewport;
    this.deck.slides.forEach((entry, index) => {
      const box = this.frames.place(`slide-${index.toString()}`);
      const label = document.createElement("div");
      label.className = "slot-label";
      label.textContent = `${(index + 1).toString()}. ${entry.title}`;
      Object.assign(label.style, { left: `${box.x.toString()}px`, top: `${(-LABEL_H).toString()}px` });
      world.append(label);
    });
    this.status("loading", 0, 0, null, "starting the board");
    await this.host.ready();
    for (const [index, entry] of this.deck.slides.entries()) {
      this.status("loading", index, 0, null, `loading ${entry.title}`);
      this.note(index, await this.frames.load(entry.slide, { id: `slide-${index.toString()}` }));
      for (let step = 0; step < entry.slide.parts.length; step++) {
        const { report } = await this.frames.play(step, { speed: this.options.speed });
        this.note(index, report);
        this.status("playing", index, step, report, `${entry.title}, step ${(step + 1).toString()}`);
      }
    }
    await this.frames.snapshotLive();
    this.status("done", this.deck.slides.length - 1, 0, null, "done");
    if (this.follow) this.fitAll();
  }

  private note(index: number, report: Report): void {
    this.lastReports[index] = report;
  }

  private status(
    state: ReplayStatus["state"],
    slide: number,
    step: number,
    report: Report | null,
    message: string,
  ): void {
    const reports = this.lastReports;
    const errors = reports.reduce((total, last) => total + last.errors.length, 0);
    const failedChecks = reports.reduce(
      (total, last) => total + last.checks.filter((check) => !check.ok).length,
      0,
    );
    const problems = reports.flatMap((last, index) => [
      ...last.errors.map((error) => `slide ${(index + 1).toString()} ${error.kind}: ${error.message}`),
      ...last.checks
        .filter((check) => !check.ok)
        .map((check) => `slide ${(index + 1).toString()} ${check.id}: ${check.detail ?? ""}`),
    ]);
    this.onStatus({
      state,
      slide,
      step,
      things: report?.things.length ?? 0,
      errors,
      failedChecks,
      problems,
      message,
    });
  }
}
