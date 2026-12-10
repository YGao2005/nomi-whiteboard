import { expect, test } from "@playwright/test";
import { TavusSpeaker, type SpeakerCall } from "../src/tavus/speaker";
import type { TavusEvent } from "../src/tavus/events";

const rig = (wordMs: number) => {
  const listeners = new Set<(event: TavusEvent) => void>();
  const timers: { at: number; fn: () => void }[] = [];
  let now = 0;
  const call: SpeakerCall = {
    echo: () => true,
    interrupt: () => true,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const speaker = new TavusSpeaker(call, {
    wordMs,
    setTimer: (fn, ms) => {
      const entry = { at: now + ms, fn };
      timers.push(entry);
      return entry;
    },
    clearTimer: (id) => {
      const at = timers.indexOf(id as (typeof timers)[number]);
      if (at >= 0) timers.splice(at, 1);
    },
  });
  const emit = (event: TavusEvent) => {
    for (const fn of listeners) fn(event);
  };
  const advance = (ms: number) => {
    now += ms;
    for (const entry of [...timers].sort((a, b) => a.at - b.at)) {
      if (entry.at <= now && timers.includes(entry)) {
        timers.splice(timers.indexOf(entry), 1);
        entry.fn();
      }
    }
  };
  return { speaker, emit, advance };
};

const start = (inference: string): TavusEvent => ({
  kind: "pal_speaking",
  on: true,
  interrupted: false,
  duration: null,
  inference,
});

test("with wordMs the speaker ticks each word at its character offset while the face talks", () => {
  const { speaker, emit, advance } = rig(400);
  const words: number[] = [];
  let done = 0;
  speaker.say("Light bends in water.", {
    word: (at) => words.push(at),
    done: () => {
      done += 1;
    },
  });
  emit(start("a"));
  expect(words).toEqual([0]);
  advance(400);
  expect(words).toEqual([0, 6]);
  advance(800);
  expect(words).toEqual([0, 6, 12, 15]);
  expect(done).toBe(0);
  emit({ kind: "pal_speaking", on: false, interrupted: false, duration: 2, inference: "a" });
  expect(done).toBe(1);
});

test("without wordMs only the first word is reported, as before", () => {
  const { speaker, emit, advance } = rig(0);
  const words: number[] = [];
  speaker.say("Light bends in water.", { word: (at) => words.push(at), done: () => undefined });
  emit(start("a"));
  advance(5000);
  expect(words).toEqual([0]);
});

test("a stopped line ticks no more words", () => {
  const { speaker, emit, advance } = rig(400);
  const words: number[] = [];
  speaker.say("One two three four.", {
    word: (at) => words.push(at),
    done: () => undefined,
    cut: () => undefined,
  });
  emit(start("a"));
  advance(400);
  speaker.stop();
  advance(4000);
  expect(words).toEqual([0, 4]);
});
