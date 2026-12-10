import type { LessonHost } from "../host";
import type { Area, Move } from "../types";

export type LessonSession = Pick<
  LessonHost,
  | "start"
  | "send"
  | "personDid"
  | "slideReport"
  | "answerDrawing"
  | "slides"
  | "fastMaySay"
  | "snapshot"
  | "tapeMarks"
  | "dispose"
>;

export interface Cue {
  target: Area;
  label: string;
  pulseAfterMs: number;
  hold: boolean;
}

export interface LessonBoard {
  view(): Area;
  zoom(): number;
  following: boolean;
  slideArea(slides: string[]): Area | null;
  placeSlide(id: string, n: number, title: string): void;
  run(move: Move): Promise<void>;
  showCue(cue: Cue | null): void;
  ring(area: Area, ms: number, muted: boolean): void;
  dim(slides: string[], on: boolean): void;
  removeSlides(ids: string[]): void;
  undoPerson(): void;
  drawnArea(): Area | null;
}

export interface SlideStep {
  slide: string;
  step: number;
}

export interface SpeechHandlers {
  word?: (at: number, length: number) => void;
  done: () => void;
  cut?: () => void;
}

export interface Speaker {
  readonly kind: "system" | "tavus";
  speed: number;
  say(text: string, on: SpeechHandlers): void;
  stop(): void;
}

export interface EarsHandlers {
  words: (settled: string, pending: string) => void;
  ended: () => void;
}

export interface Ears {
  start(on: EarsHandlers): boolean;
  stop(): void;
}

export interface SlideStage {
  readonly webgl: boolean;
  readonly penOpen: boolean;
  onPenEnded: (() => void) | null;
  load(slide: unknown, motion: "full" | "reduced"): void;
  add(parts: unknown[]): Promise<void>;
  play(step: SlideStep, speed: number): Promise<void>;
  show(step: SlideStep): void;
}
