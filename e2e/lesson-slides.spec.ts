import { expect, test } from "@playwright/test";
import { loadKit } from "./support/kit";

test.describe("the lesson controller plays slides on the stage in order, and keeps the slide the person chose", () => {
  test.beforeEach(async ({ page }) => {
    await loadKit(page);
  });

  test("a play with a load loads the slide, then plays the step, and the board learns the frame", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      return {
        calls: s.stage.calls,
        motions: s.stage.motions,
        frames: s.controller.state.frames,
        active: s.controller.state.activeSlide,
        log: s.log.lines.filter((line) => line.startsWith("board.")),
        reports: s.session.reports.map(([slide]) => slide),
        onCanvas: s.controller.debugState()["onCanvas"],
      };
    });
    expect(got.calls).toEqual(["load 1", "play 0"]);
    expect(got.motions).toEqual([true]);
    expect(got.frames).toEqual([{ id: "t1s1", n: 1, title: "Caching", stopped: false }]);
    expect(got.active).toBe("t1s1");
    expect(got.log).toEqual(["board.placeSlide t1s1 1 Caching"]);
    expect(got.reports).toEqual(["t1s1", "t1s1"]);
    expect(got.onCanvas).toBe("t1s1");
  });

  test("every play carries the speed the menu has at that moment", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      s.controller.setSpeed(1.5);
      op(s, "m2", playAdd(1));
      await settle();
      return s.stage.speeds;
    });
    expect(got).toEqual([1, 1.5]);
  });

  test("a play with an add grows the loaded slide, and an earlier load is not repeated", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playAdd(1));
      op(s, "m3", JSON.stringify({ op: "play", slide: "t1s1", step: 2, new: false, title: "Caching" }));
      await settle();
      return { calls: s.stage.calls, frames: s.controller.state.frames.length };
    });
    expect(got.calls).toEqual(["load 1", "play 0", "add 1", "play 1", "play 2"]);
    expect(got.frames).toBe(1);
  });

  test("reduced motion loads the slide with no motion", async ({ page }) => {
    const motions = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.reduce.on = true;
      op(s, "m1", playLoad(0));
      await settle();
      return s.stage.motions;
    });
    expect(motions).toEqual([false]);
  });

  test("ops run in order even while the load is still opening", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      s.stage.holdLoad = true;
      op(s, "m1", playLoad(0));
      op(s, "m2", playAdd(1));
      await settle();
      const held = [...s.stage.calls];
      s.stage.release();
      await settle();
      return { held, calls: s.stage.calls };
    });
    expect(got.held).toEqual(["load 1"]);
    expect(got.calls).toEqual(["load 1", "play 0", "add 1", "play 1"]);
  });

  test("a slide the person left is kept grown and comes back whole at its last step", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      await settle();
      s.board.following = false;
      s.controller.show("t1s1");
      op(s, "m3", playAdd(1, "t1s2"));
      await settle();
      const first = [...s.stage.calls];
      s.controller.show("t1s2");
      await settle();
      return { first, last: s.stage.calls.slice(-2) };
    });
    expect(got.first).toEqual(["load 1", "play 0", "load 1", "play 0", "load 1", "show 0"]);
    expect(got.last).toEqual(["load 2", "show 1"]);
  });

  test("a new slide shows while following is off", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      s.board.following = false;
      op(s, "m2", playLoad(0, { slide: "t3s1" }));
      await settle();
      return { calls: s.stage.calls, onCanvas: s.controller.debugState()["onCanvas"] };
    });
    expect(got.calls).toEqual(["load 1", "play 0", "load 1", "play 0"]);
    expect(got.onCanvas).toBe("t3s1");
  });

  test("an earlier slide the person picked stays until following comes back", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      await settle();
      s.controller.show("t1s1");
      op(s, "m3", playLoad(0, { slide: "t3s1" }));
      await settle();
      const picked = s.controller.debugState()["onCanvas"];
      s.controller.setFollowing(true);
      await settle();
      return {
        picked,
        after: s.controller.debugState()["onCanvas"],
        following: s.controller.state.following,
      };
    });
    expect(got).toEqual({ picked: "t1s1", after: "t3s1", following: true });
  });

  test("picking the newest slide leaves the next one free", async ({ page }) => {
    const onCanvas = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      await settle();
      s.controller.show("t1s1");
      s.controller.show("t1s2");
      op(s, "m3", playLoad(0, { slide: "t3s1" }));
      await settle();
      return s.controller.debugState()["onCanvas"];
    });
    expect(onCanvas).toBe("t3s1");
  });

  test("a play on an unknown slide is a note and touches nothing", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playAdd } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playAdd(1));
      await settle();
      return { calls: s.stage.calls, notes: s.controller.debugState()["notes"] };
    });
    expect(got.calls).toEqual([]);
    expect(got.notes).toEqual(["play t1s1: the slide was never loaded"]);
  });

  test("a report goes to the engine with the slide that is shown", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      return s.session.reports.map(([slide, json]) => [slide, (JSON.parse(json) as { v: number }).v]);
    });
    expect(got).toEqual([
      ["t1s1", 1],
      ["t1s1", 1],
    ]);
  });

  test("a sentence waits for the pen of its step, and the next one starts when the step is played", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      const held = s.session.events.some((event) => event.type === "pacer_reached");
      s.stage.played();
      await settle();
      return { held, last: s.session.events.at(-1) };
    });
    expect(got.held).toBe(false);
    expect(got.last).toEqual({ type: "pacer_reached", unit: 1, word: 4 });
  });

  test("a pen that never ends holds the next sentence for two seconds at most", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      const pending = s.controller.debugState()["timers"];
      s.clock.advance(2000);
      const last = s.session.events.at(-1);
      s.stage.played();
      await settle();
      return {
        pending,
        last,
        count: s.session.events.filter((event) => event.type === "pacer_reached").length,
      };
    });
    expect(got.pending).toEqual({ pen: 2000 });
    expect(got.last).toEqual({ type: "pacer_reached", unit: 1, word: 4 });
    expect(got.count).toBe(1);
  });

  test("a sentence that names the drawing waits for the drawing to be on the board, even when its picture takes ten seconds", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, FakePictures } = window.kit.testkit;
      const pictures = new FakePictures();
      const s = scene({ asked: "voice", speaker: "system", pictures });
      s.stage.holdPlaced = true;
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      const pacers = () => s.session.events.filter((event) => event.type === "pacer_reached").length;
      const release = () => {
        if (pacers() > 0)
          s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "These are the two strands" });
      };
      const steps: Record<string, number> = {};
      s.clock.advance(10_000);
      release();
      steps["pictureLate"] = pacers();
      pictures.arrive();
      await settle();
      s.clock.advance(5000);
      release();
      steps["drawnNotPlaced"] = pacers();
      s.stage.placed();
      await settle();
      release();
      steps["justPlaced"] = pacers();
      s.clock.advance(2000);
      release();
      steps["afterGrace"] = pacers();
      return {
        steps,
        calls: s.stage.calls,
        order: s.log.lines.filter(
          (line) => line === "stage.placed 0" || line === "speaker.say These are the two strands",
        ),
      };
    });
    expect(got.steps).toEqual({ pictureLate: 0, drawnNotPlaced: 0, justPlaced: 0, afterGrace: 1 });
    expect(got.calls).toEqual(["load 1", "play 0"]);
    expect(got.order).toEqual(["stage.placed 0", "speaker.say These are the two strands"]);
  });

  test("a drawing the board never places holds the next sentence for the picture wait and the board wait, and then notes it", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.holdPlaced = true;
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      const pacers = () => s.session.events.filter((event) => event.type === "pacer_reached").length;
      const pending = s.controller.debugState()["timers"];
      s.clock.advance(19_999);
      const early = pacers();
      s.clock.advance(1);
      return { pending, early, late: pacers(), notes: s.controller.debugState()["notes"] };
    });
    expect(got.pending).toEqual({ pen: 20_000 });
    expect(got.early).toBe(0);
    expect(got.late).toBe(1);
    expect(JSON.stringify(got.notes)).toContain("did not place the drawing in time");
  });

  test("a later turn that loads the slide already on the stage adds only the new part", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      op(s, "m2", playLoad(1, { parts: 2, isNew: false }), 0, 2);
      await settle();
      op(s, "m3", playLoad(2, { parts: 3, isNew: false }), 0, 3);
      await settle();
      return { calls: s.stage.calls, holds: s.stage.befores.length };
    });
    expect(got.calls).toEqual(["load 1", "play 0", "add 1", "play 1", "add 1", "play 2"]);
    expect(got.holds).toBe(1);
  });

  test("a load that is not an extension of what the stage holds reloads the slide", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0, { parts: 2 }));
      await settle();
      op(s, "m2", playLoad(1, { parts: 1, isNew: false }), 0, 2);
      await settle();
      op(
        s,
        "m3",
        JSON.stringify({
          op: "play",
          slide: "t1s1",
          step: 2,
          new: false,
          title: "Caching",
          load: { v: 1, parts: ["part0"], packs: ["anatomy@2"], seed: 8 },
        }),
        0,
        3,
      );
      await settle();
      return s.stage.calls;
    });
    expect(got).toEqual(["load 2", "play 0", "load 1", "play 1", "load 1", "play 2"]);
  });

  test("a hush drops the held sentence", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      s.session.emit({ type: "hush", turn: 1 });
      s.stage.played();
      await settle();
      return s.session.events.some((event) => event.type === "pacer_reached");
    });
    expect(got).toBe(false);
  });

  test("a new slide opens a new pen, and the held sentence waits for that one", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      const pacers = () => s.session.events.filter((event) => event.type === "pacer_reached");
      s.stage.played();
      await settle();
      const first = pacers().length;
      s.stage.played();
      await settle();
      return { first, last: pacers() };
    });
    expect(got.first).toBe(0);
    expect(got.last).toEqual([{ type: "pacer_reached", unit: 1, word: 4 }]);
  });

  test("finishing a mark shows the end of its step and ends its pen", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.holdPlay = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      s.session.emit({ type: "finish_mark", turn: 1, mark: "m1", within_ms: 0 });
      s.stage.played();
      await settle();
      return { calls: s.stage.calls, last: s.session.events.at(-1) };
    });
    expect(got.calls).toEqual(["load 1", "play 0", "show 0"]);
    expect(got.last).toEqual({ type: "pacer_reached", unit: 1, word: 4 });
  });

  test("a mark with a delay waits on a timer that finish_mark and remove_mark stop", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0), 120);
      op(s, "m2", playAdd(1), 300);
      op(s, "m3", playAdd(2), 300);
      await settle();
      const early = [...s.stage.calls];
      const pending = s.controller.debugState()["timers"];
      s.clock.advance(120);
      await settle();
      const drawn = [...s.stage.calls];
      s.session.emit({ type: "finish_mark", turn: 1, mark: "m2", within_ms: 0 });
      s.session.emit({ type: "remove_mark", turn: 1, mark: "m3" });
      const stopped = s.controller.debugState()["timers"];
      s.clock.advance(1000);
      await settle();
      return { early, pending, drawn, stopped, final: s.stage.calls };
    });
    expect(got.early).toEqual([]);
    expect(got.pending).toEqual({ "mark/1/m1": 120, "mark/1/m2": 300, "mark/1/m3": 300 });
    expect(got.drawn).toEqual(["load 1", "play 0"]);
    expect(got.stopped).toEqual({});
    expect(got.final).toEqual(["load 1", "play 0"]);
  });

  test("the before of a slide reaches the stage on a load", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playLoadBefore } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoadBefore(["part0", "more"], "t1s2"));
      await settle();
      return s.stage.befores;
    });
    expect(got).toEqual([[], ["part0", "more"]]);
  });

  test("a reverted turn takes its slide away and shows the last kept one", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.session.drawn = [
        {
          id: "t0s1",
          title: "Earlier",
          slide: { v: 1, parts: ["a", "b"], packs: [], seed: 1 },
        },
      ];
      op(s, "e1", playLoad(1, { parts: 2, slide: "t0s1" }), 0, 0);
      op(s, "m1", playLoad(0));
      await settle();
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Gone soon" });
      s.session.emit({ type: "revert_turn", turn: 1, keep: [] });
      await settle();
      const { state } = s.controller;
      return {
        frames: state.frames.map((frame) => frame.id),
        active: state.activeSlide,
        caption: state.caption,
        tail: s.stage.calls.slice(-2),
        removed: s.log.lines.filter((line) => line.startsWith("board.removeSlides")),
      };
    });
    expect(got.frames).toEqual(["t0s1"]);
    expect(got.active).toBe("t0s1");
    expect(got.caption).toBeNull();
    expect(got.tail).toEqual(["load 2", "show 1"]);
    expect(got.removed).toEqual(["board.removeSlides t1s1"]);
  });

  test("check mode dims every slide but the active one", async ({ page }) => {
    const log = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      await settle();
      s.session.emit({ type: "check_mode", on: true });
      s.session.emit({ type: "mark_stopped", slide: "t1s1" });
      return {
        dim: s.log.lines.filter((line) => line.startsWith("board.dim")),
        frames: s.controller.state.frames.map((frame) => frame.stopped),
      };
    });
    expect(log.dim).toEqual(["board.dim t1s1 on"]);
    expect(log.frames).toEqual([true, false]);
  });

  test("an op that is not a play is a note, and nothing is drawn", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle } = window.kit.testkit;
      const s = scene();
      op(s, "m1", JSON.stringify({ op: "text", slide: "s1", text: "Hi" }));
      await settle();
      return {
        calls: s.stage.calls,
        notes: s.controller.debugState()["notes"],
        frames: s.controller.state.frames,
      };
    });
    expect(got.calls).toEqual([]);
    expect(got.notes).toEqual(["m1: the text op for t1s1 is not drawn"]);
    expect(got.frames).toEqual([]);
  });

  test("a stage that fails is a note, and the pen it held is let go", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      s.stage.failLoad = true;
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      op(s, "m1", playLoad(0));
      await settle();
      s.speaker?.finish();
      return {
        notes: s.controller.debugState()["notes"],
        last: s.session.events.at(-1),
        timers: s.controller.debugState()["timers"],
      };
    });
    expect(got.notes).toEqual(["play t1s1 step 0: the board is gone"]);
    expect(got.last).toEqual({ type: "pacer_reached", unit: 1, word: 4 });
    expect(got.timers).toEqual({});
  });

  test("quit drops what the stage was still doing", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      s.stage.holdLoad = true;
      op(s, "m1", playLoad(0));
      op(s, "m2", playAdd(1));
      await settle();
      s.controller.quit();
      s.stage.release();
      await settle();
      return {
        calls: s.stage.calls,
        reports: s.session.reports.length,
        on: s.controller.debugState()["onCanvas"],
      };
    });
    expect(got).toEqual({ calls: ["load 1"], reports: 0, on: null });
  });

  test("the start carries the stage's webgl answer", async ({ page }) => {
    const got = await page.evaluate(() => {
      const { scene } = window.kit.testkit;
      return [scene({ webgl: false }).session.started?.webgl, scene().session.started?.webgl];
    });
    expect(got).toEqual([false, true]);
  });

  test("two redraws in a row both show the step the slide reached, even while the first is opening", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      await settle();
      s.stage.holdLoad = true;
      s.controller.redraw("t1s1", { ink: [] });
      await Promise.resolve();
      s.controller.redraw("t1s1", { ink: [] });
      s.stage.release();
      await settle();
      s.stage.release();
      await settle();
      return s.stage.calls;
    });
    expect(got).toEqual(["load 1", "play 0", "load 1", "show 0", "load 1", "show 0"]);
  });

  test("a redraw opens the shown slide again with the person's ink and shows the step it was at", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene();
      op(s, "m1", playLoad(0));
      op(s, "m2", playAdd(1));
      await settle();
      s.controller.redraw("t1s1", {
        ink: [
          {
            id: "L2",
            before: 2,
            pts: [
              [1, 1],
              [9, 9],
            ],
          },
        ],
      });
      s.controller.redraw("t9s9", { ink: [] });
      await settle();
      return { calls: s.stage.calls, inks: s.stage.inks };
    });
    expect(got.calls).toEqual(["load 1", "play 0", "add 1", "play 1", "load 2", "show 1"]);
    expect(got.inks).toEqual([[], ["L2"]]);
  });
});
