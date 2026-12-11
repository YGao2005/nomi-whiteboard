import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Fixtures, LogLine } from "../src/lesson/types";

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

const script = (name: string): string => readFileSync(join(fixtures, "scripts", `${name}.jsonl`), "utf8");

const golden = (name: string): LogLine[] =>
  JSON.parse(readFileSync(join(fixtures, "golden", `${name}.json`), "utf8")) as LogLine[];

interface Modules {
  brain: { load: () => Promise<unknown> };
  parity: { runParity: (script: string, fixtures: Fixtures) => LogLine[] };
  host: typeof import("../src/lesson/host");
  clock: typeof import("../src/lesson/clock");
  transport: typeof import("../src/lesson/transport");
  rules: typeof import("../src/lesson/rules");
}

declare global {
  interface Window {
    lesson: Modules;
  }
}

test.describe("the TS host runs the lesson brain with a replayed model", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(async () => {
      const get = async (path: string) => (await import(path)) as unknown;
      const modules = {
        brain: await get("/src/lesson/brain.ts"),
        parity: await get("/src/lesson/parity.ts"),
        host: await get("/src/lesson/host.ts"),
        clock: await get("/src/lesson/clock.ts"),
        transport: await get("/src/lesson/transport.ts"),
        rules: await get("/src/lesson/rules.ts"),
      } as Modules;
      await modules.brain.load();
      window.lesson = modules;
    });
  });

  for (const [name, decks] of [
    ["lesson-happy", "caching"],
    ["lesson-interrupt-stuck-resume", "caching"],
    ["lecture-to-lesson", "recursion"],
  ] as const) {
    test(`${name}: the replayed lesson gives the same effects as the native Rust run`, async ({ page }) => {
      const log = await page.evaluate(([text, files]) => window.lesson.parity.runParity(text, files), [
        script(name),
        deck(decks),
      ] as const);
      expect(log.length).toBeGreaterThan(10);
      expect(log).toEqual(golden(name));
    });
  }

  test("a send inside an effect runs after the batch, and wasm is not entered twice", async ({ page }) => {
    const seen = await page.evaluate((files) => {
      const { clock: c, host: h, transport: t } = window.lesson;
      const clock = new c.ManualClock();
      const seen: string[] = [];
      let sent = false;
      const host = new h.LessonHost({
        clock,
        transport: new t.ReplayTransport({ fixtures: files, clock }),
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onStep: (step) => seen.push(`step:${step.event.type}:${step.from}`),
        onEffect: (effect) => {
          seen.push(`effect:${effect.type}`);
          if (effect.type === "save_version" && !sent) {
            sent = true;
            host.send({ type: "next" });
          }
        },
        onAction: () => undefined,
      });
      host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
      host.dispose();
      return seen;
    }, deck("caching"));
    const nested = seen.indexOf("step:next:person");
    expect(nested).toBeGreaterThan(seen.indexOf("effect:start_timer"));
    expect(seen.slice(0, 4)).toEqual([
      "step:start:person",
      "effect:skipped",
      "effect:save_version",
      "effect:request",
    ]);
  });

  test("onBatch comes once after the effects of each wasm call, and a send inside it waits for the next turn", async ({
    page,
  }) => {
    const seen = await page.evaluate((files) => {
      const { clock: c, host: h, transport: t } = window.lesson;
      const clock = new c.ManualClock();
      const seen: string[] = [];
      let sent = false;
      const host = new h.LessonHost({
        clock,
        transport: new t.ReplayTransport({ fixtures: files, clock }),
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onStep: (step) => seen.push(`step:${step.event.type}:${step.from}`),
        onEffect: (effect) => seen.push(`effect:${effect.type}`),
        onAction: () => undefined,
        onBatch: () => {
          seen.push(`batch:${host.snapshot().lane.lane}`);
          if (!sent) {
            sent = true;
            host.send({ type: "next" });
          }
        },
      });
      host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
      clock.run();
      host.dispose();
      return seen;
    }, deck("caching"));
    expect(seen.slice(0, 7)).toEqual([
      "step:start:person",
      "effect:skipped",
      "effect:save_version",
      "effect:request",
      "effect:start_timer",
      "batch:thinking",
      "step:next:person",
    ]);
    expect(seen.filter((item) => item.startsWith("batch")).length).toBeGreaterThan(3);
    for (let at = 0; at < seen.length; at++) {
      if (seen[at]?.startsWith("batch")) expect(seen[at + 1]?.startsWith("effect:")).toBeFalsy();
    }
  });

  test("onBatch does not run after dispose", async ({ page }) => {
    const batches = await page.evaluate((files) => {
      const { clock: c, host: h, transport: t } = window.lesson;
      const clock = new c.ManualClock();
      let batches = 0;
      const host = new h.LessonHost({
        clock,
        transport: new t.ReplayTransport({ fixtures: files, clock }),
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onEffect: (effect) => {
          if (effect.type === "request") host.dispose();
        },
        onAction: () => undefined,
        onBatch: () => batches++,
      });
      host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
      clock.run();
      return batches;
    }, deck("caching"));
    expect(batches).toBe(0);
  });

  test("a wasm error reaches onFatal, and the host takes nothing after it", async ({ page }) => {
    const result = await page.evaluate((files) => {
      const { clock: c, host: h, transport: t } = window.lesson;
      const clock = new c.ManualClock();
      const errors: string[] = [];
      const steps: string[] = [];
      const host = new h.LessonHost({
        clock,
        transport: new t.ReplayTransport({ fixtures: files, clock }),
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onStep: (step) => steps.push(step.event.type),
        onEffect: () => undefined,
        onAction: () => undefined,
        onFatal: (error) => errors.push(error.message),
      });
      host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
      const before = steps.length;
      host.send({ type: "not_an_event" });
      host.send({ type: "next" });
      clock.run();
      return { errors, before, after: steps.length };
    }, deck("caching"));
    expect(result.errors).toHaveLength(1);
    expect(result.after).toBe(result.before);
  });

  test("dispose stops the timers and the replayed stream", async ({ page }) => {
    const result = await page.evaluate((files) => {
      const { clock: c, host: h, transport: t } = window.lesson;
      const clock = new c.ManualClock();
      let steps = 0;
      const host = new h.LessonHost({
        clock,
        transport: new t.ReplayTransport({ fixtures: files, clock }),
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onStep: () => steps++,
        onEffect: () => undefined,
        onAction: () => undefined,
      });
      host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
      const started = steps;
      host.dispose();
      clock.run();
      return { started, after: steps };
    }, deck("caching"));
    expect(result.after).toBe(result.started);
  });

  test("the manual clock runs tasks by time and then by order of arrival, and a cancelled task does not run", async ({
    page,
  }) => {
    const order = await page.evaluate(() => {
      const clock = new window.lesson.clock.ManualClock();
      const ran: string[] = [];
      clock.after(5, () => ran.push("a"));
      clock.after(5, () => ran.push("b"));
      clock.after(1, () => {
        ran.push("c");
        clock.after(4, () => ran.push("d"));
      });
      clock.after(2, () => ran.push("never"))();
      clock.run();
      return { ran, now: clock.now() };
    });
    expect(order).toEqual({ ran: ["c", "a", "b", "d"], now: 5 });
  });

  test("the host and the rule functions give parsed values, never JSON strings", async ({ page }) => {
    const got = await page.evaluate((files) => {
      const { clock: c, host: h, transport: t, rules } = window.lesson;
      const clock = new c.ManualClock();
      const host = new h.LessonHost({
        clock,
        transport: new t.ReplayTransport({ fixtures: files, clock }),
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onEffect: () => undefined,
        onAction: () => undefined,
      });
      host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now", session_id: "s9" });
      const area = { x: 0, y: 0, w: 1280, h: 720 };
      const result = {
        snapshot: host.snapshot(),
        slides: host.slides(),
        marks: host.tapeMarks({ clip: 0, word: 0 }),
        marksBetween: host.tapeMarks({ clip: 0, word: 0 }, { clip: 1, word: 0 }),
        mode: rules.defaultMode("lesson", "teach"),
        free: rules.defaultMode("free", "free"),
        camera: rules.camera(
          {
            view: area,
            zoom: 1,
            target: area,
            text_pt: 18,
            unit_edge: true,
            voice: false,
            next_reveal: false,
            slide_step: true,
            reduce_motion: false,
          },
          "idle",
          "follow",
        ),
        speeds: rules.speeds(),
        tune: rules.cameraTune(),
        circle: rules.circle([[0, 0]], "{}"),
      };
      host.dispose();
      return result;
    }, deck("caching"));
    expect(got.snapshot.session_id).toBe("s9");
    expect(got.snapshot.session.kind).toBe("lesson");
    expect(got.slides).toEqual([]);
    expect(got.marks).toEqual([]);
    expect(got.marksBetween).toEqual([]);
    expect(got.mode).toBe("follow");
    expect(got.free).toBe("follow");
    expect(got.camera).toEqual({ type: "stay" });
    expect(got.speeds).toContain(1);
    expect(Object.keys(got.tune).length).toBeGreaterThan(3);
    expect(got.circle).toMatchObject({ hit: null, question: "I circled this. What is it?" });
  });
  test("a part whose report fails gets one repair through the transport and the fix comes back as a fix action", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { clock: c, host: h } = window.lesson;
      const clock = new c.ManualClock();
      const fixed = 'slide("Frog", 3, (g, t) => { K.tag(g, "head", [640, 300]); });';
      const reply = [
        "say: A frog has a head.",
        "```js",
        'slide("Frog", 3, (g, t) => { K.picture(g, "a long sentence about a frog", ["head"], 640, 360, 500); });',
        "```",
        "say: Look at it.",
        '<done grade="null" finished="false"/>',
        "",
      ].join("\n");
      const asked: string[] = [];
      const actions: { mark: string; json: string }[] = [];
      let slide = "";
      const host = new h.LessonHost({
        clock,
        transport: {
          open: (_call, sink) => {
            sink.delta(reply);
            sink.end();
            return () => undefined;
          },
          complete: (chat) => {
            asked.push(chat.role);
            return Promise.resolve(["```js", fixed, "```"].join("\n"));
          },
        },
        view: () => ({ view: [0, 0, 1280, 720], focus: null }),
        onEffect: () => undefined,
        onAction: (action) => {
          actions.push({ mark: action.mark, json: action.json });
          const play = JSON.parse(action.json) as { op: string; slide?: string };
          if (play.op === "play" && play.slide) slide = play.slide;
        },
      });
      host.start({ kind: "lesson", concept: "frog", conceptual: true, pace: "now" });
      clock.run();
      const report = { step: 0, errors: [{ step: 0, kind: "unknown-asset", message: "no picture" }] };
      const known = host.slideReport(slide, JSON.stringify(report));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const again = host.slideReport(slide, JSON.stringify(report));
      host.dispose();
      return { slide, known, again, asked, fixes: actions.filter((a) => a.mark.startsWith("fix-")) };
    });
    expect(got.slide).not.toBe("");
    expect(got.known).toBe(true);
    expect(got.asked).toEqual(["fast"]);
    expect(got.fixes).toHaveLength(1);
    const fix = JSON.parse(got.fixes[0]?.json ?? "{}") as { op: string; step: number; part: string };
    expect(fix.op).toBe("fix");
    expect(fix.step).toBe(0);
    expect(fix.part).toContain("K.tag");
  });
});
