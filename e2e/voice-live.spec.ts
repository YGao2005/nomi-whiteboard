import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const gateway = process.env["VOICE_LIVE_GATEWAY"] ?? "";
const codeFile = process.env["VOICE_LIVE_CODE_FILE"] ?? "";
const speechFile = process.env["VOICE_LIVE_SPEECH"] ?? "";
const outFile = process.env["VOICE_LIVE_OUT"] ?? "";
const live = process.env["VOICE_LIVE"] === "1";

test.skip(!live, "needs VOICE_LIVE=1, a gateway, an invite code file and a speech recording");
test.use({ viewport: { width: 1280, height: 800 } });

interface Marks {
  name: string;
  at: number;
  detail?: string;
}

const marks = (page: Page) =>
  page.evaluate(() => (window as unknown as { __app: { marks: () => Marks[] } }).__app.marks());

test("one lesson turn spoken by Aura and one barge-in heard by Deepgram", async ({ page }) => {
  test.setTimeout(240_000);
  const code = readFileSync(codeFile, "utf8").trim();
  const speech = readFileSync(speechFile).toString("base64");
  await page.addInitScript((recording) => {
    localStorage.setItem("nomi.tour", "skip");
    localStorage.setItem("nomi.tour.tip", "shown");
    const devices = navigator.mediaDevices as unknown as {
      getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream>;
    };
    devices.getUserMedia = async () => {
      const context = new AudioContext();
      const sink = context.createMediaStreamDestination();
      const quiet = context.createConstantSource();
      quiet.offset.value = 0;
      quiet.connect(sink);
      quiet.start();
      await context.resume();
      const bytes = Uint8Array.from(atob(recording), (c) => c.charCodeAt(0));
      const decoded = await context.decodeAudioData(bytes.buffer);
      Object.assign(window, {
        __speak: () => {
          const source = context.createBufferSource();
          source.buffer = decoded;
          source.connect(sink);
          Object.assign(window, { __spokeAt: performance.now() });
          source.start();
        },
      });
      const track = sink.stream.getAudioTracks()[0];
      if (track) {
        const settings = track.getSettings.bind(track);
        track.getSettings = () => ({ ...settings(), echoCancellation: true });
      }
      return sink.stream;
    };
  }, speech);
  await page.goto(`/lesson.html?gw=${encodeURIComponent(gateway)}&voice=deepgram#code=${code}`);
  await page.locator(".start-chip").first().click();
  await expect
    .poll(async () => (await marks(page)).some((m) => m.name === "aura:first-audio"), { timeout: 120_000 })
    .toBe(true);
  await page.evaluate(() => {
    (window as unknown as { __speak: () => void }).__speak();
  });
  await expect
    .poll(async () => (await marks(page)).some((m) => m.name === "barge"), { timeout: 30_000 })
    .toBe(true);
  const heard = await page.evaluate(
    () =>
      (window as unknown as { __app: { controller: { state: { heard: string } } } }).__app.controller.state
        .heard,
  );
  const all = await marks(page);
  const spokeAt = await page.evaluate(() => (window as unknown as { __spokeAt: number }).__spokeAt);
  const lines = all
    .filter((m) => m.name === "aura:first-audio")
    .map((m) => JSON.parse(m.detail ?? "{}") as object);
  const cut = all.find((m) => m.name === "barge");
  const gate = all.find((m) => m.name === "barge-in");
  const summary = {
    lines,
    spokeAt: Math.round(spokeAt),
    bargeInAt: gate?.at,
    onsetToCutMs: gate ? Math.round(gate.at - spokeAt) : null,
    cut: cut?.detail ? (JSON.parse(cut.detail) as object) : null,
    heard,
    mic: all.find((m) => m.name === "voice:mic")?.detail,
  };
  if (outFile) writeFileSync(outFile, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  await page.evaluate(() => (window as unknown as { __app: { end: () => Promise<void> } }).__app.end());
});
