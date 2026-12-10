import { expect, test } from "@playwright/test";
import { loadKit } from "./support/kit";

test.describe("the lesson camera follows the engine's frames and new slides, and gives the learner a cue when it must not move", () => {
  test.beforeEach(async ({ page }) => {
    await loadKit(page);
  });

  test("a frame in view is ready at once, a frame out of view moves first when following, and cues when free", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "quiet" });
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.session.events = [];
      s.board.moves.length = 0;
      s.session.emit({ type: "frame", turn: 1, unit: 2, slides: ["t1s1"] });
      const inView = { moves: s.board.moves.length, events: [...s.session.events] };
      s.board.area = { x: -5000, y: -5000, w: 1400, h: 900 };
      s.board.following = true;
      s.board.holdRun = true;
      s.session.events = [];
      s.session.emit({ type: "frame", turn: 1, unit: 3, slides: ["t1s1"] });
      await settle();
      const flying = { moves: s.board.moves.length, events: [...s.session.events] };
      s.board.landed();
      await settle();
      const landed = [...s.session.events];
      s.board.following = false;
      s.session.events = [];
      s.session.emit({ type: "frame", turn: 1, unit: 4, slides: ["t1s1"] });
      await settle();
      return {
        inView,
        flying,
        landed,
        free: {
          events: [...s.session.events],
          cue: s.controller.state.cue,
          pill: s.board.cues.at(-1)?.label,
          moves: s.board.moves.length,
        },
      };
    });
    expect(got.inView).toEqual({ moves: 0, events: [{ type: "camera_ready", unit: 2 }] });
    expect(got.flying).toEqual({ moves: 1, events: [] });
    expect(got.landed).toEqual([{ type: "camera_ready", unit: 3 }]);
    expect(got.free).toEqual({
      events: [{ type: "camera_ready", unit: 4 }],
      cue: "slide 1",
      pill: "slide 1",
      moves: 1,
    });
  });

  test("a frame with no placed slide is ready at once", async ({ page }) => {
    const events = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.emit({ type: "frame", turn: 1, unit: 5, slides: ["nothing"] });
      return s.session.events;
    });
    expect(events).toEqual([{ type: "camera_ready", unit: 5 }]);
  });

  test("a held cue keeps the unit back until the learner clicks it, and the click moves there and sends camera ready", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice" });
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.board.following = false;
      s.board.area = { x: -9000, y: -9000, w: 1400, h: 900 };
      s.board.holdRun = true;
      s.session.events = [];
      s.board.moves.length = 0;
      s.session.emit({ type: "frame", turn: 1, unit: 6, slides: ["t1s1"] });
      await settle();
      const waiting = {
        events: [...s.session.events],
        held: s.controller.debugState()["held"],
        cue: s.board.cues.at(-1),
      };
      s.controller.cueClicked();
      await settle();
      const moving = {
        events: [...s.session.events],
        following: s.controller.state.following,
        moves: s.board.moves.length,
        ease: s.board.moves.at(-1)?.ease,
      };
      s.board.landed();
      await settle();
      return {
        waiting,
        moving,
        events: [...s.session.events],
        held: s.controller.debugState()["held"],
        cue: s.controller.state.cue,
      };
    });
    expect(got.waiting.events).toEqual([]);
    expect(got.waiting.held).toBe(true);
    expect(got.waiting.cue).toMatchObject({ label: "slide 1", hold: true });
    expect(got.moving).toEqual({ events: [], following: true, moves: 1, ease: "out" });
    expect(got.events).toEqual([{ type: "camera_ready", unit: 6 }]);
    expect(got.held).toBe(false);
    expect(got.cue).toBeNull();
  });

  test("showing me releases a held cue, so the follow button cannot leave the engine waiting", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "voice" });
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.board.following = false;
      s.board.area = { x: -9000, y: -9000, w: 1400, h: 900 };
      s.session.events = [];
      s.session.emit({ type: "frame", turn: 1, unit: 7, slides: ["t1s1"] });
      await settle();
      const before = [...s.session.events];
      s.controller.showMe();
      await settle();
      return { before, after: [...s.session.events], following: s.controller.state.following };
    });
    expect(got.before).toEqual([]);
    expect(got.after).toEqual([{ type: "camera_ready", unit: 7 }]);
    expect(got.following).toBe(true);
  });

  test("a new slide moves the camera even when the learner is not following, and follows again", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.following = false;
      s.board.area = { x: -5000, y: -5000, w: 1400, h: 900 };
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      return { moves: s.board.moves.length, following: s.controller.state.following };
    });
    expect(got).toEqual({ moves: 1, following: true });
  });

  test("a new slide takes the learner back from an earlier slide they picked", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      s.board.areas.set("t1s2", { x: window.kit.slots.SLOT_W, y: 0, w: 1280, h: 720 });
      s.board.areas.set("t3s1", { x: 3040, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      await settle();
      s.controller.show("t1s1");
      await settle();
      const picked = s.controller.debugState()["onCanvas"];
      s.board.area = { x: 0, y: 0, w: 1400, h: 900 };
      op(s, "m3", playLoad(0, { slide: "t3s1" }));
      await settle();
      return {
        picked,
        after: s.controller.debugState()["onCanvas"],
        following: s.controller.state.following,
      };
    });
    expect(got).toEqual({ picked: "t1s1", after: "t3s1", following: true });
  });

  test("the camera effect shows a cue for a slide out of view and clears it when the slide is in view", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.board.following = false;
      s.board.area = { x: -5000, y: -5000, w: 1400, h: 900 };
      s.session.emit({ type: "camera", turn: 1, slide: "t1s1" });
      const shown = { cue: s.controller.state.cue, moves: s.board.moves.length };
      s.board.area = { x: 0, y: 0, w: 1400, h: 900 };
      s.session.emit({ type: "camera", turn: 1, slide: "t1s1" });
      return {
        shown,
        cleared: s.controller.state.cue,
        last: s.board.cues.at(-1),
        unhandled: s.controller.debugState()["unhandled"],
      };
    });
    expect(got.shown.cue).toBe("slide 1");
    expect(got.cleared).toBeNull();
    expect(got.last).toBeNull();
    expect(got.unhandled).toEqual({});
  });

  test("a small drift keeps following, and a drift past the core's thresholds drops it", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const seen = (pan: number, ratio: number) => {
        s.controller.setFollowing(true);
        s.controller.personMoved(pan, ratio);
        return s.controller.state.following;
      };
      s.controller.setFollowing(false);
      s.controller.personMoved(0, 1);
      return {
        small: seen(10, 1.02),
        far: seen(30, 1),
        zoomIn: seen(0, 1.08),
        zoomOut: seen(0, 0.9),
        edge: seen(24, 1.04),
      };
    });
    expect(got).toEqual({ small: true, far: false, zoomIn: false, zoomOut: false, edge: true });
  });

  test("a refit moves the camera to the active slide while following, and does nothing when free", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.board.area = { x: 200, y: 300, w: 700, h: 400 };
      s.board.moves.length = 0;
      s.controller.refit();
      await settle();
      const following = s.board.moves.map((move) => move.ease);
      s.controller.setFollowing(false);
      s.board.moves.length = 0;
      s.controller.refit();
      await settle();
      return { following, free: s.board.moves.length };
    });
    expect(got).toEqual({ following: ["out"], free: 0 });
  });

  test("a flight that lands after the lesson was quit sends nothing", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      s.board.area = { x: -5000, y: -5000, w: 1400, h: 900 };
      s.board.holdRun = true;
      s.session.events = [];
      s.session.emit({ type: "frame", turn: 1, unit: 8, slides: ["t1s1"] });
      s.controller.quit();
      s.controller.start({ kind: "lesson", concept: "caching", conceptual: true });
      s.session.events = [];
      s.board.landed();
      await settle();
      return s.session.events;
    });
    expect(got).toEqual([]);
  });

  test("with reduced motion the camera fades instead of travelling", async ({ page }) => {
    const path = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.reduce.on = true;
      s.board.area = { x: -5000, y: -5000, w: 1400, h: 900 };
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      await settle();
      return s.board.moves.at(-1)?.path;
    });
    expect(path).toBe("fade");
  });

  test("picking a slide glides the camera to it", async ({ page }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene();
      s.board.areas.set("t1s1", { x: 0, y: 0, w: 1280, h: 720 });
      s.board.areas.set("t1s2", { x: window.kit.slots.SLOT_W, y: 0, w: 1280, h: 720 });
      op(s, "m1", playLoad(0));
      op(s, "m2", playLoad(0, { slide: "t1s2" }));
      await settle();
      s.board.moves.length = 0;
      s.board.area = { x: 1500, y: 0, w: 1400, h: 900 };
      s.controller.show("t1s1");
      await settle();
      return s.board.moves.map((move) => move.target.x === 0 && move.target.w === 1280);
    });
    expect(got).toEqual([true]);
  });
});
