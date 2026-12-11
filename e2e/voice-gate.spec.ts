import { expect, test } from "@playwright/test";
import {
  FLOOR_CHUNKS,
  HANGOVER_CHUNKS,
  MIN_LEVEL,
  PREROLL_CHUNKS,
  VoiceGate,
  levelOf,
} from "../src/voice/gate";
import { listeningOf, talksOver, wearsHeadphones } from "../src/voice/route";

const chunk = (level: number): ArrayBuffer => {
  const samples = new Int16Array(1_600);
  for (let n = 0; n < samples.length; n += 1)
    samples[n] = Math.round(Math.sin(n / 5) * level * 32767 * Math.SQRT2);
  return samples.buffer;
};

const quiet = (): ArrayBuffer => new Int16Array(1_600).buffer;

const device = (kind: MediaDeviceKind, label: string, deviceId = "default"): MediaDeviceInfo =>
  ({ kind, label, deviceId, groupId: "g" }) as MediaDeviceInfo;

test.describe("the voice gate sends only voiced audio, with a short pre-roll and a hangover", () => {
  test("the level of a chunk is its RMS on a 0 to 1 scale", () => {
    expect(levelOf(quiet())).toBe(0);
    expect(levelOf(chunk(0.1))).toBeCloseTo(0.1, 2);
  });

  test("silence sends nothing", () => {
    const gate = new VoiceGate();
    for (let n = 0; n < 50; n += 1) expect(gate.push(quiet())).toEqual([]);
    expect(gate.open).toBe(false);
  });

  test("the first voiced chunk brings the pre-roll before it, no more than the pre-roll", () => {
    const gate = new VoiceGate();
    const before = Array.from({ length: PREROLL_CHUNKS + 4 }, () => quiet());
    for (const each of before) gate.push(each);
    const voiced = chunk(0.1);
    const sent = gate.push(voiced);
    expect(sent).toHaveLength(PREROLL_CHUNKS + 1);
    expect(sent.at(-1)).toBe(voiced);
    expect(sent.slice(0, PREROLL_CHUNKS)).toEqual(before.slice(-PREROLL_CHUNKS));
    expect(gate.open).toBe(true);
  });

  test("after the voice stops, the hangover chunks go and then the gate closes", () => {
    const gate = new VoiceGate();
    gate.push(chunk(0.1));
    let sent = 0;
    for (let n = 0; n < HANGOVER_CHUNKS + 5; n += 1) sent += gate.push(quiet()).length;
    expect(sent).toBe(HANGOVER_CHUNKS);
    expect(gate.open).toBe(false);
  });

  test("a pause shorter than the hangover keeps the gate open", () => {
    const gate = new VoiceGate();
    gate.push(chunk(0.1));
    for (let n = 0; n < HANGOVER_CHUNKS - 1; n += 1) expect(gate.push(quiet())).toHaveLength(1);
    expect(gate.push(chunk(0.1))).toHaveLength(1);
    for (let n = 0; n < HANGOVER_CHUNKS; n += 1) expect(gate.push(quiet())).toHaveLength(1);
  });

  test("steady room noise below the threshold never opens it", () => {
    const gate = new VoiceGate();
    for (let n = 0; n < 40; n += 1) expect(gate.push(chunk(MIN_LEVEL * 0.8))).toEqual([]);
  });

  test("a steady noise above the threshold is learned in about three seconds and then stops being sent", () => {
    const gate = new VoiceGate();
    for (let n = 0; n < FLOOR_CHUNKS + HANGOVER_CHUNKS + 2; n += 1) gate.push(chunk(0.015));
    for (let n = 0; n < 20; n += 1) expect(gate.push(chunk(0.015))).toEqual([]);
    expect(gate.open).toBe(false);
    expect(gate.push(chunk(0.2))).not.toEqual([]);
  });

  test("a reset forgets the open state and the pre-roll", () => {
    const gate = new VoiceGate();
    gate.push(quiet());
    gate.push(chunk(0.1));
    gate.reset();
    expect(gate.open).toBe(false);
    expect(gate.push(chunk(0.1))).toHaveLength(1);
  });
});

test.describe("headphones are read from the active output, or from the microphone when no output is listed", () => {
  const list = (devices: MediaDeviceInfo[]) => ({ enumerateDevices: () => Promise.resolve(devices) });

  test("the default output decides", async () => {
    expect(
      await wearsHeadphones(list([device("audiooutput", "Default - AirPods Pro")]), "MacBook Pro Microphone"),
    ).toBe(true);
    expect(
      await wearsHeadphones(list([device("audiooutput", "Default - Sony WH-1000XM5 Headphones")]), ""),
    ).toBe(true);
    expect(
      await wearsHeadphones(list([device("audiooutput", "Default - MacBook Pro Speakers")]), "AirPods Pro"),
    ).toBe(false);
    expect(
      await wearsHeadphones(list([device("audiooutput", "Default - Studio Display Speakers")]), ""),
    ).toBe(false);
  });

  test("without a labelled output the microphone label decides, and no labels mean speakers", async () => {
    expect(await wearsHeadphones(list([]), "Headset Microphone")).toBe(true);
    expect(await wearsHeadphones(list([device("audiooutput", "")]), "AirPods Pro")).toBe(true);
    expect(await wearsHeadphones(list([]), "MacBook Pro Microphone")).toBe(false);
    expect(await wearsHeadphones(list([]), "")).toBe(false);
    expect(await wearsHeadphones({ enumerateDevices: () => Promise.reject(new Error("blocked")) }, "")).toBe(
      false,
    );
  });

  test("talk over follows what the person asked, then the headphones", () => {
    expect(listeningOf(true, false)).toBe("asked-on");
    expect(listeningOf(false, true)).toBe("asked-off");
    expect(listeningOf(null, true)).toBe("headphones");
    expect(listeningOf(null, false)).toBe("speakers");
    expect(
      [true, false, null].flatMap((asked) =>
        [true, false].map((phones) => talksOver(listeningOf(asked, phones))),
      ),
    ).toEqual([true, true, false, false, true, false]);
  });
});
