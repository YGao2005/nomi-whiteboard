import { expect, test } from "@playwright/test";
import { TavusSpeaker, type SpeakerCall } from "../src/tavus/speaker";
import type { TavusEvent } from "../src/tavus/events";

const rig = (wordMs: number) => {
  const listeners = new Set<(event: TavusEvent) => void>();
  const timers: { at: number; fn: () => void }[] = [];
  const notes: string[] = [];
  let interrupts = 0;
  let now = 0;
  const call: SpeakerCall = {
    echo: () => true,
    interrupt: () => {
      interrupts += 1;
      return true;
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const speaker = new TavusSpeaker(call, {
    wordMs,
    onNote: (name) => notes.push(name),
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
  return { speaker, emit, advance, notes, interrupts: () => interrupts };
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

const stop = (inference: string): TavusEvent => ({
  kind: "pal_speaking",
  on: false,
  interrupted: false,
  duration: 2,
  inference,
});

test("two lines sent back to back before the face starts finish on the one off, with no timeout", () => {
  const { speaker, emit, advance, notes, interrupts } = rig(0);
  const done: string[] = [];
  speaker.say("The last tour line.", { done: () => done.push("a") });
  speaker.say("The first lesson line.", { done: () => done.push("b") });
  emit(start("i1"));
  advance(12_000);
  expect(done).toEqual([]);
  emit(stop("i1"));
  expect(done).toEqual(["a", "b"]);
  advance(20_000);
  expect(interrupts()).toBe(0);
  expect(notes).toEqual(["speech-start"]);
});

test("a line sent while the face speaks the first one finishes on the next off", () => {
  const { speaker, emit, advance, notes, interrupts } = rig(0);
  const done: string[] = [];
  speaker.say("The last tour line.", { done: () => done.push("a") });
  emit(start("i1"));
  advance(3_000);
  speaker.say("The first lesson line.", { done: () => done.push("b") });
  advance(5_000);
  emit(stop("i1"));
  expect(done).toEqual(["a", "b"]);
  advance(20_000);
  expect(interrupts()).toBe(0);
  expect(notes).not.toContain("start-timeout");
  expect(notes).not.toContain("line-timeout");
});

test("a queued line extends the longest-line allowance of the run", () => {
  const { speaker, emit, advance, notes } = rig(0);
  const long = Array.from({ length: 40 }, () => "word").join(" ");
  speaker.say(long, { done: () => undefined });
  emit(start("i1"));
  advance(30_000);
  speaker.say(long, { done: () => undefined });
  advance(40_000);
  expect(notes).not.toContain("line-timeout");
  advance(30_000);
  expect(notes).toContain("line-timeout");
});

test("a single line with no events still times out at the start timeout and interrupts", () => {
  const { speaker, advance, notes, interrupts } = rig(0);
  let done = 0;
  speaker.say("Nobody speaks this.", { done: () => (done += 1) });
  advance(9_000);
  expect(done).toBe(0);
  advance(1_500);
  expect(done).toBe(1);
  expect(notes).toEqual(["start-timeout"]);
  expect(interrupts()).toBe(1);
});

test("two lost lines time out together once", () => {
  const { speaker, advance, notes, interrupts } = rig(0);
  const done: string[] = [];
  speaker.say("One.", { done: () => done.push("a") });
  speaker.say("Two.", { done: () => done.push("b") });
  advance(10_500);
  expect(done).toEqual(["a", "b"]);
  expect(notes).toEqual(["start-timeout"]);
  expect(interrupts()).toBe(1);
});
