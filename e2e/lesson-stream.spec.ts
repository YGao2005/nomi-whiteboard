import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Wasm } from "../src/lesson/brain";
import type { Out } from "../src/lesson/types";

const fixtures = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "packages",
  "lesson-wasm",
  "test",
  "fixtures",
);

const levers = readFileSync(join(fixtures, "tags", "levers", "question.html"), "utf8");

const brain = "/src/lesson/brain.ts";

interface Holder {
  wasm: Wasm;
}

interface Pushed {
  out: Out[];
  open: boolean;
}

const lines = [
  { t: "unit", say: "What does a cache keep?", end: "wait_for_person" },
  { t: "unit", say: "It is an extra unit." },
  { t: "unit", say: "It is another extra unit." },
]
  .map((line) => `${JSON.stringify(line)}\n`)
  .join("");

test.describe("the lesson facade reads a streamed reply", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(async (path) => {
      const module = (await import(path)) as { load: () => Promise<Wasm> };
      (window as unknown as Holder).wasm = await module.load();
    }, brain);
  });

  test("a tag reply pushed one character at a time gives the same output as the whole reply", async ({
    page,
  }) => {
    const runs = await page.evaluate((fixture) => {
      const { Lesson, Replay } = (window as unknown as Holder).wasm;
      const open = (reader: string) => {
        const lesson = new Lesson(
          JSON.stringify({ pace: "now", learner: { background: ["caching"] }, reader }),
        );
        const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
        const out = JSON.parse(lesson.event(JSON.stringify(start), 0)) as Out[];
        const call = out.find((item) => "call" in item);
        if (!call || !("call" in call)) throw new Error("no call");
        const replay = new Replay(JSON.stringify([["question", fixture]]));
        const reply = (JSON.parse(replay.reply(JSON.stringify(call.call.brief))) as string[])
          .map((line) => `${line}\n`)
          .join("");
        replay.free();
        return { lesson, turn: call.call.turn, reply };
      };
      const play = (reader: string, chunks: (reply: string) => string[]) => {
        const { lesson, turn, reply } = open(reader);
        const all: Out[] = [];
        const opens: boolean[] = [];
        for (const chunk of chunks(reply)) {
          const pushed = JSON.parse(lesson.push(turn, chunk, 2000)) as Pushed;
          all.push(...pushed.out);
          opens.push(pushed.open);
        }
        const done = JSON.parse(lesson.finish(turn, 2000)) as Pushed;
        all.push(...done.out);
        lesson.free();
        return { all, opens, done };
      };
      return {
        whole: play("sniff", (reply) => [reply]),
        chars: play("sniff", (reply) => Array.from(reply)),
        tags: play("tags", (reply) => Array.from(reply)),
      };
    }, levers);
    expect(runs.chars.all).toEqual(runs.whole.all);
    expect(runs.tags.all).toEqual(runs.whole.all);
    expect(runs.whole.opens).toEqual([false]);
    const closed = runs.chars.opens.indexOf(false);
    expect(closed).toBe(runs.chars.opens.length - 2);
    expect(runs.chars.opens.slice(0, closed).every(Boolean)).toBe(true);
    expect(runs.chars.done).toEqual({ out: [], open: false });
    const out = runs.whole.all;
    const applied = out.flatMap((item) =>
      "effect" in item && item.effect.type === "apply" ? [item.effect] : [],
    );
    const marks = applied.map((effect) => effect["mark"]);
    const units = [1, 2, 3, 4, 5].map(
      (unit) => marks.filter((mark) => String(mark).startsWith(`t1u${String(unit)}m`)).length,
    );
    expect(units).toEqual([3, 1, 1, 2, 1]);
    expect(applied.every((effect) => effect["slide"] === "t1s1")).toBe(true);
    const actions = out.flatMap((item) => ("action" in item ? [item.action.mark] : []));
    expect(actions).toEqual(marks);
    const said = out.flatMap((item) =>
      "effect" in item && item.effect.type === "transcript" ? [item.effect["said"]] : [],
    );
    expect(said).toEqual([
      [
        "A seesaw turns on a pivot in the middle.",
        "The lighter child sits farther out.",
        "Each side turns it by weight times distance.",
        "The right side gives ten times two, also twenty.",
        "The right child moves to 1 m. Which side goes down?",
      ],
    ]);
  });

  test("a stream that is cut during a push stops reading, and later pushes give nothing", async ({
    page,
  }) => {
    const runs = await page.evaluate((reply) => {
      const { Lesson } = (window as unknown as Holder).wasm;
      const open = () => {
        const lesson = new Lesson(JSON.stringify({ pace: "now", learner: { background: ["caching"] } }));
        const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
        lesson.event(JSON.stringify(start), 0);
        return lesson;
      };
      const whole = open();
      const first = JSON.parse(whole.push(1, reply, 1000)) as Pushed;
      const later = JSON.parse(whole.push(1, '{"t":"unit","say":"Late."}\n', 1100)) as Pushed;
      const end = JSON.parse(whole.finish(1, 1200)) as Pushed;
      whole.free();
      const chars = open();
      const all: Out[] = [];
      const opens: boolean[] = [];
      for (const char of Array.from(reply)) {
        const pushed = JSON.parse(chars.push(1, char, 1000)) as Pushed;
        all.push(...pushed.out);
        opens.push(pushed.open);
      }
      chars.free();
      return { first, later, end, all, opens };
    }, lines);
    const types = runs.first.out.flatMap((item) => ("effect" in item ? [item.effect.type] : []));
    expect(types).toContain("drop_unit");
    expect(types).toContain("cancel_stream");
    expect(types.filter((type) => type === "narrate")).toHaveLength(1);
    expect(JSON.stringify(runs.first.out)).not.toContain("another extra unit");
    expect(runs.first.open).toBe(false);
    expect(runs.later).toEqual({ out: [], open: false });
    expect(runs.end).toEqual({ out: [], open: false });
    expect(runs.all).toEqual(runs.first.out);
    expect(runs.opens.indexOf(false)).toBeGreaterThan(0);
    expect(runs.opens.slice(runs.opens.indexOf(false)).every((open) => !open)).toBe(true);
  });

  test("fail gives a stream error, or the limit when the daily limit was reached", async ({ page }) => {
    const events = await page.evaluate(() => {
      const { Lesson } = (window as unknown as Holder).wasm;
      const failed = (message: string, limit: boolean) => {
        const lesson = new Lesson(JSON.stringify({ pace: "now", learner: { background: ["caching"] } }));
        const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
        lesson.event(JSON.stringify(start), 0);
        const out = JSON.parse(lesson.fail(1, message, limit, 500)) as Out[];
        const later = JSON.parse(lesson.push(1, "{}", 600)) as Pushed;
        lesson.free();
        const step = out[0];
        return { event: step && "step" in step ? step.step.event : null, later };
      };
      const empty = new Lesson(JSON.stringify({ pace: "now", learner: { background: ["caching"] } }));
      const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
      empty.event(JSON.stringify(start), 0);
      const ended = JSON.parse(empty.finish(1, 700)) as Pushed;
      const unknown = JSON.parse(empty.finish(9, 800)) as Pushed;
      empty.free();
      return {
        error: failed("the network broke", false),
        limit: failed("daily limit", true),
        ended,
        unknown,
      };
    });
    expect(events.error.event).toEqual({ type: "stream_error", turn: 1, message: "the network broke" });
    expect(events.limit.event).toEqual({ type: "limit_reached" });
    expect(events.error.later).toEqual({ out: [], open: false });
    const end = events.ended.out[0];
    expect(end && "step" in end ? end.step.event["type"] : null).toBe("stream_error");
    expect(events.ended.open).toBe(false);
    expect(events.unknown).toEqual({ out: [], open: false });
  });

  test("what the person drew goes into the request", async ({ page }) => {
    const dids = await page.evaluate(() => {
      const { Lesson } = (window as unknown as Holder).wasm;
      const request = (drew: boolean) => {
        const lesson = new Lesson(JSON.stringify({ pace: "now", learner: { background: ["caching"] } }));
        if (drew) lesson.person_did(JSON.stringify({ added: ["rec-1"] }));
        const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
        const out = JSON.parse(lesson.event(JSON.stringify(start), 0)) as Out[];
        lesson.free();
        const call = out.find((item) => "call" in item);
        return call && "call" in call ? (call.call.request as { did: string }).did : null;
      };
      return { plain: request(false), drew: request(true) };
    });
    expect(dids.drew).not.toEqual(dids.plain);
    expect(dids.drew).toContain("added 1");
  });
});
