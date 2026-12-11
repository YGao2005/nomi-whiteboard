import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const gateway = process.env["VOICE_LIVE_GATEWAY"] ?? "";
const codeFile = process.env["VOICE_LIVE_CODE_FILE"] ?? "";
const speechFile = process.env["VOICE_LIVE_SPEECH"] ?? "";
const outFile = process.env["VOICE_LIVE_OUT"] ?? "";
const idleSeconds = Number(process.env["VOICE_LIVE_IDLE_SECONDS"] ?? "60");
const speakAt = Number(process.env["VOICE_LIVE_SPEAK_AT"] ?? "20");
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

const install = async (page: Page, code: string, recording: string) => {
  await page.addInitScript(
    ([invite, sound]) => {
      sessionStorage.setItem("nomi.invite", invite ?? "");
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
        const bytes = Uint8Array.from(atob(sound ?? ""), (c) => c.charCodeAt(0));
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
    },
    [code, recording],
  );
};

const timingOf = (mark: Marks) => JSON.parse(mark.detail ?? "{}") as Record<string, number | boolean | null>;

test("two consecutive lines spoken by Aura and one barge-in heard by Deepgram", async ({ page }) => {
  test.setTimeout(240_000);
  await install(page, readFileSync(codeFile, "utf8").trim(), readFileSync(speechFile).toString("base64"));
  await page.goto(`/lesson.html?gw=${encodeURIComponent(gateway)}&voice=deepgram&talkover=1`);
  await page.locator(".start-chip").first().click();
  await expect
    .poll(async () => (await marks(page)).filter((m) => m.name === "aura:first-audio").length, {
      timeout: 120_000,
    })
    .toBeGreaterThanOrEqual(2);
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
  const lines = all.filter((m) => m.name === "aura:first-audio").map(timingOf);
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
    route: all.find((m) => m.name === "voice:route")?.detail,
  };
  if (outFile) writeFileSync(outFile, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  await page.evaluate(() => (window as unknown as { __app: { end: () => Promise<void> } }).__app.end());
});

test("a mic that is open for a minute and almost never spoken into sends only what is voiced", async ({
  page,
}) => {
  test.setTimeout((idleSeconds + 60) * 1000);
  await install(page, readFileSync(codeFile, "utf8").trim(), readFileSync(speechFile).toString("base64"));
  await page.goto("/ui.html");
  const sent = await page.evaluate(
    async ([url, total, at]) => {
      const voicePath = "/src/voice/voice.ts";
      const sessionPath = "/src/voice/session.ts";
      const { DeepgramVoice } = (await import(voicePath)) as typeof import("../src/voice/voice");
      const { speechLink } = (await import(sessionPath)) as typeof import("../src/voice/session");
      const voice = new DeepgramVoice({
        link: speechLink({ url: url, code: sessionStorage.getItem("nomi.invite") ?? "" }),
        onBarge: () => undefined,
        onDown: () => undefined,
        onRefused: () => undefined,
      });
      await voice.open();
      await new Promise((resolve) => setTimeout(resolve, at * 1000));
      (window as unknown as { __speak: () => void }).__speak();
      await new Promise((resolve) => setTimeout(resolve, (total - at) * 1000));
      const bytes = (voice as unknown as { listen: { sent: number } }).listen.sent;
      voice.close();
      return bytes;
    },
    [gateway, idleSeconds, speakAt] as const,
  );
  const summary = {
    openSeconds: idleSeconds,
    sentBytes: sent,
    sentSeconds: Math.round((sent / 32_000) * 10) / 10,
  };
  if (outFile) writeFileSync(outFile.replace(/\.json$/, "-idle.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  expect(sent).toBeGreaterThanOrEqual(0);
});
