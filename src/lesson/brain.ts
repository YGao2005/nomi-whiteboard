import init, * as wasm from "../../packages/lesson-wasm/pkg/nomi_lesson_wasm.js";
import type { Fixtures, LogLine } from "./types";

export type Wasm = typeof wasm;

let started: Promise<unknown> | null = null;
let loaded = false;

export const load = async (): Promise<Wasm> => {
  started ??= init();
  await started;
  loaded = true;
  return wasm;
};

export const facade = (): Wasm => {
  if (!loaded) throw new Error("the lesson wasm is not loaded: await load() first");
  return wasm;
};

export const runScript = async (script: string, fixtures: Fixtures): Promise<LogLine[]> =>
  JSON.parse((await load()).run_script(script, JSON.stringify(fixtures))) as LogLine[];

export const startKind = (text: string): "lesson" | "free" =>
  JSON.parse(facade().start_kind(text)) === "lesson" ? "lesson" : "free";
