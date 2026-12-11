import { expect, test } from "@playwright/test";
import { bindLessonUi, statusOf, type LessonControllerLike, type LessonUiLike } from "../src/ui/dock/bind";
import type { DockState } from "../src/ui/dock/lesson-dock";

const ui = (extra: Partial<LessonUiLike> = {}): LessonUiLike => ({
  running: true,
  lane: "waiting",
  caption: "Hello there",
  said: 5,
  words: "voice",
  captionShown: true,
  questionOpen: false,
  options: [],
  drawQuestion: false,
  drawn: false,
  heard: "",
  low: false,
  listening: false,
  notice: null,
  ...extra,
});

const fake = (state: LessonUiLike) => {
  const calls: string[] = [];
  const listeners = new Set<() => void>();
  const controller: LessonControllerLike = {
    state,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    submit: (text) => calls.push(`submit:${text}`),
    answer: (text) => calls.push(`answer:${text}`),
    run: (name) => calls.push(`run:${name}`),
    finishDrawing: () => calls.push("finish"),
    dropHeard: () => calls.push("drop"),
    act: (action) => calls.push(`act:${JSON.stringify(action)}`),
    typing: (on) => calls.push(`typing:${String(on)}`),
    composing: () => calls.push("composing"),
  };
  return {
    controller,
    calls,
    set: (next: LessonUiLike) => {
      controller.state = next;
      for (const fn of listeners) fn();
    },
  };
};

test("status follows the Swift rules: lane first, then mute, then listening", () => {
  const flags = { hears: true, muted: false, speaking: false };
  expect(statusOf("thinking", flags, true)).toBe("thinking");
  expect(statusOf("checking", flags, false)).toBe("thinking");
  expect(statusOf("writing", flags, false)).toBe("drawing");
  expect(statusOf("writing", { ...flags, speaking: true }, false)).toBe("talking");
  expect(statusOf("paused", flags, true)).toBe("paused");
  expect(statusOf("stopped", flags, true)).toBe("paused");
  expect(statusOf("off", flags, true)).toBe("none");
  expect(statusOf("failed_limit", flags, true)).toBe("none");
  expect(statusOf("waiting", { ...flags, muted: true }, true)).toBe("muted");
  expect(statusOf("waiting", flags, true)).toBe("listening");
  expect(statusOf("ready", flags, false)).toBe("waiting");
  expect(statusOf("ready", { ...flags, hears: false }, false)).toBe("yourTurn");
});

test("controller state flows to the dock, dock events flow to the controller", () => {
  const model = fake(ui({ questionOpen: true, options: ["a", "b"], drawQuestion: true, listening: true }));
  const shown: DockState[] = [];
  let muteCalls = 0;
  const binding = bindLessonUi({
    controller: model.controller,
    setDock: (state) => shown.push(state),
    onMute: () => {
      muteCalls += 1;
    },
  });
  expect(shown.at(-1)).toMatchObject({
    running: true,
    status: "listening",
    options: ["a", "b"],
    drawQuestion: true,
    hears: true,
    caption: "Hello there",
  });
  binding.events.onSubmit("hi");
  binding.events.onAnswer("a");
  binding.events.onHint();
  binding.events.onDropHeard();
  binding.events.onDone();
  binding.events.onTyping(true);
  binding.events.onTyping(false);
  expect(model.calls).toEqual([
    "submit:hi",
    "answer:a",
    "run:hint",
    "drop",
    "finish",
    "typing:true",
    "composing",
    "typing:false",
  ]);
  binding.events.onMute(true);
  expect(muteCalls).toBe(1);
  expect(shown.at(-1)?.status).toBe("muted");
  model.set(ui({ lane: "writing", caption: "Next" }));
  expect(shown.at(-1)).toMatchObject({ status: "drawing", caption: "Next" });
  binding.setMuted(false);
  model.set(
    ui({
      lane: "waiting",
      notice: { text: "Quiet", button: "Speak aloud", disabled: false, action: { type: "speak" } },
    }),
  );
  expect(shown.at(-1)?.notice).toEqual({
    text: "Quiet",
    button: "Speak aloud",
    disabled: false,
    fault: null,
    hint: false,
  });
  binding.events.onNotice();
  expect(model.calls.at(-1)).toBe('act:{"type":"speak"}');
  const before = shown.length;
  binding.destroy();
  model.set(ui());
  expect(shown.length).toBe(before);
});
