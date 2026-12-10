import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import type { Effect, Fixtures, LogLine } from "../src/lesson/brain";

const fixtures = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "packages",
  "lesson-wasm",
  "test",
  "fixtures",
);

const deck = (name: string): Fixtures =>
  readdirSync(join(fixtures, "decks", name))
    .filter((file) => file.endsWith(".jsonl"))
    .map((file): [string, string] => [
      file.replace(/\.jsonl$/, ""),
      readFileSync(join(fixtures, "decks", name, file), "utf8"),
    ]);

const script = (name: string): string => readFileSync(join(fixtures, "scripts", name), "utf8");

const simulate = async (page: Page, name: string, decks: string): Promise<LogLine[]> =>
  page.evaluate(
    async ([text, files]) => {
      const path = "/src/lesson/brain.ts";
      const brain = (await import(path)) as { runScript: (s: string, f: unknown) => Promise<unknown> };
      return brain.runScript(text, files) as Promise<LogLine[]>;
    },
    [script(name), deck(decks)] as const,
  );

const effects = (log: LogLine[]): Effect[] => log.flatMap((line) => line.effects);
const has = (log: LogLine[], type: string): number =>
  effects(log).filter((effect) => effect.type === type).length;

test.describe("the lesson brain in wasm gives the effects of the Rust tests", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("the happy lesson runs every stage to done", async ({ page }) => {
    const log = await simulate(page, "lesson-happy.jsonl", "caching");
    const stages = log.map((line) => line.session);
    for (const stage of ["warmup", "prime", "try_first", "teach", "practice", "check", "wrap", "done"]) {
      expect(stages).toContain(stage);
    }
    expect(has(log, "emit_attempt")).toBe(8);
    expect(has(log, "streak_day")).toBe(1);
    expect(has(log, "save_version")).toBe(has(log, "request"));
  });

  test("the interrupt, stuck, resume lesson cuts, continues and picks up", async ({ page }) => {
    const log = await simulate(page, "lesson-interrupt-stuck-resume.jsonl", "caching");
    const all = effects(log);
    expect(all.some((effect) => effect.type === "transcript" && effect["cut"] === true)).toBe(true);
    expect(all.filter((effect) => effect.type === "show_chip")).toEqual([]);
    const kinds = all
      .filter((effect) => effect.type === "request")
      .map((effect) => (effect["brief"] as { kind: string }).kind);
    expect(kinds).toContain("worked_example");
    expect(kinds).not.toContain("review");
    expect(all.some((effect) => effect.type === "save_resume")).toBe(true);
    expect(log.at(-1)?.session).toBe("done");
  });

  test("the lecture hands off to a lesson", async ({ page }) => {
    const log = await simulate(page, "lecture-to-lesson.jsonl", "recursion");
    const chips = effects(log)
      .filter((effect) => effect.type === "show_chip")
      .map((effect) => (effect["chip"] as { chip: string }).chip);
    expect(chips).toContain("still_there");
    const handoff = log.find((line) => line.event.type === "ask");
    expect(handoff?.session).toBe("teach");
    const request = handoff?.effects.find((effect) => effect.type === "request");
    expect((request?.["brief"] as { session: string }).session).toBe("lesson");
  });

  for (const [name, decks] of [
    ["lesson-happy", "caching"],
    ["lesson-interrupt-stuck-resume", "caching"],
    ["lecture-to-lesson", "recursion"],
  ] as const) {
    test(`${name} gives the same log as the native Rust run`, async ({ page }) => {
      const log = await simulate(page, `${name}.jsonl`, decks);
      const golden = JSON.parse(readFileSync(join(fixtures, "golden", `${name}.json`), "utf8")) as LogLine[];
      expect(log.length).toBeGreaterThan(10);
      expect(log).toEqual(golden);
    });
  }
});
