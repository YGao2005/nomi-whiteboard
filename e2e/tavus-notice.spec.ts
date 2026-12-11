import { expect, test, type Page } from "@playwright/test";
import { watchEmotion } from "../src/tavus/emotion";
import type { TavusEvent } from "../src/tavus/events";
import { isRaisedHand, NoticeLane, type NoticeOptions } from "../src/tavus/notice";
import type { TalkerEvent } from "../src/tavus/talker";

const lane = (over: Partial<NoticeOptions> = {}) => {
  const listeners = new Set<(event: TavusEvent) => void>();
  let clock = 0;
  const log: string[] = [];
  const result = new NoticeLane(
    {
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    {
      interrupt: () => log.push("interrupt"),
      stuck: () => log.push("stuck"),
      markSeen: (text) => log.push(`seen:${text}`),
      question: () => "",
      now: () => clock,
      ...over,
    },
  );
  const emit = (event: TavusEvent) => {
    for (const fn of listeners) fn(event);
  };
  const cue = (name: string, args: string) => {
    emit({ kind: "perception", name, args });
  };
  const speak = (on: boolean) => {
    emit({ kind: "pal_speaking", on, interrupted: false, duration: null, inference: null });
  };
  const advance = (ms: number) => {
    clock += ms;
  };
  return { lane: result, cue, speak, advance, log, emit, now: () => clock };
};

const camera = (cue: string) => JSON.stringify({ cue });
const board = (change: string) => JSON.stringify({ change });

test.describe("notices: hints", () => {
  test("one notice per tool per 10 s, and each tool keeps its own window", () => {
    const r = lane();
    r.cue("nomi_learner_cue", camera("looks away"));
    r.advance(500);
    r.cue("nomi_learner_cue", camera("looks away"));
    r.lane.penStroke();
    r.cue("nomi_board_cue", board("A red oval was drawn"));
    expect(r.lane.lines(r.now())).toEqual([
      "noticed: board: A red oval was drawn (0 s ago)",
      "noticed: camera: looks away (1 s ago)",
    ]);
    r.advance(9_000);
    r.cue("nomi_learner_cue", camera("raises a hand"));
    expect(r.lane.lines(r.now())).toHaveLength(2);
    r.advance(600);
    r.cue("nomi_learner_cue", camera("raises a hand"));
    expect(r.lane.lines(r.now())).toContain("noticed: camera: raises a hand (0 s ago)");
  });

  test("the window can be set, and the notice callback runs once per accepted notice", () => {
    const r = lane({ windowMs: 1_000 });
    const seen: string[] = [];
    r.lane.onNotice((notice) => seen.push(notice.text));
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    r.advance(1_200);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    expect(seen).toEqual(["hesitation", "hesitation"]);
  });

  test("arguments arrive as an object, a JSON string, a twice-encoded string or plain text", () => {
    const r = lane();
    r.cue("nomi_learner_cue", JSON.stringify({ cue: "  raises a hand  " }));
    r.advance(11_000);
    r.cue("nomi_learner_cue", JSON.stringify(JSON.stringify({ cue: "looks away" })));
    r.advance(11_000);
    r.cue("nomi_voice_cue", "hesitation");
    r.advance(11_000);
    r.lane.penStroke();
    r.cue("nomi_board_cue", "{broken");
    const lines = r.lane.lines(r.now());
    expect(lines).toContain("noticed: camera: looks away (22 s ago)");
    expect(lines).toContain("noticed: voice: hesitation (11 s ago)");
    expect(lines).toContain("noticed: board: {broken (0 s ago)");
  });

  test("empty cues, other tools and the wrong field are ignored", () => {
    const r = lane();
    r.cue("nomi_learner_cue", "{}");
    r.cue("nomi_learner_cue", JSON.stringify({ cue: "   " }));
    r.cue("nomi_probe_confused", JSON.stringify({ cue: "x" }));
    r.cue("nomi_board_cue", camera("wrong field"));
    expect(r.lane.lines(r.now())).toEqual([]);
  });

  test("the text is capped at 140 characters", () => {
    const r = lane();
    r.lane.penStroke();
    r.cue("nomi_board_cue", board("x".repeat(400)));
    const line = r.lane.lines(r.now())[0] ?? "";
    expect(line).toBe(`noticed: board: ${"x".repeat(140)} (0 s ago)`);
  });

  test("lines show at most 3, newest first with a marked board notice leading, and drop anything older than 60 s", () => {
    const r = lane();
    r.cue("nomi_learner_cue", camera("one"));
    r.advance(1_000);
    r.cue("nomi_voice_cue", '{"cue":"two"}');
    r.advance(1_000);
    r.lane.penStroke();
    r.cue("nomi_board_cue", board("three"));
    r.advance(11_000);
    r.cue("nomi_learner_cue", camera("four"));
    expect(r.lane.lines(r.now())).toEqual([
      "noticed: board: three (11 s ago)",
      "noticed: camera: four (0 s ago)",
      "noticed: voice: two (12 s ago)",
    ]);
    expect(r.lane.lines(r.now() + 49_500)).toEqual(["noticed: camera: four (50 s ago)"]);
    expect(r.lane.lines(r.now() + 61_000)).toEqual([]);
  });

  test("a stopped lane hears nothing", () => {
    const r = lane();
    r.lane.dispose();
    r.lane.penStroke();
    r.cue("nomi_board_cue", board("late"));
    expect(r.lane.lines(r.now())).toEqual([]);
  });
});

test.describe("notices: raised hand", () => {
  const MATCH = [
    "raised hands",
    "The person raised both hands in the air with an expressive face.",
    "The person raised both hands into the air.",
    "The person raised both hands.",
    "The person raised their hands up with palms facing forward",
    "The person raises both hands with palms facing forward.",
    "The person raises their hands, palms facing forward, moving from",
    "raises a hand",
    "hand up",
    "hands up in the air",
    "right hand raised",
  ];
  const NOT = [
    "The person lowered their hands from an upward position.",
    "The person lowers their hands from an upright position to their w",
    "The man lowered his hands from being raised to his sides.",
    "The person's hands move from being raised to gesturing near their chest",
    "The person's hands moved from raised palms to a gesturing positio",
    "The person's hands moved from their hips to a shrugging gesture, ",
    "The person changed from hands on hips to gesturing with open palm",
    "The person gestures with their hands out to the sides.",
    "The person moved their hands from their waist to their hips.",
    "arms up",
    "waving",
    "stretches their arms",
    "brings their hand to their chin",
    "raises a hand to their face",
    "hand near the face",
    "looks away from the screen",
  ];

  test("the matcher takes an explicit raised hand and nothing near it", () => {
    for (const text of MATCH) expect(isRaisedHand(text), text).toBe(true);
    for (const text of NOT) expect(isRaisedHand(text), text).toBe(false);
  });

  const hands = (over: Partial<NoticeOptions> = {}) => {
    const raised: boolean[] = [];
    const r = lane({ raised: (speaking) => raised.push(speaking), ...over });
    return { ...r, raised };
  };

  test("one cue does nothing, and two within 8 s fire once", () => {
    const r = hands();
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([]);
    r.advance(5_000);
    r.cue("nomi_learner_cue", camera("raises both hands"));
    expect(r.raised).toEqual([false]);
  });

  test("two cues more than 8 s apart do not fire", () => {
    const r = hands();
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(9_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([]);
  });

  test("a hand cue between other camera cues still counts, and other cues do not", () => {
    const r = hands();
    r.cue("nomi_learner_cue", camera("gestures with their hands out to the sides"));
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("looks away"));
    expect(r.raised).toEqual([]);
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([false]);
  });

  test("after a fire nothing fires for 30 s", () => {
    const r = hands();
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(5_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(5_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([false]);
    r.advance(30_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([false, false]);
  });

  test("it never fires while the learner speaks, and cues from before the speech are forgotten", () => {
    const r = hands();
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.emit({ kind: "user_speaking", on: true });
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([]);
    r.emit({ kind: "user_speaking", on: false });
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([]);
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([false]);
  });

  test("it says whether the face was speaking, and without a raised handler it interrupts only then", () => {
    const r = hands();
    r.speak(true);
    r.cue("nomi_learner_cue", camera("raised hands"));
    r.advance(1_000);
    r.cue("nomi_learner_cue", camera("raised hands"));
    expect(r.raised).toEqual([true]);
    const plain = lane();
    plain.cue("nomi_learner_cue", camera("raised hands"));
    plain.advance(1_000);
    plain.cue("nomi_learner_cue", camera("raised hands"));
    expect(plain.log).toEqual([]);
    plain.advance(31_000);
    plain.speak(true);
    plain.cue("nomi_learner_cue", camera("raised hands"));
    plain.advance(1_000);
    plain.cue("nomi_learner_cue", camera("raised hands"));
    expect(plain.log).toEqual(["interrupt"]);
  });
});

test.describe("notices: interrupt policy", () => {
  test("a board cue is marked seen only after a local pen stroke in the last 8 s", () => {
    const r = lane();
    r.cue("nomi_board_cue", board("A red oval was drawn around 'x = 5'"));
    expect(r.log).toEqual([]);
    r.advance(11_000);
    r.lane.penStroke();
    r.advance(9_000);
    r.cue("nomi_board_cue", board("A line was added"));
    expect(r.log).toEqual([]);
    r.advance(11_000);
    r.lane.penStroke();
    r.advance(4_000);
    r.cue("nomi_board_cue", board("A red oval was drawn around 'x = 5'"));
    expect(r.log).toEqual(["seen:A red oval was drawn around 'x = 5'"]);
  });

  test("a board cue with no learner pen stroke in 8 s is dropped: not kept, not announced, no window", () => {
    const r = lane();
    const seen: string[] = [];
    r.lane.onNotice((notice) => seen.push(notice.text));
    r.cue("nomi_board_cue", board("The tutor drew a gear"));
    r.advance(1_000);
    r.lane.penStroke();
    r.advance(9_000);
    r.cue("nomi_board_cue", board("late, after the pen window"));
    expect(seen).toEqual([]);
    expect(r.lane.lines(r.now())).toEqual([]);
    r.lane.penStroke();
    r.cue("nomi_board_cue", board("circle"));
    expect(seen).toEqual(["circle"]);
    expect(r.log).toEqual(["seen:circle"]);
  });

  test("a marked board notice leads the lines", () => {
    const r = lane();
    r.lane.penStroke();
    r.cue("nomi_board_cue", board("circle"));
    r.advance(11_000);
    r.cue("nomi_learner_cue", camera("looks away"));
    expect(r.lane.lines(r.now())).toEqual([
      "noticed: board: circle (11 s ago)",
      "noticed: camera: looks away (0 s ago)",
    ]);
  });

  test("hesitation with an open question calls stuck after 6 s without an answer, once per question", () => {
    let question = "What turns faster?";
    const r = lane({ question: () => question });
    r.speak(true);
    r.advance(2_000);
    r.speak(false);
    r.advance(3_000);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    expect(r.log).toEqual([]);
    r.advance(3_500);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    expect(r.log).toEqual(["stuck"]);
    r.advance(1_000);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    r.advance(20_000);
    r.cue("nomi_voice_cue", '{"cue":"trailing off"}');
    expect(r.log).toEqual(["stuck"]);
    question = "And the small gear?";
    r.cue("nomi_voice_cue", '{"cue":"unsure"}');
    expect(r.log).toEqual(["stuck", "stuck"]);
  });

  test("hesitation does nothing without an open question, while the face speaks, or on other cues", () => {
    let question = "";
    const r = lane({ question: () => question });
    r.advance(10_000);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    question = "Why?";
    r.speak(true);
    r.advance(11_000);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    r.speak(false);
    r.advance(11_000);
    r.cue("nomi_voice_cue", '{"cue":"frustration"}');
    expect(r.log).toEqual([]);
  });

  test("speaking does not restart the 6 s: hesitation cues over 7 s of speech with no answer call stuck once", () => {
    const r = lane({ question: () => "Why?" });
    r.speak(true);
    r.advance(2_000);
    r.speak(false);
    r.emit({ kind: "user_speaking", on: true });
    for (let i = 0; i < 14; i++) {
      r.advance(500);
      r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    }
    expect(r.log).toEqual(["stuck"]);
  });

  test("a real answer at 3 s means no stuck", () => {
    const r = lane({ question: () => "Why?" });
    r.speak(true);
    r.speak(false);
    r.emit({ kind: "user_speaking", on: true });
    r.advance(3_000);
    r.emit({ kind: "utterance", role: "user", text: "The big gear turns slower.", inference: null });
    for (let i = 0; i < 10; i++) {
      r.advance(500);
      r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    }
    expect(r.log).toEqual([]);
  });

  test("fillers and an I think alone do not count as an answer", () => {
    const r = lane({ question: () => "Why?" });
    r.speak(true);
    r.speak(false);
    r.advance(3_000);
    for (const text of ["Um...", "uh, hmm", "I think", "Hmm, I think..."])
      r.emit({ kind: "utterance", role: "user", text, inference: null });
    r.advance(3_500);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    expect(r.log).toEqual(["stuck"]);
  });

  test("an utterance from the face and a pen stroke: only the stroke restarts the 6 s", () => {
    const r = lane({ question: () => "Why?" });
    r.advance(5_000);
    r.emit({ kind: "utterance", role: "pal", text: "Think about the teeth.", inference: null });
    r.advance(1_500);
    r.lane.penStroke();
    r.advance(5_500);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    expect(r.log).toEqual([]);
    r.advance(1_000);
    r.cue("nomi_voice_cue", '{"cue":"hesitation"}');
    expect(r.log).toEqual(["stuck"]);
  });
});

test.describe("face emotion from the grade", () => {
  const rig = () => {
    const listeners = new Set<(event: TalkerEvent) => void>();
    const sent: { type: string; properties?: Record<string, unknown> }[] = [];
    watchEmotion(
      {
        subscribe: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
      {
        send: (type, properties) => {
          sent.push({ type, ...(properties ? { properties } : {}) });
          return true;
        },
      },
    );
    const emit = (event: Omit<TalkerEvent, "at" | "seq">) => {
      for (const fn of listeners) fn({ seq: "1", at: 0, ...event });
    };
    return { sent, emit };
  };
  const emotion = (value: string) => ({ type: "conversation.set_emotion", properties: { emotion: value } });

  test("right shows happiness, partly and wrong show neutral, and the next learner turn clears it", () => {
    const r = rig();
    r.emit({ event: "seg", kind: "done", text: '<done grade="right" finished="false"/>' });
    r.emit({ event: "turn", cue: true });
    expect(r.sent).toEqual([emotion("happiness")]);
    r.emit({ event: "turn", user: "ok", cue: false });
    expect(r.sent).toEqual([emotion("happiness"), emotion("")]);
    r.emit({ event: "seg", kind: "done", text: '<done grade="wrong" finished="false"/>' });
    r.emit({ event: "turn", user: "again" });
    r.emit({ event: "seg", kind: "done", text: '<done grade="partly" finished="false"/>' });
    expect(r.sent.slice(2)).toEqual([emotion("neutral"), emotion(""), emotion("neutral")]);
  });

  test("a null grade, other segs and a turn with nothing shown send nothing", () => {
    const r = rig();
    r.emit({ event: "seg", kind: "done", text: '<done grade="null" finished="false"/>' });
    r.emit({ event: "seg", kind: "say", text: 'say: grade="right"' });
    r.emit({ event: "turn", user: "hello" });
    expect(r.sent).toEqual([]);
  });
});

declare global {
  interface Window {
    probe: {
      sent: { type: string; properties?: Record<string, unknown> }[];
      timers: { fn: () => void; ms: number }[];
      lines: string[];
      live: boolean;
      talker: import("../src/tavus/talker").TalkerTransport;
    };
  }
}

const talkerPath = "/src/tavus/talker.ts";

const start = async (page: Page) => {
  await page.goto("/ui.html");
  await page.evaluate(async (path) => {
    const { TalkerTransport } = (await import(path)) as typeof import("../src/tavus/talker");
    const probe = { sent: [], timers: [], lines: [], live: true } as unknown as Window["probe"];
    probe.talker = new TalkerTransport({
      call: {
        send: (type, properties) => {
          probe.sent.push({ type, ...(properties ? { properties } : {}) });
          return true;
        },
      },
      feed: { subscribe: () => () => undefined, close: () => undefined },
      draw: () => Promise.resolve(),
      topic: "gears",
      onLearner: () => undefined,
      live: () => probe.live,
      fallback: { open: () => () => undefined },
      noticed: () => probe.lines,
      after: (fn, ms) => {
        const entry = { fn, ms };
        probe.timers.push(entry);
        return () => {
          probe.timers.splice(probe.timers.indexOf(entry), 1);
        };
      },
    });
    window.probe = probe;
  }, talkerPath);
};

const contexts = (page: Page) =>
  page.evaluate(() =>
    window.probe.sent
      .filter((m) => m.type === "conversation.overwrite_llm_context")
      .map((m) => m.properties?.["context"] as string),
  );

test.describe("notices in the face's context", () => {
  test("with no notices the context is exactly what it was", async ({ page }) => {
    await start(page);
    const same = await page.evaluate(async (path) => {
      const { lessonContext } = (await import(path)) as typeof import("../src/tavus/talker");
      const plain = lessonContext("gears", null, "Which gear?");
      return {
        plain,
        empty: lessonContext("gears", null, "Which gear?", []),
        long: lessonContext("x".repeat(9000), null).length,
      };
    }, talkerPath);
    expect(same.empty).toBe(same.plain);
    expect(same.plain).toBe(
      [
        "LESSON NOW",
        "topic: gears",
        "step: start, turn kind: start",
        "open question: Which gear?",
        "SLIDES SO FAR: none",
        "CAST: none",
      ].join("\n"),
    );
    expect(same.long).toBe(3500);
  });

  test("notice lines go under the existing lines and never push the context over its cap", async ({
    page,
  }) => {
    await start(page);
    const out = await page.evaluate(async (path) => {
      const { lessonContext } = (await import(path)) as typeof import("../src/tavus/talker");
      const lines = ["noticed: board: a (1 s ago)", "noticed: camera: b (2 s ago)"];
      return {
        short: lessonContext("gears", null, "", lines),
        long: lessonContext("x".repeat(9000), null, "", lines),
      };
    }, talkerPath);
    expect(out.short.split("\n").slice(-2)).toEqual([
      "noticed: board: a (1 s ago)",
      "noticed: camera: b (2 s ago)",
    ]);
    expect(out.short.split("\n")[0]).toBe("LESSON NOW");
    expect(out.long.length).toBe(3500);
    expect(out.long.endsWith("noticed: camera: b (2 s ago)")).toBe(true);
  });

  test("a notice syncs at once, a second one within 2 s waits for a timer, and a stopped call syncs nothing", async ({
    page,
  }) => {
    await start(page);
    await page.evaluate(() => {
      window.probe.lines = ["noticed: board: one (0 s ago)"];
      window.probe.talker.noticeChanged();
      window.probe.lines = ["noticed: board: two (0 s ago)"];
      window.probe.talker.noticeChanged();
      window.probe.talker.noticeChanged();
    });
    expect((await contexts(page)).map((c) => c.split("\n").at(-1))).toEqual([
      "noticed: board: one (0 s ago)",
    ]);
    const waits = await page.evaluate(() => window.probe.timers.map((t) => t.ms));
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(1_000);
    expect(waits[0]).toBeLessThanOrEqual(2_000);
    await page.evaluate(() => {
      window.probe.timers[0]?.fn();
    });
    expect((await contexts(page)).map((c) => c.split("\n").at(-1))).toEqual([
      "noticed: board: one (0 s ago)",
      "noticed: board: two (0 s ago)",
    ]);
    await page.evaluate(() => {
      window.probe.live = false;
      window.probe.lines = ["noticed: board: three (0 s ago)"];
      window.probe.talker.noticeChanged();
      window.probe.talker.noticeChanged();
    });
    expect(await contexts(page)).toHaveLength(2);
  });

  test("openQuestion gives the asked question", async ({ page }) => {
    await start(page);
    expect(await page.evaluate(() => window.probe.talker.openQuestion())).toBe("");
  });
});
