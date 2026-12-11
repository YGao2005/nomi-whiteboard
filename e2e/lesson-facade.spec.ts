import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Wasm } from "../src/lesson/brain";
import type { Fixtures, LogLine, Out } from "../src/lesson/types";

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

const golden = (name: string): LogLine[] =>
  JSON.parse(readFileSync(join(fixtures, "golden", `${name}.json`), "utf8")) as LogLine[];

const report = readFileSync(join(fixtures, "report-heart-moon.json"), "utf8");

const brain = "/src/lesson/brain.ts";

const startLesson = {
  pace: "now",
  learner: { background: ["caching"], due: ["card-ttl"] },
  session_id: "s1",
};

const startEvent = {
  type: "start",
  kind: "lesson",
  concept: "caching",
  conceptual: true,
  plan: golden("lesson-happy")[0]?.event["plan"],
};

interface Holder {
  wasm: Wasm;
}

const area = (x: number, w: number) => ({ x, y: 0, w, h: 720 });

const signals = (target: ReturnType<typeof area>) => ({
  view: area(0, 1280),
  zoom: 1,
  target,
  text_pt: 18,
  unit_edge: true,
  voice: false,
  next_reveal: false,
  slide_step: true,
  reduce_motion: false,
  new_slide: false,
  refit: false,
});

test.describe("the lesson facade in wasm", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(async (path) => {
      const module = (await import(path)) as { load: () => Promise<Wasm> };
      (window as unknown as Holder).wasm = await module.load();
    }, brain);
  });

  test("Start gives the model call before the request effect, and the same effects as the native log", async ({
    page,
  }) => {
    const out = await page.evaluate(
      ([start, event]) => {
        const { Lesson } = (window as unknown as Holder).wasm;
        const lesson = new Lesson(JSON.stringify(start));
        const result = lesson.event(JSON.stringify(event), 0);
        lesson.free();
        return JSON.parse(result) as Out[];
      },
      [startLesson, startEvent] as const,
    );
    const kinds = out.map((item) => Object.keys(item)[0]);
    expect(kinds[0]).toBe("step");
    const call = kinds.indexOf("call");
    const request = out.findIndex((item) => "effect" in item && item.effect.type === "request");
    expect(call).toBeGreaterThan(0);
    expect(request).toBe(call + 1);
    const first = golden("lesson-happy")[0];
    const step = out[0];
    expect(step && "step" in step ? step.step : null).toEqual({
      event: first?.event,
      lane: first?.lane,
      session: first?.session,
      t: 0,
    });
    const effects = out.flatMap((item) => ("effect" in item ? [item.effect] : []));
    expect(effects).toEqual(first?.effects);
    const asked = out[call];
    const brief = asked && "call" in asked ? asked.call : null;
    expect(brief?.chat).toBeNull();
    expect(brief?.brief.kind).toBe("review");
    expect(brief?.turn).toBe(1);
  });

  test("a view set before the call reaches the request", async ({ page }) => {
    const board = await page.evaluate(
      ([start, event]) => {
        const { Lesson } = (window as unknown as Holder).wasm;
        const boards: string[] = [];
        for (const view of [undefined, { view: [0, 0, 640, 360], focus: null }]) {
          const lesson = new Lesson(JSON.stringify(start));
          if (view) lesson.set_view(JSON.stringify(view));
          const out = JSON.parse(lesson.event(JSON.stringify(event), 0)) as Out[];
          const call = out.find((item) => "call" in item);
          boards.push(JSON.stringify(call && "call" in call ? call.call.request : null));
          lesson.free();
        }
        return boards;
      },
      [startLesson, startEvent] as const,
    );
    expect(board[0]).toContain("1280");
    expect(board[1]).toContain("640");
    expect(board[1]).not.toEqual(board[0]);
  });

  test("a fresh lesson has no ink, no slides and no tape marks", async ({ page }) => {
    const got = await page.evaluate((start) => {
      const { Lesson } = (window as unknown as Holder).wasm;
      const lesson = new Lesson(JSON.stringify(start));
      const result = {
        ink: lesson.has_ink(),
        slides: JSON.parse(lesson.slides()) as unknown[],
        marks: JSON.parse(lesson.tape_marks(JSON.stringify({ clip: 0, word: 0 }), undefined)) as unknown[],
        snapshot: JSON.parse(lesson.snapshot()) as { session: { kind: string }; session_id: string },
        report: lesson.slide_report("nothing", "{}"),
        badReport: lesson.slide_report("nothing", "not json"),
        said: lesson.fast_may_say("okay"),
      };
      lesson.free();
      return result;
    }, startLesson);
    expect(got.ink).toBe(false);
    expect(got.slides).toEqual([]);
    expect(got.marks).toEqual([]);
    expect(got.snapshot.session.kind).toBe("free");
    expect(got.snapshot.session_id).toBe("s1");
    expect(got.report).toBe(false);
    expect(got.badReport).toBe(false);
    expect(typeof got.said).toBe("boolean");
  });

  test("the camera stays on a slide in view and moves to one out of view", async ({ page }) => {
    const [seen, away] = await page.evaluate(
      ([near, far]) => {
        const { camera } = (window as unknown as Holder).wasm;
        return [
          JSON.parse(camera(JSON.stringify(near), "idle", "follow")),
          JSON.parse(camera(JSON.stringify(far), JSON.stringify("idle"), JSON.stringify("follow"))),
        ] as { type: string }[];
      },
      [signals(area(0, 1280)), signals(area(1400, 1280))] as const,
    );
    expect(seen).toEqual({ type: "stay" });
    expect(away?.type).toBe("move");
  });

  test("the default camera mode follows in a lesson and on a free board", async ({ page }) => {
    const modes = await page.evaluate(() => {
      const { default_mode } = (window as unknown as Holder).wasm;
      return [default_mode("lesson", "teach"), default_mode("free", "free")].map(
        (text) => JSON.parse(text) as string,
      );
    });
    expect(modes).toEqual(["follow", "follow"]);
  });

  test("the camera tune and the lesson speeds come from the Rust defaults", async ({ page }) => {
    const [tune, speeds] = await page.evaluate(() => {
      const { camera_tune, speeds } = (window as unknown as Holder).wasm;
      return [
        JSON.parse(camera_tune()) as Record<string, unknown>,
        JSON.parse(speeds()) as number[],
      ] as const;
    });
    expect(Object.keys(tune).length).toBeGreaterThan(3);
    expect(speeds).toContain(1);
  });

  test("a ring round a picture part names the part; a ring round nothing, or with no area, still asks", async ({
    page,
  }) => {
    const ring = (x: number, y: number, r: number): [number, number][] =>
      Array.from({ length: 24 }, (_, i) => {
        const angle = (i * Math.PI * 2) / 24;
        return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
      });
    type Found = {
      hit: { thing: string; part: string | null } | null;
      question: string;
      near: string | null;
    };
    const [named, nothing, tiny, unreported] = await page.evaluate(
      ([text, round, empty, line]) => {
        const { circle } = (window as unknown as Holder).wasm;
        return [
          JSON.parse(circle(JSON.stringify(round), text)) as Found,
          JSON.parse(circle(JSON.stringify(empty), text)) as Found,
          JSON.parse(circle(JSON.stringify(line), text)) as Found,
          JSON.parse(circle(JSON.stringify(round))) as Found,
        ];
      },
      [
        report,
        ring(625, 175, 60),
        ring(2000, 2000, 30),
        [
          [0, 0],
          [1, 1],
        ],
      ] as const,
    );
    expect(named).toMatchObject({
      hit: { thing: "heart", part: "aorta" },
      question: "I circled the aorta of the heart. What is it?",
      near: null,
    });
    for (const unsure of [nothing, tiny, unreported]) {
      expect(unsure.hit).toBeNull();
      expect(unsure.question).toBe("I circled this. What is it?");
      expect(unsure.near).toMatch(/^the ring \[/);
    }
    expect(nothing.near).toContain(
      "[1970,1970,2030,2030] (slide units) has none of your things inside it or near it",
    );
  });

  test("the replay model answers a brief with the lines of its fixture", async ({ page }) => {
    const lines = await page.evaluate(
      ([files, start, event]) => {
        const { Lesson, Replay } = (window as unknown as Holder).wasm;
        const lesson = new Lesson(JSON.stringify(start));
        const out = JSON.parse(lesson.event(JSON.stringify(event), 0)) as Out[];
        lesson.free();
        const call = out.find((item) => "call" in item);
        const replay = new Replay(JSON.stringify(files));
        const reply = JSON.parse(
          replay.reply(JSON.stringify(call && "call" in call ? call.call.brief : null)),
        ) as string[];
        replay.free();
        return reply;
      },
      [deck("caching"), startLesson, startEvent] as const,
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(JSON.parse(line)).toHaveProperty("t");
  });

  test("the person's boxes, labels and arrows reach the request as shapes with their text and ends", async ({
    page,
  }) => {
    const sketches = [
      { id: "P1", kind: "rect", x: 100, y: 100, w: 200, h: 80, color: 0, width: 3, dashed: false },
      {
        id: "P1-label",
        kind: "text",
        x: 100,
        y: 100,
        w: 200,
        h: 80,
        text: "app",
        color: 0,
        width: 3,
        dashed: false,
      },
      { id: "P2", kind: "ellipse", x: 600, y: 100, w: 200, h: 80, color: 0xd1242f, width: 5, dashed: true },
      {
        id: "P2-label",
        kind: "text",
        x: 600,
        y: 100,
        w: 200,
        h: 80,
        text: "cache",
        color: 0,
        width: 3,
        dashed: false,
      },
      {
        id: "A1",
        kind: "arrow",
        x: 0,
        y: 0,
        w: 0,
        h: 0,
        points: [
          [300, 140],
          [600, 140],
        ],
        from: "P1",
        to: "P2",
        color: 0x0b5cd5,
        width: 3,
        dashed: false,
      },
    ];
    const got = await page.evaluate(
      ([start, event, put]) => {
        const { Lesson } = (window as unknown as Holder).wasm;
        const request = (remove: string[]) => {
          const lesson = new Lesson(JSON.stringify(start));
          lesson.set_view(JSON.stringify({ view: [0, 0, 1280, 800], focus: null }));
          lesson.board_put(JSON.stringify(put));
          lesson.board_remove(JSON.stringify(remove));
          lesson.person_did(JSON.stringify({ added: put.map((s) => s.id), changed: [], removed: [] }));
          const out = JSON.parse(lesson.event(JSON.stringify(event), 0)) as Out[];
          lesson.free();
          const call = out.find((item) => "call" in item);
          return (call && "call" in call ? call.call.request : null) as { board: string; did: string } | null;
        };
        return { all: request([]), cut: request(["P2", "P2-label"]) };
      },
      [startLesson, startEvent, sketches] as const,
    );
    expect(got.all?.board).toContain("s1 rect [100,100,300,180] black\n");
    expect(got.all?.board).toContain('s2 text [100,100,300,180] black "app"');
    expect(got.all?.board).toContain("s3 ellipse [600,100,800,180] red\n");
    expect(got.all?.board).toContain('s4 text [600,100,800,180] black "cache"');
    expect(got.all?.board).toMatch(/s5 arrow \[\d+,\d+\] to \[\d+,\d+\] blue from s1 to s3\n/);
    expect(got.all?.did).toBe("added s1, s2, s3, s4, s5");
    expect(got.cut?.board).not.toContain("ellipse");
    expect(got.cut?.board).toMatch(/s3 arrow \[\d+,\d+\] to \[\d+,\d+\] blue from s1\n/);
  });
});
