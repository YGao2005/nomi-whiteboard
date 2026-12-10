import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { Fixtures } from "../../src/lesson/types";

const fixtures = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "packages",
  "lesson-wasm",
  "test",
  "fixtures",
);

export const deck = (name: string): Fixtures =>
  readdirSync(join(fixtures, "decks", name))
    .filter((file) => file.endsWith(".jsonl"))
    .map((file): [string, string] => [
      file.replace(/\.jsonl$/, ""),
      readFileSync(join(fixtures, "decks", name, file), "utf8"),
    ]);

export interface Kit {
  brain: { load: () => Promise<unknown> };
  testkit: typeof import("../../src/lesson/controller/testkit");
  controller: typeof import("../../src/lesson/controller/controller");
  rules: typeof import("../../src/lesson/controller/rules");
  text: typeof import("../../src/lesson/controller/text");
  timers: typeof import("../../src/lesson/controller/timers");
  clock: typeof import("../../src/lesson/clock");
  transport: typeof import("../../src/lesson/transport");
  slots: typeof import("../../src/canvas/slots");
}

declare global {
  interface Window {
    kit: Kit;
  }
}

export const loadKit = async (page: Page): Promise<void> => {
  await page.goto("/");
  await page.evaluate(async () => {
    const get = async (path: string) => (await import(path)) as unknown;
    const kit = {
      brain: await get("/src/lesson/brain.ts"),
      testkit: await get("/src/lesson/controller/testkit.ts"),
      controller: await get("/src/lesson/controller/controller.ts"),
      rules: await get("/src/lesson/controller/rules.ts"),
      text: await get("/src/lesson/controller/text.ts"),
      timers: await get("/src/lesson/controller/timers.ts"),
      clock: await get("/src/lesson/clock.ts"),
      transport: await get("/src/lesson/transport.ts"),
      slots: await get("/src/canvas/slots.ts"),
    } as Kit;
    await kit.brain.load();
    window.kit = kit;
  });
};
