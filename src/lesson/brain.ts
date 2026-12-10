import init, { run_script } from "../../packages/lesson-wasm/pkg/nomi_lesson_wasm.js";

export interface Effect {
  type: string;
  [field: string]: unknown;
}

export interface LogLine {
  t: number;
  from: "person" | "model" | "timer";
  event: { type: string; [field: string]: unknown };
  lane: unknown;
  session: string;
  effects: Effect[];
}

export type Fixtures = [kind: string, text: string][];

let started: Promise<unknown> | null = null;

export const runScript = async (script: string, fixtures: Fixtures): Promise<LogLine[]> => {
  started ??= init();
  await started;
  return JSON.parse(run_script(script, JSON.stringify(fixtures))) as LogLine[];
};
