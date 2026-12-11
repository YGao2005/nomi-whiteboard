import { expect, test } from "@playwright/test";
import { AuraSpeaker, type AuraTiming } from "../src/voice/aura";
import type { SpeechLink } from "../src/voice/session";

const PIECE_BYTES = 4_800;

class Source {
  buffer: { duration: number } | null = null;
  playbackRate = { value: 1 };
  onended: (() => void) | null = null;
  stopped = false;
  connect(): void {}
  start(): void {
    const ms = (this.buffer?.duration ?? 0) * 1000;
    setTimeout(() => {
      if (!this.stopped) this.onended?.();
    }, ms);
  }
  stop(): void {
    this.stopped = true;
  }
}

class Context {
  currentTime = 0;
  outputLatency = 0;
  baseLatency = 0;
  destination = {};
  sources: Source[] = [];
  resume = () => Promise.resolve();
  createBuffer(_channels: number, length: number, rate: number) {
    return { duration: length / rate, copyToChannel: () => undefined };
  }
  createBufferSource(): Source {
    const source = new Source();
    this.sources.push(source);
    return source;
  }
}

interface Call {
  text: string;
  aborted: boolean;
  answer: () => void;
}

const rig = (options: { fail?: (text: string) => boolean } = {}) => {
  const calls: Call[] = [];
  const link: SpeechLink = {
    ticket: () => Promise.reject(new Error("unused")),
    listenUrl: () => "",
    listenProtocols: () => [],
    speak: (text, _voice, signal) => {
      const call: Call = { text, aborted: false, answer: () => undefined };
      calls.push(call);
      signal.addEventListener("abort", () => {
        call.aborted = true;
      });
      if (options.fail?.(text)) return Promise.resolve(new Response("{}", { status: 502 }));
      return Promise.resolve(new Response(new Uint8Array(PIECE_BYTES)));
    },
  };
  const context = new Context();
  const timings: AuraTiming[] = [];
  const speaker = new AuraSpeaker({
    link,
    context: context as unknown as AudioContext,
    onTiming: (timing) => timings.push(timing),
  });
  const say = (text: string) =>
    new Promise<void>((resolve) => {
      speaker.say(text, { done: resolve });
    });
  return { calls, speaker, context, timings, say };
};

const asked = (calls: Call[]) => calls.map((call) => call.text);

test.describe("the next line is fetched ahead, one line at a time, and only used when it is the line said", () => {
  test("a prefetched line is fetched once and played from the early copy", async () => {
    const { calls, speaker, say, timings } = rig();
    speaker.prefetch("Line one.");
    await expect.poll(() => asked(calls)).toEqual(["Line one."]);
    await say("Line one.");
    expect(asked(calls)).toEqual(["Line one."]);
    expect(timings.map((t) => t.warm)).toEqual([true]);
  });

  test("only the next line is fetched ahead, and the one after waits for the next say", async () => {
    const { calls, speaker, say } = rig();
    speaker.prefetch("One.");
    speaker.prefetch("Two.");
    speaker.prefetch("Three.");
    await expect.poll(() => asked(calls)).toEqual(["One."]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked(calls)).toEqual(["One."]);
    const first = say("One.");
    await expect.poll(() => asked(calls)).toEqual(["One.", "Two."]);
    await first;
    await say("Two.");
    expect(asked(calls)).toEqual(["One.", "Two.", "Three."]);
    await say("Three.");
    expect(asked(calls)).toEqual(["One.", "Two.", "Three."]);
  });

  test("a line that differs from the one fetched ahead is fetched on its own and the early copy is aborted", async () => {
    const { calls, speaker, say, timings } = rig();
    speaker.prefetch("Wrong praise line.");
    await expect.poll(() => asked(calls)).toEqual(["Wrong praise line."]);
    await say("Good. That is right.");
    expect(asked(calls)).toEqual(["Wrong praise line.", "Good. That is right."]);
    expect(calls[0]?.aborted).toBe(true);
    expect(timings.map((t) => t.warm)).toEqual([false]);
  });

  test("a stop aborts the line fetched ahead and forgets what was queued", async () => {
    const { calls, speaker, say } = rig();
    speaker.prefetch("One.");
    speaker.prefetch("Two.");
    void say("One.");
    await expect.poll(() => asked(calls)).toEqual(["One.", "Two."]);
    speaker.stop();
    expect(calls[1]?.aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked(calls)).toEqual(["One.", "Two."]);
    await say("Two.");
    expect(asked(calls)).toEqual(["One.", "Two.", "Two."]);
  });

  test("a failed fetch ahead is not a failure of the speaker: the line is fetched again when it is said", async () => {
    let failing = true;
    const { calls, speaker, say } = rig({ fail: () => failing });
    speaker.prefetch("One.");
    await expect.poll(() => asked(calls)).toEqual(["One."]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    failing = false;
    await say("One.");
    expect(asked(calls)).toEqual(["One.", "One."]);
  });

  test("a blank line is never fetched ahead", async () => {
    const { calls, speaker } = rig();
    speaker.prefetch("   ");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toEqual([]);
  });

  test("the gap between two lines is reported from the end of the first to the start of the second", async () => {
    const { speaker, say, timings } = rig();
    speaker.prefetch("One.");
    speaker.prefetch("Two.");
    await say("One.");
    await say("Two.");
    expect(timings[0]?.gapMs).toBeNull();
    expect(timings[1]?.gapMs).toBeLessThan(200);
  });
});
