import { blocksOf, stepsOfBlocks } from "./steps";

export interface StepFault {
  kind: string;
  text: string;
}

export interface StepCheck {
  k: number;
  things: string[];
  labels: string[];
  faults: StepFault[];
}

export interface SlideCheck {
  steps: StepCheck[];
}

export type CheckSlide = (code: string) => Promise<SlideCheck>;

export const checkSlide: CheckSlide = (code) =>
  Promise.resolve({
    steps: stepsOfBlocks(blocksOf(code), true).map((s) => ({
      k: s.k,
      things: s.things,
      labels: s.labels,
      faults: [],
    })),
  });
