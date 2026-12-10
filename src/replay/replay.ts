import type { Viewport } from "../canvas/viewport";
import { BOARD_SIZE, type BoardHost } from "../host/board-host";
import type { Report } from "../host/messages";
import type { Deck } from "./deck";

const SLOT_GAP = 240;
const SLOT_W = BOARD_SIZE.w + SLOT_GAP;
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

const slotBox = (index: number) => ({ x: index * SLOT_W, y: 0, w: BOARD_SIZE.w, h: BOARD_SIZE.h });

export class Replay {
  follow = true;
  private readonly lastReports: Report[] = [];

  constructor(
    private readonly viewport: Viewport,
    private readonly host: BoardHost,
    private readonly deck: Deck,
    private readonly options: ReplayOptions,
    private readonly onStatus: (status: ReplayStatus) => void,
  ) {}

  fitAll(): void {
    const last = this.deck.slides.length - 1;
    const box = { x: 0, y: -LABEL_H, w: last * SLOT_W + BOARD_SIZE.w, h: BOARD_SIZE.h + LABEL_H };
    this.viewport.flyTo(this.viewport.fitBox(box));
  }

  async run(): Promise<void> {
    const { world } = this.viewport;
    const frame = this.host.element;
    Object.assign(frame.style, { position: "absolute", top: "0", pointerEvents: "none" });
    world.append(frame);
    this.deck.slides.forEach((entry, index) => {
      const label = document.createElement("div");
      label.className = "slot-label";
      label.textContent = `${(index + 1).toString()}. ${entry.title}`;
      Object.assign(label.style, {
        left: `${(index * SLOT_W).toString()}px`,
        top: `${(-LABEL_H).toString()}px`,
      });
      world.append(label);
    });
    this.status("loading", 0, 0, null, "starting the board");
    await this.host.ready();
    for (const [index, entry] of this.deck.slides.entries()) {
      frame.style.left = `${(index * SLOT_W).toString()}px`;
      if (this.follow) this.viewport.flyTo(this.viewport.fitBox(slotBox(index)));
      this.status("loading", index, 0, null, `loading ${entry.title}`);
      this.note(index, await this.host.load(entry.slide));
      for (let step = 0; step < entry.slide.parts.length; step++) {
        const { report } = await this.host.play(step, { speed: this.options.speed });
        this.note(index, report);
        this.status("playing", index, step, report, `${entry.title}, step ${(step + 1).toString()}`);
      }
      const picture = document.createElement("img");
      picture.src = await this.host.snapshot();
      picture.alt = entry.title;
      picture.className = "slot-picture";
      Object.assign(picture.style, {
        left: `${(index * SLOT_W).toString()}px`,
        width: `${BOARD_SIZE.w.toString()}px`,
        height: `${BOARD_SIZE.h.toString()}px`,
      });
      world.insertBefore(picture, frame);
    }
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
