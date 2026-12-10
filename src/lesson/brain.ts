import init, * as wasm from "../../packages/lesson-wasm/pkg/nomi_lesson_wasm.js";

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

export type Out =
  | { step: { event: LogLine["event"]; lane: unknown; session: string; t: number } }
  | { action: { turn: number; mark: string; json: string } }
  | {
      call: {
        turn: number;
        brief: { kind: string; [field: string]: unknown };
        request: unknown;
        chat: unknown;
      };
    }
  | { effect: Effect };

export type Fixtures = [kind: string, text: string][];

export type Wasm = typeof wasm;

let started: Promise<unknown> | null = null;

export const load = async (): Promise<Wasm> => {
  started ??= init();
  await started;
  return wasm;
};

export const runScript = async (script: string, fixtures: Fixtures): Promise<LogLine[]> =>
  JSON.parse((await load()).run_script(script, JSON.stringify(fixtures))) as LogLine[];
