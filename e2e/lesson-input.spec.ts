import { expect, test } from "@playwright/test";
import { loadKit } from "./support/kit";
import { SLOT_W } from "../src/canvas/slots";

test.describe("what the learner does on the board reaches the engine: pen, edits, circles, drawn answers", () => {
  test.beforeEach(async ({ page }) => {
    await loadKit(page);
  });

  test("the pen going down and up goes to the engine, and a person who draws gets a cue instead of a camera move", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.board.area = { x: -5000, y: -5000, w: 1400, h: 900 };
      s.session.events = [];
      s.controller.pen(true);
      const down = [...s.session.events];
      s.board.moves.length = 0;
      s.board.areas.set("t3s1", { x: window.kit.slots.SLOT_W, y: 0, w: 1280, h: 720 });
      op(s, "m2", playLoad(0, { slide: "t3s1" }));
      await settle();
      const drawing = { moves: s.board.moves.length, cue: s.controller.state.cue };
      s.session.events = [];
      s.controller.pen(false);
      return { down, drawing, up: s.session.events };
    });
    expect(got.down).toEqual([{ type: "pen", down: true }]);
    expect(got.drawing).toEqual({ moves: 0, cue: "slide 2" });
    expect(got.up).toEqual([{ type: "pen", down: false }]);
  });

  test("an edit goes to the engine, and an edit of a slide says touched or slide deleted", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      s.session.events = [];
      s.controller.personEdit({ added: ["mine"], changed: ["t1s1", "other"], removed: ["t1s1", "else"] });
      return { diffs: s.session.diffs, events: s.session.events };
    });
    expect(got.diffs).toEqual([{ added: ["mine"], changed: ["t1s1", "other"], removed: ["t1s1", "else"] }]);
    expect(got.events).toEqual([
      { type: "touched", record: "t1s1" },
      { type: "slide_deleted", slide: "t1s1" },
    ]);
  });

  test("an open stroke is told to the engine as ink and then counted as sent", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const stroke = {
        id: "L1",
        before: 0,
        pts: [
          [10, 10],
          [60, 40],
          [120, 90],
        ] as [number, number][],
      };
      s.controller.stroke("t1s1", stroke);
      return {
        events: s.session.events,
        diffs: s.session.diffs,
        sent: s.board.inkSubmitted,
        transcript: s.controller.state.transcript.length,
      };
    });
    expect(got.events).toHaveLength(1);
    expect(got.events[0]).toMatchObject({ type: "drew", strokes: [{ id: "L1" }] });
    expect(got.diffs).toEqual([{ added: ["L1"], changed: [], removed: [] }]);
    expect(got.sent).toBe(1);
    expect(got.transcript).toBe(0);
  });

  test("a stroke reaches the engine's board in board space: its slide's place plus its own points", async ({
    page,
  }) => {
    const inks = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.board.areas.set("t1s1", { x: window.kit.slots.SLOT_W, y: 0, w: 1280, h: 720 });
      s.controller.stroke("t1s1", {
        id: "L1",
        before: 0,
        pts: [
          [10, 10],
          [60, 40],
          [120, 90],
        ],
      });
      return s.session.inks;
    });
    expect(inks).toEqual([
      [
        "L1",
        [
          [SLOT_W + 10, 10],
          [SLOT_W + 60, 40],
          [SLOT_W + 120, 90],
        ],
      ],
    ]);
  });

  test("a loop around a thing asks about it, rings it on its own slide, and says so in the transcript", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.stage.things = [
        {
          name: "heart",
          kind: "shape",
          step: 0,
          box: { x: 100, y: 100, w: 200, h: 200 },
          labels: [],
          parts: [],
        },
      ];
      s.board.areas.set("t1s1", { x: window.kit.slots.SLOT_W, y: 40, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.session.events = [];
      const around = Array.from({ length: 25 }, (_, at) => {
        const angle = (at / 24) * 2 * Math.PI;
        return [200 + Math.cos(angle) * 150, 200 + Math.sin(angle) * 150] as [number, number];
      });
      s.controller.stroke("t1s1", { id: "L1", before: 0, pts: around });
      return {
        events: s.session.events,
        rings: s.board.rings,
        last: s.controller.state.transcript.at(-1),
        notice: s.controller.state.notice,
        sent: s.board.inkSubmitted,
      };
    });
    expect(got.events).toEqual([{ type: "circled", text: "I circled the heart. What is it?", near: null }]);
    expect(got.rings).toEqual([{ area: { x: SLOT_W + 100, y: 140, w: 200, h: 200 }, muted: false }]);
    expect(got.last).toMatchObject({ who: "person", text: "I circled the heart. What is it?" });
    expect(got.notice).toBeNull();
    expect(got.sent).toBe(1);
  });

  test("a loop around a label asks what the label means", async ({ page }) => {
    const text = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.stage.things = [
        {
          name: "brain",
          kind: "ink",
          step: 0,
          box: { x: 100, y: 100, w: 400, h: 300 },
          labels: [{ text: "cerebrum", at: [180, 130], box: { x: 140, y: 120, w: 80, h: 20 } }],
          parts: [],
        },
      ];
      op(s, "m1", playLoad(0));
      await settle();
      s.session.events = [];
      const around = Array.from({ length: 25 }, (_, at) => {
        const angle = (at / 24) * 2 * Math.PI;
        return [180 + Math.cos(angle) * 60, 130 + Math.sin(angle) * 30] as [number, number];
      });
      s.controller.stroke("t1s1", { id: "L1", before: 0, pts: around });
      return s.session.events;
    });
    expect(text).toEqual([
      {
        type: "circled",
        text: 'I circled the label "cerebrum" of the brain. What does it mean?',
        near: null,
      },
    ]);
  });

  test("a loop around nothing rings muted and still asks, with the ring and what is near it for the tutor", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.session.events = [];
      const around = Array.from({ length: 25 }, (_, at) => {
        const angle = (at / 24) * 2 * Math.PI;
        return [900 + Math.cos(angle) * 80, 500 + Math.sin(angle) * 80] as [number, number];
      });
      s.controller.stroke("t1s1", { id: "L1", before: 0, pts: around });
      return {
        events: s.session.events,
        rings: s.board.rings,
        chip: s.controller.state.chips.map((chip) => chip.text),
        last: s.controller.state.transcript.at(-1),
        sent: s.board.inkSubmitted,
      };
    });
    expect(got.events).toEqual([
      {
        type: "circled",
        text: "I circled this. What is it?",
        near: expect.stringMatching(/^the ring \[820,420,980,580\] \(slide units\) /) as unknown,
      },
    ]);
    expect(got.rings).toHaveLength(1);
    expect(got.rings[0]?.muted).toBe(true);
    expect(got.chip).toEqual([]);
    expect(got.last).toMatchObject({ who: "person", text: "I circled this. What is it?" });
    expect(got.sent).toBe(1);
  });

  test("a loop that is too small, or has too few points or an open end, is ink and not a circle", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const loop = (radius: number, count: number, close = true) =>
        Array.from({ length: count + (close ? 1 : 0) }, (_, at) => {
          const angle = (at / count) * 2 * Math.PI;
          return [200 + Math.cos(angle) * radius, 200 + Math.sin(angle) * radius] as [number, number];
        });
      const kinds: string[] = [];
      for (const [id, pts] of [
        ["small", loop(5, 24)],
        ["few", loop(100, 6)],
        ["open", loop(100, 24).slice(0, 14)],
      ] as const) {
        s.session.events = [];
        s.controller.stroke("t1s1", { id, before: 0, pts: [...pts] });
        kinds.push(...s.session.events.map((event) => event.type));
      }
      return kinds;
    });
    expect(got).toEqual(["drew", "drew", "drew"]);
  });

  test("during a draw question a loop is part of the answer, the strokes wait for Done, and Done sends them once", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.lane = { lane: "waiting" };
      s.session.open = { item: "d1", format: "draw", turn: 1 };
      s.session.settle();
      s.controller.finishDrawing();
      const early = { drawings: [...s.session.drawings], transcript: s.controller.state.transcript.length };
      const around = Array.from({ length: 25 }, (_, at) => {
        const angle = (at / 24) * 2 * Math.PI;
        return [300 + Math.cos(angle) * 120, 300 + Math.sin(angle) * 120] as [number, number];
      });
      s.board.drawn = { x: 180, y: 180, w: 240, h: 240 };
      s.controller.stroke("t1s1", { id: "L1", before: 0, pts: around });
      const during = {
        types: s.session.events.map((event) => event.type),
        drawn: s.controller.state.drawn,
        sent: s.board.inkSubmitted,
      };
      s.controller.finishDrawing();
      return {
        early,
        during,
        drawings: s.session.drawings,
        last: s.controller.state.transcript.at(-1),
        sent: s.board.inkSubmitted,
      };
    });
    expect(got.early).toEqual({ drawings: [], transcript: 0 });
    expect(got.during).toEqual({ types: ["drew"], drawn: true, sent: 0 });
    expect(got.drawings).toEqual([""]);
    expect(got.last).toMatchObject({ who: "person", text: "Drew an answer" });
    expect(got.sent).toBe(1);
  });

  test("nothing is sent when no lesson runs", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ begin: false });
      s.controller.pen(true);
      s.controller.personEdit({ added: ["a"], changed: [], removed: [] });
      s.controller.stroke("t1s1", { id: "L1", before: 0, pts: [[1, 1]] });
      s.controller.finishDrawing();
      return { events: s.session.events, diffs: s.session.diffs };
    });
    expect(got).toEqual({ events: [], diffs: [] });
  });
});
