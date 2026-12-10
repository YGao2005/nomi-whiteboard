import { camera, cameraTune } from "../rules";
import type { Area, Move, PersonState, Signals } from "../types";
import type { LessonBoard } from "./ports";
import type { Words } from "./rules";

const SLIDE_TEXT_PT = 20;

export interface CameraHost {
  board: LessonBoard;
  words(): Words;
  reduceMotion(): boolean;
  slideNumber(slide: string): number | null;
  ready(unit: number): void;
  cued(label: string | null): void;
}

export class LessonCamera {
  person: PersonState = "idle";

  private held: number | null = null;
  private moving: string | null = null;
  private last: Area | null = null;
  private cue: { label: string; target: Area } | null = null;
  private epoch = 0;

  constructor(private readonly host: CameraHost) {}

  get holding(): boolean {
    return this.held !== null;
  }

  reset(): void {
    this.epoch++;
    this.held = null;
    this.moving = null;
    this.last = null;
    this.cue = null;
    this.person = "idle";
  }

  frame(unit: number, slides: string[]): void {
    const target = this.host.board.slideArea(slides);
    if (!target) {
      this.host.ready(unit);
      return;
    }
    const decided = camera(this.signals(target, true), this.person, this.mode());
    switch (decided.type) {
      case "stay":
        this.clearCue();
        this.host.ready(unit);
        break;
      case "move":
        this.clearCue();
        this.fly(decided.to, target, () => {
          this.host.ready(unit);
        });
        break;
      case "cue":
        this.showCue(target, slides[0], decided.pulse_after_ms, decided.hold);
        if (decided.hold) this.held = unit;
        else this.host.ready(unit);
        break;
    }
  }

  follow(slide: string): boolean {
    const target = this.host.board.slideArea([slide]);
    if (!target) return false;
    const decided = camera({ ...this.signals(target, true), new_slide: true }, this.person, this.mode());
    switch (decided.type) {
      case "stay":
        this.clearCue();
        return false;
      case "move":
        this.clearCue();
        this.moving = slide;
        this.fly(decided.to, target, () => {
          if (this.moving === slide) this.moving = null;
        });
        return true;
      case "cue":
        this.showCue(target, slide, decided.pulse_after_ms, false);
        return false;
    }
  }

  cueFor(slide: string): void {
    const target = this.host.board.slideArea([slide]);
    if (slide === this.moving || !target) return;
    const decided = camera(this.signals(target, false), this.person, this.mode());
    if (decided.type === "cue") this.showCue(target, slide, decided.pulse_after_ms, false);
    else this.clearCue();
  }

  refit(slide: string): void {
    const target = this.host.board.slideArea([slide]);
    if (!target) return;
    const decided = camera({ ...this.signals(target, true), refit: true }, this.person, "follow");
    if (decided.type === "move") this.fly({ ...decided.to, ease: "out" }, target, () => undefined);
  }

  personMove(target: Area, unit: number | null): void {
    const decided = camera({ ...this.signals(target, true), next_reveal: true }, "idle", "follow");
    this.held = null;
    this.clearCue();
    if (decided.type !== "move") {
      if (unit !== null) this.host.ready(unit);
      return;
    }
    this.fly({ ...decided.to, ease: "out" }, target, () => {
      if (unit !== null) this.host.ready(unit);
    });
  }

  showMe(slide: string | null): void {
    const unit = this.held;
    if (unit === null || slide === null) return;
    const target = this.host.board.slideArea([slide]);
    if (target) this.personMove(target, unit);
  }

  cueClicked(): void {
    const { cue } = this;
    if (cue) this.personMove(cue.target, this.held);
  }

  drops(pan: number, zoomRatio: number): boolean {
    const tune = cameraTune();
    const far = Number(tune["follow_drop_pt"]);
    const zoom = Number(tune["follow_drop_zoom_pct"]) / 100;
    return pan > far || Math.abs(zoomRatio - 1) > zoom;
  }

  private mode(): "follow" | "free" {
    return this.host.board.following ? "follow" : "free";
  }

  private fly(move: Move, box: Area, then: () => void): void {
    this.last = move.target;
    const mine = this.epoch;
    void this.host.board.run({ ...move, target: box }).then(() => {
      if (mine === this.epoch) then();
    });
  }

  private showCue(target: Area, slide: string | undefined, pulse: number, hold: boolean): void {
    const n = slide === undefined ? null : this.host.slideNumber(slide);
    const label = n === null ? "here" : `slide ${n.toString()}`;
    this.cue = { label, target };
    this.host.cued(label);
    this.host.board.showCue({ target, label, pulseAfterMs: pulse, hold });
  }

  private clearCue(): void {
    if (!this.cue) return;
    this.cue = null;
    this.host.cued(null);
    this.host.board.showCue(null);
  }

  private signals(target: Area, edge: boolean): Signals {
    const { board } = this.host;
    return {
      view: board.view(),
      zoom: board.zoom(),
      target,
      text_pt: SLIDE_TEXT_PT,
      unit_edge: edge,
      voice: this.host.words() === "voice",
      next_reveal: false,
      slide_step: this.last !== null && this.last.w === target.w && this.last.h === target.h,
      reduce_motion: this.host.reduceMotion(),
    };
  }
}
