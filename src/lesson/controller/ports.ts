import type { Played } from "../../host/board-host";
import type { Report, Slide } from "../../host/messages";
import type { LessonHost } from "../host";
import type { Area, Move } from "../types";

export type LessonSession = Pick<
  LessonHost,
  | "start"
  | "send"
  | "boardPut"
  | "boardRemove"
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
  look?(): Promise<string | null>;
  submitInk(): void;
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
  prefetch?(text: string): void;
}

export interface EarsHandlers {
  words: (settled: string, pending: string) => void;
  ended: () => void;
}

export interface Ears {
  start(on: EarsHandlers): boolean;
  stop(): void;
}

export interface PicturePort {
  want(action: string): Promise<void>;
}

export interface SlideStage {
  load(slide: Slide, options?: { motion?: boolean; id?: string }): Promise<Report>;
  add(parts: string[]): void;
  play(step: number, options?: { speed?: number; within?: number; onPlaced?: () => void }): Promise<Played>;
  show(step: number): Promise<Report>;
}
