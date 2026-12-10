import { expect, test } from "@playwright/test";
import { deck, loadKit } from "./support/kit";

test.describe("the lesson controller turns engine effects into UI state and UI actions into events", () => {
  test.beforeEach(async ({ page }) => {
    await loadKit(page);
  });

  test("a lesson starts following, sends the speed and then the camera gate, and opens with the stage's webgl", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ begin: false });
      s.controller.start({ kind: "lesson", concept: "caching", conceptual: true });
      return {
        following: s.board.following,
        uiFollowing: s.controller.state.following,
        running: s.controller.running,
        lane: s.controller.state.lane,
        step: s.controller.state.step,
        events: s.session.events.map((event) => event.type),
        log: s.log.lines,
        started: s.session.started,
      };
    });
    expect(got.following).toBe(true);
    expect(got.uiFollowing).toBe(true);
    expect(got.running).toBe(true);
    expect(got.lane).toBe("ready");
    expect(got.step).toBe("teach");
    expect(got.events).toEqual(["speed", "camera_gate"]);
    expect(got.log).toEqual(["session.start", "session.send speed", "session.send camera_gate"]);
    expect(got.started).toMatchObject({ kind: "lesson", concept: "caching", pace: "speech", webgl: true });
  });

  test("narrate shows the caption, and the ended unit moves to the transcript", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "quiet" });
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "A cache keeps a copy." });
      const first = {
        caption: s.controller.state.caption,
        shown: s.controller.state.captionShown,
        visible: s.controller.state.visibleTranscript.map((line) => line.text),
      };
      s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "Reads get fast." });
      const second = s.controller.state.visibleTranscript.map((line) => line.text);
      s.session.emit({ type: "transcript", turn: 1, said: ["A cache keeps a copy.", "Reads"], cut: true });
      const { transcript } = s.controller.state;
      return { first, second, transcript, events: s.session.events };
    });
    expect(got.first).toEqual({ caption: "A cache keeps a copy.", shown: true, visible: [] });
    expect(got.second).toEqual(["A cache keeps a copy."]);
    expect(got.transcript.map((line) => line.text)).toEqual(["A cache keeps a copy.", "Reads"]);
    expect(got.transcript.at(-1)?.cut).toBe(true);
    expect(got.transcript[0]?.cut).toBeUndefined();
    expect(got.events).toEqual([]);
  });

  test("in voice with no speaker each unit is paced at once, and the caption hides when captions are off", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "voice" });
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Copy near the reader" });
      const shownOn = s.controller.state.captionShown;
      s.controller.setCaptions(false);
      return {
        events: s.session.events,
        shownOn,
        shownOff: s.controller.state.captionShown,
        stored: s.store.getItem("lessonCaptionsOff"),
      };
    });
    expect(got.events).toEqual([{ type: "pacer_reached", unit: 1, word: 4 }]);
    expect(got.shownOn).toBe(true);
    expect(got.shownOff).toBe(false);
    expect(got.stored).toBe("1");
  });

  test("chips, xp and timers map to their UI", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const { controller } = s;
      s.session.emit({ type: "show_chip", chip: { chip: "nudge" } });
      s.session.emit({ type: "award_xp", amount: 2, reason: "attempt" });
      const shown = controller.state.chips.map((chip) => chip.text);
      const notice = controller.state.notice;
      const first = controller.state.chips[0];
      const xp = controller.state.xp;
      s.clock.advance(window.kit.controller.CHIP_FADE_MS);
      const faded = controller.state.chips.map((chip) => chip.text);
      s.session.emit({ type: "start_timer", timer: "silence", after_ms: 25000 });
      s.session.emit({ type: "stop_timer", timer: "pace" });
      const armed = controller.debugState()["timers"];
      s.session.emit({ type: "show_chip", chip: { chip: "quiet_because", why: "muted" } });
      const quiet = controller.state.chips.length;
      if (first) controller.tap(first);
      return {
        shown,
        notice,
        first,
        xp,
        faded,
        armed,
        quiet,
        events: s.session.events,
        chips: controller.state.chips,
      };
    });
    expect(got.xp).toBe(2);
    expect(got.shown).toEqual(["Want a hint?", "+2 XP"]);
    expect(got.notice).toEqual({
      text: "Want a hint?",
      button: "Hint",
      action: { type: "chip", chip: got.first },
      disabled: false,
    });
    expect(got.faded).toEqual(["Want a hint?"]);
    expect(got.armed).toEqual({});
    expect(got.quiet).toBe(1);
    expect(got.events).toEqual([{ type: "hint" }]);
    expect(got.chips).toEqual([]);
  });

  test("a chip with the same text replaces the old one, and a new xp chip replaces the old xp chip and fades later", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const { controller } = s;
      s.session.emit({ type: "show_chip", chip: { chip: "nudge" } });
      s.session.emit({ type: "show_chip", chip: { chip: "nudge" } });
      s.session.emit({ type: "award_xp", amount: 1, reason: "attempt" });
      s.clock.advance(1000);
      s.session.emit({ type: "award_xp", amount: 2, reason: "attempt" });
      const both = controller.state.chips.map((chip) => chip.text);
      const pending = controller.debugState()["timers"];
      s.clock.advance(2500);
      const afterFirstFade = controller.state.chips.map((chip) => chip.text);
      s.clock.advance(500);
      return { both, pending, afterFirstFade, last: controller.state.chips.map((chip) => chip.text) };
    });
    expect(got.both).toEqual(["Want a hint?", "+2 XP"]);
    expect(Object.keys(got.pending as object)).toHaveLength(2);
    expect(got.afterFirstFade).toEqual(["Want a hint?", "+2 XP"]);
    expect(got.last).toEqual(["Want a hint?"]);
  });

  test("after the low mark the help is off and nothing is sent", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const { controller } = s;
      s.session.emit({ type: "show_chip", chip: { chip: "nudge" } });
      const before = controller.state.notice?.disabled;
      s.session.low = { answered: false, wrapped: false, early: false };
      s.session.settle();
      const { low } = controller.state;
      const after = controller.state.notice?.disabled;
      const chip = controller.state.chips[0];
      if (chip) controller.tap(chip);
      const { CONTROL_NAMES, isHelp } = window.kit.rules;
      const help = CONTROL_NAMES.filter(isHelp);
      for (const name of help) controller.run(name);
      const quiet = { events: s.session.events.length, chips: controller.state.chips.length };
      controller.run("pause");
      return { before, low, after, help, quiet, events: s.session.events };
    });
    expect(got.before).toBe(false);
    expect(got.low).toBe(true);
    expect(got.after).toBe(true);
    expect(got.help).toEqual(["simpler", "deeper", "repeat", "stuck", "hint", "answer", "example"]);
    expect(got.quiet).toEqual({ events: 0, chips: 1 });
    expect(got.events).toEqual([{ type: "pause" }]);
  });

  test("every control name sends its event", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      for (const name of window.kit.rules.CONTROL_NAMES) s.controller.run(name);
      s.controller.lane("stop");
      s.controller.lane("undo_turn");
      s.controller.lane("retry");
      s.controller.lane("continue");
      return s.session.events.map((event) => event.type);
    });
    expect(got).toEqual([
      "skip",
      "know_this",
      "simpler",
      "deeper",
      "repeat",
      "stuck",
      "pause",
      "resume",
      "end",
      "hint",
      "show_answer",
      "no_idea",
      "example_first",
      "stop",
      "undo_nomi_turn",
      "retry",
      "continue",
    ]);
  });

  test("escape stops only while Nomi works", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.writing(true);
      s.session.settle();
      const working = s.controller.state.working;
      const stopped = s.controller.key("escape", false);
      const last = s.session.events.at(-1);
      s.session.lane = { lane: "waiting" };
      s.session.settle();
      return {
        working,
        stopped,
        last,
        idle: s.controller.state.working,
        ignored: s.controller.key("escape", false),
        eventsAfter: s.session.events.length,
      };
    });
    expect(got).toEqual({
      working: true,
      stopped: true,
      last: { type: "stop" },
      idle: false,
      ignored: false,
      eventsAfter: 1,
    });
  });

  test("only a live lane reads as playing", async ({ page }) => {
    const got = await page.evaluate(() => {
      const { lanePlaying } = window.kit.rules;
      return {
        live: (["ready", "thinking", "writing", "waiting", "checking"] as const).map(lanePlaying),
        held: (["off", "paused", "stopped", "failed_model", "failed_offline", "failed_limit"] as const).map(
          lanePlaying,
        ),
      };
    });
    expect(got.live.every(Boolean)).toBe(true);
    expect(got.held.some(Boolean)).toBe(false);
  });

  test("the play key sends pause to a live lesson and continue to a held one, and not while typing", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const out: unknown[] = [s.controller.state.playing, s.controller.key("playPause", false)];
      out.push(s.session.events.at(-1));
      for (const held of ["paused", "stopped"]) {
        s.session.lane = { lane: held };
        s.session.settle();
        out.push(s.controller.state.playing);
        s.session.events = [];
        out.push(s.controller.key("playPause", false), s.session.events);
      }
      s.session.lane = { lane: "writing" };
      s.session.settle();
      out.push(s.controller.state.playing, s.controller.key("playPause", true));
      return out;
    });
    expect(got).toEqual([
      true,
      true,
      { type: "pause" },
      false,
      true,
      [{ type: "continue" }],
      false,
      true,
      [{ type: "continue" }],
      true,
      false,
    ]);
  });

  test("every typed line goes to the engine as said, and an empty line goes nowhere", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const prompt = s.controller.state.composerPrompt;
      s.controller.submit("  simpler ");
      s.controller.submit("   ");
      s.controller.submit("It expires the entry");
      s.controller.answer("A");
      return {
        prompt,
        events: s.session.events,
        people: s.controller.state.transcript
          .filter((line) => line.who === "person")
          .map((line) => line.text),
      };
    });
    expect(got.prompt).toBe("Answer, or ask anything");
    expect(got.events).toEqual([
      { type: "says", text: "simpler" },
      { type: "says", text: "It expires the entry" },
      { type: "submit", answer: "A", grade: null },
    ]);
    expect(got.people).toEqual(["simpler", "It expires the entry", "A"]);
  });

  test("the words choice is stored and the next lesson starts with it", async ({ page }) => {
    const got = await page.evaluate(() => {
      const first = window.kit.testkit.scene();
      const was = first.controller.state.words;
      first.controller.choose("quiet");
      const sent = first.session.events.at(-1);
      first.controller.choose("quiet");
      const count = first.session.events.length;
      const again = window.kit.testkit.scene({ store: first.store });
      return {
        was,
        sent,
        count,
        stored: first.store.getItem("lessonWords.shared"),
        next: again.controller.state.words,
        pace: again.session.started?.pace,
      };
    });
    expect(got).toEqual({
      was: "voice",
      sent: { type: "set_words", pace: "quiet" },
      count: 1,
      stored: "quiet",
      next: "quiet",
      pace: "quiet",
    });
  });

  test("the notice shows a one-line failure first, then a chip, then the quiet reason", async ({ page }) => {
    const got = await page.evaluate(() => {
      const { notice, chipItem, stepOf } = window.kit.rules;
      const nudge = chipItem(1, { type: "engine", chip: { chip: "nudge" } });
      const xp = chipItem(2, { type: "xp", amount: 5 });
      return {
        failed: notice("failed_model", [nudge], "in_call", false),
        offline: notice("failed_offline", [], null, false),
        paused: notice("paused", [], null, false),
        stopped: notice("stopped", [], null, false),
        chip: notice("writing", [nudge, xp], "in_call", false)?.text,
        quiet: notice("waiting", [], "public_route", false),
        none: notice("writing", [], null, false),
        learn: stepOf("try_first"),
        setup: stepOf("setup"),
        warmup: stepOf("warmup"),
      };
    });
    expect(got.failed).toEqual({
      text: "Nomi could not answer.",
      button: "Try again",
      action: { type: "lane", lane: "retry" },
      disabled: false,
    });
    expect(got.offline).toEqual({
      text: "Offline. Your board still works.",
      button: null,
      action: null,
      disabled: false,
    });
    expect(got.paused).toEqual({
      text: "Paused.",
      button: "Continue",
      action: { type: "lane", lane: "continue" },
      disabled: false,
    });
    expect(got.stopped?.text).toBe("Nomi stopped.");
    expect(got.chip).toBe("Want a hint?");
    expect(got.quiet).toEqual({
      text: "Quiet: sound moved to the speakers.",
      button: "Speak",
      action: { type: "speak" },
      disabled: false,
    });
    expect(got.none).toBeNull();
    expect([got.learn, got.setup, got.warmup]).toEqual(["learn", null, "warmup"]);
  });

  test("every chip has its text, button and action", async ({ page }) => {
    const got = await page.evaluate(() => {
      const { chipItem } = window.kit.rules;
      const all = [
        { chip: "nudge" },
        { chip: "pick_up_at", frame: 3 },
        { chip: "still_there" },
        { chip: "predict" },
        { chip: "one_minute_left" },
        { chip: "next_stage" },
        { chip: "time_up" },
        { chip: "retry_from_here", slide: null },
        { chip: "offline" },
        { chip: "limit" },
        { chip: "moved_to_new_slide" },
        { chip: "fix_dropped" },
        { chip: "preview_ready" },
        { chip: "quiet_because", why: "in_call" },
        { chip: "voice_offer" },
        { chip: "check_this_step" },
      ] as const;
      return all.map((chip, at) => {
        const item = chipItem(at, { type: "engine", chip });
        return [item.text, item.button, item.action, item.fades, item.showsAsNotice, item.help];
      });
    });
    const send = (type: string) => ({ type: "send", event: { type } });
    expect(got).toEqual([
      ["Want a hint?", "Hint", send("hint"), false, true, true],
      ["Pick up at slide 3", "Continue", send("continue"), false, true, false],
      ["Still there?", "Continue", send("resume"), false, true, false],
      ["Make a guess", null, null, false, true, false],
      ["One minute left", null, null, false, true, false],
      ["Next stage", "Next", send("next"), false, true, false],
      ["Time is up", "Next", send("next"), false, true, false],
      ["Nomi stopped here.", "Try again", send("retry"), false, true, false],
      ["Offline. Your board still works.", null, null, false, true, false],
      ["You used today's lessons.", null, null, false, true, false],
      ["Moved to a new slide", null, null, false, true, false],
      ["The slide is gone, so Nomi dropped the fix", null, null, false, true, false],
      ["Preview ready", "Accept", send("accept_preview"), false, true, false],
      ["Quiet: you seem to be in a call.", null, null, false, true, false],
      ["Headphones on. Listen?", "Listen", { type: "voice" }, false, true, false],
      ["Check this step", null, null, false, true, false],
    ]);
  });

  test("the outcome sums the lesson's xp, carries skipped and ended, and is sent once", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({
        plan: { goal: { id: "g1", title: "Pass the systems interview" }, mode: "interactive" },
        sessionId: "learn-1",
      });
      const { controller } = s;
      const goal = controller.state.goalTitle;
      s.session.emit({ type: "skipped", stages: ["prime", "try_first", "learn_first"] });
      const steps = controller.state.skippedSteps;
      s.session.emit({ type: "award_xp", amount: 10, reason: "attempt" });
      s.session.emit({ type: "award_xp", amount: 5, reason: "attempt" });
      s.session.emit({
        type: "ended",
        how: "wrap",
        needs_more_time: [{ concept: "ttl", minutes: 10 }],
        skip_next: ["aside"],
      });
      s.session.emit({ type: "ended", how: "wrap", needs_more_time: [], skip_next: [] });
      return {
        goal,
        steps,
        ended: s.ended,
        endedHow: controller.state.endedHow,
        live: controller.live,
        id: s.session.started?.session_id,
      };
    });
    expect(got.goal).toBe("Pass the systems interview");
    expect(got.id).toBe("learn-1");
    expect(got.steps).toEqual(["prime", "learn"]);
    expect(got.ended).toEqual([
      {
        how: "wrap",
        needsMoreTime: [{ concept: "ttl", minutes: 10 }],
        skipNext: ["aside"],
        skipped: ["prime", "try_first", "learn_first"],
        xp: 15,
      },
    ]);
    expect(got.endedHow).toBe("wrap");
    expect(got.live).toBe(false);
  });

  test("a pause inside a run keeps the run, so the real end still reports it", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.emit({ type: "ended", how: "paused", needs_more_time: [], skip_next: [] });
      const before = { outcomes: s.ended.length, live: s.controller.live, how: s.controller.state.endedHow };
      s.session.emit({ type: "ended", how: "wrap", needs_more_time: [], skip_next: [] });
      return { before, after: s.ended.map((outcome) => outcome.how) };
    });
    expect(got.before).toEqual({ outcomes: 0, live: true, how: null });
    expect(got.after).toEqual(["wrap"]);
  });

  test("a second start on a live lesson keeps it, and a lesson that ended is not live so start opens a new one", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const again = () => s.controller.start({ kind: "lesson", concept: "caching", conceptual: true });
      const refused = again();
      const opened = s.log.count("session.start");
      s.session.emit({ type: "ended", how: "wrap", needs_more_time: [], skip_next: [] });
      const liveAfterEnd = s.controller.live;
      const second = again();
      return {
        refused,
        opened,
        liveAfterEnd,
        second,
        live: s.controller.live,
        lane: s.controller.state.lane,
        disposed: s.session.disposed,
        endedHow: s.controller.state.endedHow,
      };
    });
    expect(got).toEqual({
      refused: false,
      opened: 0,
      liveAfterEnd: false,
      second: true,
      live: true,
      lane: "ready",
      disposed: 1,
      endedHow: null,
    });
  });

  test("the limit notice offers upgrade and the button calls the host", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.lane = { lane: "failed", why: "limit" };
      s.session.settle();
      const { notice } = s.controller.state;
      if (notice?.action) s.controller.act(notice.action);
      return { notice, upgrades: s.upgrades.count, events: s.session.events };
    });
    expect(got.notice).toEqual({
      text: "You used today's lessons.",
      button: "Upgrade",
      action: { type: "upgrade" },
      disabled: false,
    });
    expect(got.upgrades).toBe(1);
    expect(got.events).toEqual([]);
  });

  test("the failed lanes map by their reason", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      return ["offline", "limit", "model_error", "anything"].map((why) => {
        s.session.lane = { lane: "failed", why };
        s.session.settle();
        return s.controller.state.lane;
      });
    });
    expect(got).toEqual(["failed_offline", "failed_limit", "failed_model", "failed_model"]);
  });

  test("a speed snaps to the core's list, goes to the engine, and is stored", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.controller.setSpeed(1.4);
      return {
        speed: s.controller.state.speed,
        events: s.session.events,
        stored: s.store.getItem("lessonSpeed"),
      };
    });
    expect(got.speed).toBe(1.5);
    expect(got.events).toEqual([{ type: "speed", speed: 1.5 }]);
    expect(got.stored).toBe("1.5");
  });

  test("an open question shows its options only while waiting, and a draw question takes done after a drawing", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      const { controller } = s;
      s.session.lane = { lane: "waiting" };
      s.session.open = { item: "q1", format: "choice", turn: 1, options: ["a", "b"] };
      s.session.settle();
      const choice = { open: controller.state.questionOpen, options: controller.state.options };
      s.session.lane = { lane: "writing" };
      s.session.settle();
      const writing = controller.state.options;
      s.session.lane = { lane: "waiting" };
      s.session.open = { item: "d1", format: "draw", turn: 1 };
      s.session.settle();
      const before = { draw: controller.state.drawQuestion, drawn: controller.state.drawn };
      s.board.drawn = { x: 10, y: 20, w: 100, h: 50 };
      s.session.settle();
      const after = controller.state.drawn;
      s.session.open = null;
      s.session.settle();
      return {
        choice,
        writing,
        before,
        after,
        closed: controller.state.questionOpen,
        none: controller.state.drawQuestion,
      };
    });
    expect(got.choice).toEqual({ open: true, options: ["a", "b"] });
    expect(got.writing).toEqual([]);
    expect(got.before).toEqual({ draw: true, drawn: false });
    expect(got.after).toBe(true);
    expect(got.closed).toBe(false);
    expect(got.none).toBe(false);
  });

  test("a frame is answered at once with camera ready so the engine does not wait", async ({ page }) => {
    const events = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.emit({ type: "frame", turn: 1, unit: 2, slides: ["s1"] });
      return s.session.events;
    });
    expect(events).toEqual([{ type: "camera_ready", unit: 2 }]);
  });

  test("check mode dims the other slides, undo goes to the board, a stopped slide is marked, and the rest are counted", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.emit({ type: "check_mode", on: true });
      s.session.emit({ type: "undo_person" });
      s.session.emit({ type: "mark_stopped", slide: "s1" });
      s.session.emit({ type: "emit_attempt", attempt: {} });
      for (const type of ["request", "save_version", "log_hint", "streak_day", "observe", "save_resume"]) {
        s.session.emit({ type });
      }
      s.session.emit({ type: "apply", turn: 1 });
      s.session.emit({ type: "apply", turn: 2 });
      return { log: s.log.lines, debug: s.controller.debugState(), events: s.session.events };
    });
    expect(got.log).toContain("board.dim  on");
    expect(got.log).toContain("board.undoPerson");
    expect(got.debug["attempts"]).toBe(1);
    expect(got.debug["unhandled"]).toEqual({});
    expect(got.events).toEqual([]);
  });

  test("offline and online go to the engine, and online removes the offline chip", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.controller.network(false);
      s.session.emit({ type: "show_chip", chip: { chip: "offline" } });
      s.session.emit({ type: "show_chip", chip: { chip: "nudge" } });
      s.controller.network(true);
      return { events: s.session.events, chips: s.controller.state.chips.map((chip) => chip.text) };
    });
    expect(got.events).toEqual([{ type: "offline" }, { type: "online" }]);
    expect(got.chips).toEqual(["Want a hint?"]);
  });

  test("subscribers hear a change once per call, not for a snapshot that did not change, and not after unsubscribe", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      let heard = 0;
      const off = s.controller.subscribe(() => heard++);
      s.session.settle();
      const quiet = heard;
      s.controller.submit("hello");
      const typed = heard;
      s.board.following = false;
      s.session.settle();
      const dropped = { heard, following: s.controller.state.following };
      s.controller.showMe();
      const followed = { heard, following: s.controller.state.following };
      off();
      s.controller.submit("again");
      return { quiet, typed, dropped, followed, final: heard };
    });
    expect(got.quiet).toBe(0);
    expect(got.typed).toBe(1);
    expect(got.dropped).toEqual({ heard: 2, following: false });
    expect(got.followed).toEqual({ heard: 3, following: true });
    expect(got.final).toBe(3);
  });

  test("quit disposes the session, stops the timers, resets the state, and drops late effects", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene({ asked: "quiet" });
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "Hi there" });
      s.session.emit({ type: "award_xp", amount: 3, reason: "attempt" });
      s.controller.quit();
      s.session.emit({ type: "narrate", turn: 1, unit: 2, text: "Late" });
      const { state } = s.controller;
      return {
        running: state.running,
        lane: state.lane,
        caption: state.caption,
        xp: state.xp,
        chips: state.chips,
        timers: s.controller.debugState()["timers"],
        disposed: s.session.disposed,
        key: s.controller.key("escape", false),
        words: state.words,
      };
    });
    expect(got).toEqual({
      running: false,
      lane: "off",
      caption: null,
      xp: 0,
      chips: [],
      timers: {},
      disposed: 1,
      key: false,
      words: "quiet",
    });
  });

  test("words count and split like the engine: by Unicode white space, in UTF-16 offsets", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const { words, wordIndex, offset } = window.kit.text;
      const text = "Copy  near\tthe\nreader";
      return {
        words: words(text),
        empty: words("   "),
        nbsp: words("a b c"),
        bom: words("a﻿b"),
        index: [0, 4, 5, 6, 12, 99, -3].map((at) => wordIndex(text, at)),
        offsets: [0, 1, 2, 3, 4, 5].map((word) => offset(text, word)),
        wide: { words: words("café ☕ naïve 日本語 😀"), at: offset("日本語 😀 x", 2) },
      };
    });
    expect(got.words).toBe(4);
    expect(got.empty).toBe(0);
    expect(got.nbsp).toBe(3);
    expect(got.bom).toBe(1);
    expect(got.index).toEqual([0, 1, 1, 1, 3, 4, 0]);
    expect(got.offsets).toEqual([0, 6, 11, 15, 21, 21]);
    expect(got.wide).toEqual({ words: 5, at: 7 });
  });

  test("timers fire in order and only when due, a restart replaces, and pending counts down", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const clock = new window.kit.clock.ManualClock();
      const timers = new window.kit.timers.LessonTimers(clock);
      const fired: string[] = [];
      timers.start("a", 100, () => fired.push("a"));
      timers.start("b", 300, () => fired.push("b"));
      timers.start("c", 300, () => fired.push("c"));
      timers.start("mark/1/x", 300, () => fired.push("x"));
      clock.advance(150);
      const first = { fired: [...fired], pending: timers.pending };
      timers.start("c", 300, () => fired.push("c2"));
      timers.stopWhere((key) => key.startsWith("mark/"));
      timers.stop("b");
      clock.advance(1000);
      timers.start("d", 10, () => fired.push("d"));
      timers.stopAll();
      clock.advance(1000);
      return { first, fired, left: timers.pending };
    });
    expect(got.first).toEqual({ fired: ["a"], pending: { b: 150, c: 150, "mark/1/x": 150 } });
    expect(got.fired).toEqual(["a", "c2"]);
    expect(got.left).toEqual({});
  });

  test("the manual clock advances to a time, runs what is due in order, and leaves the rest", async ({
    page,
  }) => {
    const got = await page.evaluate(() => {
      const clock = new window.kit.clock.ManualClock();
      const ran: string[] = [];
      clock.after(5, () => {
        ran.push("a");
        clock.after(2, () => ran.push("c"));
      });
      clock.after(8, () => ran.push("b"));
      clock.advance(6);
      const mid = { ran: [...ran], now: clock.now() };
      clock.advance(2);
      return { mid, ran, now: clock.now() };
    });
    expect(got.mid).toEqual({ ran: ["a"], now: 6 });
    expect(got.ran).toEqual(["a", "c", "b"]);
    expect(got.now).toBe(8);
  });

  test("a lesson on the real engine and a replayed model reaches its first question, takes an answer, and goes on, with no stall", async ({
    page,
  }) => {
    const got = await page.evaluate((files) => {
      const { ManualClock } = window.kit.clock;
      const { CallLog, FakeBoard, FakeStage } = window.kit.testkit;
      const clock = new ManualClock();
      const log = new CallLog();
      const controller = new window.kit.controller.LessonController({
        clock,
        transport: new window.kit.transport.ReplayTransport({ fixtures: files, clock }),
        board: new FakeBoard(log),
        stage: new FakeStage(log),
        store: window.kit.rules.memoryStore(),
      });
      const lanes: string[] = [];
      const until = (done: () => boolean) => {
        for (let at = 0; at < 600 && !done(); at++) {
          clock.advance(100);
          if (lanes.at(-1) !== controller.state.lane) lanes.push(controller.state.lane);
        }
      };
      controller.start({ kind: "lesson", concept: "caching", conceptual: true });
      until(() => controller.state.lane === "waiting");
      const first = {
        caption: controller.state.caption,
        lines: controller.state.transcript.map((line) => line.text),
        open: controller.state.questionOpen,
        stage: controller.state.stage,
        lanes: [...lanes],
      };
      controller.answer("Next to the reader");
      const asked = controller.state.transcript.length;
      until(() => controller.state.lane === "waiting" && controller.state.transcript.length > asked + 1);
      const second = {
        lines: controller.state.transcript.map((line) => `${line.who}: ${line.text}`),
        stage: controller.state.stage,
        xp: controller.state.xp,
        lanes: [...lanes],
      };
      const unhandled = controller.debugState()["unhandled"];
      controller.quit();
      return { first, second, unhandled };
    }, deck("caching"));
    expect(got.first).toEqual({
      caption: "Guess first: where would you put a cache for a busy read API?",
      lines: [],
      open: true,
      stage: "prime",
      lanes: ["thinking", "waiting"],
    });
    expect(got.second.lines).toEqual([
      "person: Next to the reader",
      "nomi: Guess first: where would you put a cache for a busy read API?",
      "nomi: Good. That is right.",
      "nomi: And what could go wrong when the data changes?",
    ]);
    expect(got.second.lanes).toEqual(["thinking", "waiting", "checking", "writing", "thinking", "waiting"]);
    expect(got.second.xp).toBe(5);
    expect(got.unhandled).toEqual({});
  });
  test("each chat line says how the person said it, the slide and the time, and tags Nomi's question and hint", async ({
    page,
  }) => {
    const got = await page.evaluate(async () => {
      const { scene, op, settle, playLoad } = window.kit.testkit;
      const s = scene({ asked: "quiet" });
      s.session.emit({ type: "narrate", turn: 1, unit: 1, text: "A cache keeps a copy." });
      op(s, "m1", playLoad(0));
      await settle();
      s.clock.advance(1000);
      s.session.open = { item: "q1", format: "open", turn: 1 };
      s.session.emit({
        type: "transcript",
        turn: 1,
        said: ["A cache keeps a copy.", "Why is it fast?"],
        cut: false,
      });
      s.clock.advance(1000);
      s.controller.submit("it is close by");
      s.session.emit({ type: "spoke", text: "close to the CPU" });
      s.controller.answer("Closer");
      s.controller.run("hint");
      s.session.emit({ type: "narrate", turn: 2, unit: 1, text: "Think of a desk." });
      s.session.emit({ type: "transcript", turn: 2, said: ["Think of a desk."], cut: false });
      const live = s.controller.state.liveLine;
      s.session.emit({ type: "narrate", turn: 3, unit: 1, text: "Next." });
      return { lines: s.controller.state.visibleTranscript, live };
    });
    expect(got.live).toMatchObject({ who: "nomi", text: "Think of a desk.", tag: "hint" });
    expect(got.lines.map((line) => [line.who, line.via ?? line.tag ?? null, line.slide])).toEqual([
      ["nomi", null, "t1s1"],
      ["nomi", "question", "t1s1"],
      ["person", "typed", "t1s1"],
      ["person", "voice", "t1s1"],
      ["person", "choice", "t1s1"],
      ["nomi", "hint", "t1s1"],
    ]);
    expect(got.lines[0]?.at).toBe(0);
    expect(got.lines[2]?.at).toBe(2000);
  });

  test("a failed turn leaves one note in the chat", async ({ page }) => {
    const got = await page.evaluate(() => {
      const s = window.kit.testkit.scene();
      s.session.lane = { lane: "failed", why: "model" };
      s.session.settle();
      s.session.settle();
      return s.controller.state.visibleTranscript.map((line) => [line.who, line.text]);
    });
    expect(got).toEqual([["note", "Nomi could not answer."]]);
  });
});
