import { expect, test } from "@playwright/test";
import { deck, loadKit } from "./support/kit";

test.describe("the lesson controller speaks, listens, and paces the engine", () => {
  test.beforeEach(async ({ page }) => {
    await loadKit(page);
  });

  test("voice sends each word reached, the finish sends the last word, and a hush drops the late finish", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "voice", speaker: "system" });
      const speaker = s.speaker;
      if (!speaker) throw new Error("no speaker");
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      const said = [...speaker.said];
      speaker.word(5, 4);
      const word = { event: s.session.events.at(-1), said: s.controller.state.said };
      speaker.finish();
      const done = { event: s.session.events.at(-1), said: s.controller.state.said };
      speaker.finish();
      const twice = s.session.events.length;
      s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "Then a miss" });
      s.session.emit({ type: "hush", turn: 1 });
      const count = s.session.events.length;
      speaker.finish();
      speaker.word(0, 4);
      return { said, word, done, twice, count, after: s.session.events.length, stops: speaker.stops };
    });
    expect(got.said).toEqual(["Copy near the reader"]);
    expect(got.word).toEqual({ event: { type: "pacer_reached", unit: 1, word: 1 }, said: 9 });
    expect(got.done).toEqual({ event: { type: "pacer_reached", unit: 1, word: 4 }, said: 20 });
    expect(got.twice).toBe(2);
    expect(got.after).toBe(got.count);
    expect(got.stops).toBeGreaterThan(0);
  });

  test("in quiet nothing is spoken, and a new unit drops the late callbacks of the one before", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const quiet = window.kit.testkit.scene({ asked: "quiet", speaker: "system" });
      quiet.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Hello there" });
      const silent = { said: quiet.speaker?.said, events: quiet.session.events };
      const s = window.kit.testkit.scene({ asked: "voice", speaker: "system" });
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "One two" });
      const old = s.speaker?.handlers;
      s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "Three four five" });
      old?.word?.(0, 3);
      old?.done();
      const dropped = s.session.events.length;
      s.speaker?.finish();
      return { silent, dropped, last: s.session.events.at(-1) };
    });
    expect(got.silent).toEqual({ said: [], events: [] });
    expect(got.dropped).toBe(0);
    expect(got.last).toEqual({ type: "pacer_reached", unit: 2, word: 3 });
  });

  test("a cut speech sends nothing and drops what comes after it, and a speaker with only done still paces", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "voice", speaker: "tavus" });
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      s.speaker?.cut();
      s.speaker?.finish();
      const cut = s.session.events.length;
      s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "Again please" });
      s.speaker?.finish();
      return { cut, events: s.session.events, said: s.controller.state.said };
    });
    expect(got.cut).toBe(0);
    expect(got.events).toEqual([{ type: "pacer_reached", unit: 2, word: 2 }]);
    expect(got.said).toBe(12);
  });

  test("with a slide pen open the last pacer event is held until the last pen ends or 2000 ms pass", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad, playAdd } = window.kit.testkit;
      const s = scene({ asked: "voice", speaker: "system" });
      const pacers = () => s.session.events.filter((event) => event.type === "pacer_reached");
      const timers = () => s.controller.debugState()["timers"];
      s.stage.holdPlay = true;
      op(s, "m1", playLoad(0));
      await settle();
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      s.speaker?.finish();
      const held = { events: pacers().length, pending: timers() };
      s.clock.advance(1999);
      const early = pacers().length;
      s.clock.advance(1);
      const timed = { events: pacers(), pending: timers() };
      s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "Then a miss" });
      s.speaker?.finish();
      const second = pacers().length;
      s.stage.played();
      await settle();
      const lifted = { events: pacers().slice(-1), pending: timers() };
      s.clock.advance(5000);
      const once = pacers().length;
      op(s, "m2", playAdd(1));
      op(s, "m3", playAdd(2));
      await settle();
      s.session.emit({ type: "narrate", turn: 1, unit: 3, text: "Last one" });
      s.speaker?.finish();
      s.stage.played();
      await settle();
      const twoPens = pacers().length;
      s.stage.played();
      await settle();
      const both = pacers().length;
      op(s, "m4", playAdd(3));
      await settle();
      s.session.emit({ type: "narrate", turn: 1, unit: 4, text: "Dropped" });
      s.speaker?.finish();
      s.session.emit({ type: "hush", turn: 1 });
      s.stage.played();
      await settle();
      s.clock.advance(5000);
      return { held, early, timed, second, lifted, once, twoPens, both, final: pacers().length };
    });
    expect(got.held).toEqual({ events: 0, pending: { pen: 2000 } });
    expect(got.early).toBe(0);
    expect(got.timed).toEqual({ events: [{ type: "pacer_reached", unit: 1, word: 4 }], pending: {} });
    expect(got.second).toBe(1);
    expect(got.lifted).toEqual({ events: [{ type: "pacer_reached", unit: 2, word: 3 }], pending: {} });
    expect(got.once).toBe(2);
    expect(got.twoPens).toBe(2);
    expect(got.both).toBe(3);
    expect(got.final).toBe(3);
  });

  test("choosing quiet silences the speaker, choosing voice does not, and the speed reaches the speaker", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "voice", speaker: "system" });
      const base = s.speaker?.stops ?? 0;
      s.controller.choose("quiet");
      const quiet = { stops: (s.speaker?.stops ?? 0) - base, event: s.session.events.at(-1) };
      s.controller.choose("voice");
      const voice = { stops: (s.speaker?.stops ?? 0) - base, event: s.session.events.at(-1) };
      s.controller.setSpeed(1.4);
      const speed = s.speaker?.speed;
      s.controller.quit();
      return { quiet, voice, speed, reset: s.speaker?.speed };
    });
    expect(got.quiet).toEqual({ stops: 1, event: { type: "set_words", pace: "quiet" } });
    expect(got.voice).toEqual({ stops: 1, event: { type: "set_words", pace: "speech" } });
    expect(got.speed).toBe(1.5);
    expect(got.reset).toBe(1);
  });

  test("the mic button asks the engine, and only the engine turns the mic on and off", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ ears: true });
      const { controller, session } = s;
      const can = controller.state.canListen;
      controller.talk();
      const asked = session.events.slice();
      const before = s.ears?.starts;
      session.emit({ type: "mic", on: true, heard: "" });
      const on = {
        listening: controller.state.listening,
        starts: s.ears?.starts,
        prompt: controller.state.composerPrompt,
      };
      s.ears?.hear("near the", "reader");
      const words = session.events.at(-1);
      session.emit({ type: "mic", on: true, heard: "near the reader" });
      const heard = { heard: controller.state.heard, starts: s.ears?.starts };
      controller.talk();
      const sent = session.events.at(-1);
      session.emit({ type: "mic", on: false, heard: "" });
      return {
        can,
        asked,
        before,
        on,
        words,
        heard,
        sent,
        off: { listening: controller.state.listening, heard: controller.state.heard, stops: s.ears?.stops },
      };
    });
    expect(got.can).toBe(true);
    expect(got.asked).toEqual([{ type: "interrupt" }]);
    expect(got.before).toBe(0);
    expect(got.on).toEqual({ listening: true, starts: 1, prompt: "Listening… or type" });
    expect(got.words).toEqual({ type: "heard", settled: "near the", pending: "reader" });
    expect(got.heard).toEqual({ heard: "near the reader", starts: 1 });
    expect(got.sent).toEqual({ type: "send_heard" });
    expect(got.off).toEqual({ listening: false, heard: "", stops: 1 });
  });

  test("when the mic stops by itself the engine hears it and the mic is not restarted", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ ears: true });
      s.session.emit({ type: "mic", on: true, heard: "" });
      s.ears?.end();
      const first = s.session.events.at(-1);
      s.session.emit({ type: "mic", on: false, heard: "" });
      s.session.events = [];
      s.ears?.end();
      return { first, after: s.session.events, starts: s.ears?.starts };
    });
    expect(got.first).toEqual({ type: "send_heard" });
    expect(got.after).toEqual([]);
    expect(got.starts).toBe(1);
  });

  test("a mic that cannot start, or no ears at all, ends the listening at once, and a Tavus speaker listens by itself", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const refused = window.kit.testkit.scene({ ears: true });
      if (refused.ears) refused.ears.accepts = false;
      refused.session.emit({ type: "mic", on: true, heard: "" });
      const none = window.kit.testkit.scene();
      none.session.emit({ type: "mic", on: true, heard: "" });
      const tavus = window.kit.testkit.scene({ speaker: "tavus" });
      tavus.session.emit({ type: "mic", on: true, heard: "" });
      const listening = { events: tavus.session.events.slice(), on: tavus.controller.state.listening };
      tavus.controller.hear("what is a cache", "");
      tavus.controller.talk();
      return {
        refused: refused.session.events,
        none: none.session.events,
        noneCan: none.controller.state.canListen,
        listening,
        tavus: tavus.session.events,
        tavusCan: tavus.controller.state.canListen,
      };
    });
    expect(got.refused).toEqual([{ type: "send_heard" }]);
    expect(got.none).toEqual([{ type: "send_heard" }]);
    expect(got.noneCan).toBe(false);
    expect(got.listening).toEqual({ events: [], on: true });
    expect(got.tavus).toEqual([
      { type: "heard", settled: "what is a cache", pending: "" },
      { type: "send_heard" },
    ]);
    expect(got.tavusCan).toBe(true);
  });

  test("typing and the cross go to the engine, and a quit stops a running mic and drops late words", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ ears: true });
      s.controller.composing();
      s.controller.dropHeard();
      const typed = s.session.events.slice();
      s.session.emit({ type: "mic", on: true, heard: "" });
      s.controller.quit();
      const stops = s.ears?.stops;
      s.session.events = [];
      s.controller.hear("late", "");
      s.controller.talk();
      return { typed, stops, late: s.session.events, listening: s.controller.state.listening };
    });
    expect(got.typed).toEqual([{ type: "composing" }, { type: "drop_heard" }]);
    expect(got.stops).toBe(1);
    expect(got.late).toEqual([]);
    expect(got.listening).toBe(false);
  });

  test("a new question does not turn the mic on by itself", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "voice", ears: true });
      s.session.lane = { lane: "waiting" };
      s.session.open = { item: "q1", format: "type", turn: 1 };
      s.session.settle();
      return {
        open: s.controller.state.questionOpen,
        starts: s.ears?.starts,
        listening: s.controller.state.listening,
      };
    });
    expect(got).toEqual({ open: true, starts: 0, listening: false });
  });

  test("space talks, but continues a pause or a stop, and plays or pauses when no mic is there", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ ears: true });
      s.session.writing(true);
      s.session.settle();
      const talk = [s.controller.key("talk", false), s.session.events.at(-1)];
      const editing = s.controller.key("talk", true);
      s.session.lane = { lane: "paused" };
      s.session.settle();
      const paused = [s.controller.key("talk", false), s.session.events.at(-1)];
      s.session.lane = { lane: "stopped" };
      s.session.settle();
      const stopped = [s.controller.key("talk", false), s.session.events.at(-1)];
      const continues = s.session.events.filter((event) => event.type === "continue").length;
      const quiet = window.kit.testkit.scene();
      quiet.session.writing(true);
      quiet.session.settle();
      const pause = [quiet.controller.key("talk", false), quiet.session.events.at(-1)];
      return { talk, editing, paused, stopped, continues, pause };
    });
    expect(got.talk).toEqual([true, { type: "interrupt" }]);
    expect(got.editing).toBe(false);
    expect(got.paused).toEqual([true, { type: "continue" }]);
    expect(got.stopped).toEqual([true, { type: "continue" }]);
    expect(got.continues).toBe(2);
    expect(got.pause).toEqual([true, { type: "pause" }]);
  });

  test("a spoken line from the engine goes to the transcript as the person's and clears the held chips", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ ears: true });
      s.session.emit({ type: "show_chip", chip: { chip: "nudge" } });
      s.session.emit({ type: "spoke", text: "near the reader" });
      return { transcript: s.controller.state.transcript, chips: s.controller.state.chips };
    });
    expect(got.transcript).toMatchObject([
      { id: "p1", who: "person", text: "near the reader", via: "voice" },
    ]);
    expect(got.chips).toEqual([]);
  });

  test("a lesson on the real engine is paced word by word by a speaker on the clock", async ({ page }) => {
    const got = await page.evaluate((files) => {
      const { ManualClock } = window.kit.clock;
      const { CallLog, ClockSpeaker, FakeBoard, FakeStage } = window.kit.testkit;
      const clock = new ManualClock();
      const log = new CallLog();
      const speaker = new ClockSpeaker(clock, 80);
      const controller = new window.kit.controller.LessonController({
        clock,
        transport: new window.kit.transport.ReplayTransport({ fixtures: files, clock }),
        board: new FakeBoard(log),
        stage: new FakeStage(log),
        speaker,
        store: window.kit.rules.memoryStore(),
      });
      controller.start({ kind: "lesson", concept: "caching", conceptual: true });
      for (let at = 0; at < 600 && controller.state.lane !== "waiting"; at++) clock.advance(100);
      const first = { caption: controller.state.caption, said: controller.state.said, spoke: speaker.said };
      controller.setSpeed(1.5);
      const events = controller.debugState()["events"];
      controller.quit();
      return { first, events, speed: speaker.speed, left: clock.now() };
    }, deck("caching"));
    expect(got.first.spoke).toEqual(["Guess first: where would you put a cache for a busy read API?"]);
    expect(got.first.said).toBe(got.first.caption?.length);
    expect(got.speed).toBe(1);
    expect(JSON.stringify(got.events)).toContain("pacer_reached");
  });
});
