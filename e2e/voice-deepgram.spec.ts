import { expect, test, type Page } from "@playwright/test";
import { open } from "./support/entry";
import { drag, shapes, tool } from "./support/sketch";
import {
  dayLimitSocket,
  deepgram,
  KEEP_ALIVE,
  speak,
  ticket,
  ticketRefused,
  type Rig,
  type RigOptions,
} from "./support/deepgram";
import {
  FACE_ENDED,
  RESET,
  RESET_CLOCK,
  dayLimit,
  earsStarted,
  marks,
  reach,
  refusal,
  rehearse,
  spoken,
  status,
  toast,
  typeText,
  type Script,
} from "./support/rehearse";

test.use({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });

const OPENING = "A vaccine shows your body a harmless piece of a germ.";
const SERVED = { ai: true, tavus: false, lessons_left: 3, voice: "deepgram", speech: true };

interface Setup extends RigOptions {
  ms?: number;
  query?: string;
  scripts?: Script[];
  served?: Record<string, unknown>;
  speakFails?: boolean;
}

const begin = async (page: Page, setup: Setup = {}) => {
  const held: { rig?: Rig } = {};
  const lazy = (): Rig => {
    if (!held.rig) throw new Error("the rig is not ready");
    return held.rig;
  };
  const speaking: Script = (path, n, body) =>
    speak(lazy(), {
      ms: setup.ms ?? 400,
      ...(setup.speakFails ? { fail: refusal(502, { error: "provider_error" }) } : {}),
    })(path, n, body);
  const base = await rehearse(
    page,
    [...(setup.scripts ?? []), status(setup.served ?? SERVED), ticket(), speaking],
    setup.query ?? "",
    false,
  );
  const dg = await deepgram(page, {
    ...(setup.aec === undefined ? {} : { aec: setup.aec }),
    ...(setup.refuse ? { refuse: setup.refuse } : {}),
    ...(setup.quiet === undefined ? {} : { quiet: setup.quiet }),
    ...(setup.inputLabel === undefined ? {} : { inputLabel: setup.inputLabel }),
    ...(setup.outputLabel === undefined ? {} : { outputLabel: setup.outputLabel }),
  });
  held.rig = dg;
  await open(page, setup.query ?? "");
  return { ...base, dg };
};

const firstAudio = (page: Page, nth = 1) =>
  expect
    .poll(async () => (await marks(page)).filter((m) => m.name === "aura:first-audio").length, {
      timeout: 40_000,
    })
    .toBeGreaterThanOrEqual(nth);

const names = async (page: Page, name: string) => (await marks(page)).filter((m) => m.name === name);

const played = async (page: Page): Promise<number[]> =>
  (await names(page, "aura:first-audio")).map(
    (m) => (JSON.parse(m.detail ?? "{}") as { chars: number }).chars,
  );

const SECOND = "Your body learns its shape.";
const TALK_OVER = "&talkover=1";

const listening = async (dg: Rig) => (await dg.constructed()).filter((s) => s.url.includes("/speech/listen"));

const keepAlives = (dg: Rig, socket = 0) =>
  (dg.sockets[socket]?.texts ?? []).filter((t) => t === KEEP_ALIVE).length;

test("the server names Deepgram: no Tavus call, the tutor's lines are Aura's, the browser voice and ears stay silent", async ({
  page,
}) => {
  const { seen, dg } = await begin(page);
  await reach(page);
  await firstAudio(page);
  await expect.poll(() => dg.speaks.map((s) => s.text), { timeout: 30_000 }).toContain(OPENING);
  expect(dg.speaks[0]?.voice).toBe("thalia");
  expect(seen.some((call) => call.path.startsWith("/tavus/"))).toBe(false);
  expect(seen.filter((call) => call.path === "/speech/ticket")).toHaveLength(1);
  expect(await spoken(page)).toEqual([]);
  expect(await earsStarted(page)).toBe(0);
  await expect(page.locator(".nomi-face")).toHaveCount(0);
  await expect(toast(page)).toBeHidden();
});

test("the mic is asked for with echo cancellation, and audio goes to the one listen socket in 100 ms pieces", async ({
  page,
}) => {
  const { dg } = await begin(page);
  await reach(page);
  await expect.poll(() => dg.sockets.length).toBe(1);
  expect((await dg.constraints())[0]).toMatchObject({
    echoCancellation: true,
    noiseSuppression: true,
    channelCount: 1,
  });
  expect(dg.sockets[0]?.url).toBe("wss://gw.test/demo/speech/listen");
  expect(await listening(dg)).toEqual([
    { url: "wss://gw.test/demo/speech/listen", protocols: ["nomi.ticket", "ticket-0"] },
  ]);
  await expect.poll(() => dg.sockets[0]?.frames.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(5);
  expect((await names(page, "voice:mic"))[0]?.detail).toBe("echo-cancel");
});

test("talking over Nomi with three real words stops it and the words are the person's answer", async ({
  page,
}) => {
  const { dg, roles } = await begin(page, { ms: 6_000, query: TALK_OVER });
  await reach(page);
  await firstAudio(page);
  dg.say("wait why", false);
  await page.waitForTimeout(400);
  expect(await names(page, "barge-in")).toHaveLength(0);
  dg.say("wait why does that happen", false);
  await expect.poll(async () => (await names(page, "barge-in")).length).toBe(1);
  const cut = (await names(page, "barge"))[0];
  const silent = JSON.parse(cut?.detail ?? "{}") as { toSilenceMs?: number };
  expect(silent.toSilenceMs).toBeLessThan(250);
  dg.say("wait why does that happen", true);
  const asked = roles().length;
  await expect.poll(() => roles().length, { timeout: 30_000 }).toBeGreaterThan(asked);
  await expect.poll(() => dg.speaks.map((s) => s.text), { timeout: 30_000 }).toContain("Voice only now.");
  const lines = await played(page);
  expect(lines[0]).toBe(OPENING.length);
  expect(lines).not.toContain(SECOND.length);
  expect((await dg.fetched()).some((call) => call.text === SECOND && call.aborted)).toBe(true);
});

test("Nomi's own words coming back through the mic never cut it, and its lines go on", async ({ page }) => {
  const { dg } = await begin(page, { ms: 1_500, query: TALK_OVER });
  await reach(page);
  await firstAudio(page);
  dg.say("a vaccine shows your body", false);
  dg.say("a vaccine shows your body a harmless piece", true);
  dg.say("harmless piece of a germ", false);
  await expect.poll(() => played(page), { timeout: 30_000 }).toEqual([OPENING.length, SECOND.length]);
  expect(await names(page, "barge-in")).toHaveLength(0);
});

const duringLine = async (page: Page, dg: Rig, ms = 1_100) => {
  await firstAudio(page);
  const started = Date.now();
  await page.waitForTimeout(ms + 100);
  return (dg.sockets[0]?.frames ?? []).filter((f) => f.at > started && f.at < started + ms);
};

test("on speakers the open mic is gated while Nomi speaks, even when the browser reports echo cancellation", async ({
  page,
}) => {
  const { dg } = await begin(page, { aec: true, ms: 2_500 });
  await reach(page);
  expect(await duringLine(page, dg)).toEqual([]);
  expect((await names(page, "voice:route"))[0]?.detail).toBe("speakers");
  await expect.poll(() => keepAlives(dg), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(() => (dg.sockets[0]?.frames ?? []).length, { timeout: 15_000 }).toBeGreaterThan(3);
});

test("talk over Nomi, asked for on the address, opens the mic during its turn", async ({ page }) => {
  const { dg } = await begin(page, { ms: 2_500, query: TALK_OVER });
  await reach(page);
  const open = await duringLine(page, dg);
  expect(open.length).toBeGreaterThan(3);
  expect(open.some((f) => !f.silent)).toBe(true);
  expect((await names(page, "voice:route"))[0]?.detail).toBe("asked-on");
});

test("headphones named by the default output open the mic during Nomi's turn with no option", async ({
  page,
}) => {
  const { dg } = await begin(page, { ms: 2_500, outputLabel: "Default - AirPods Pro" });
  await reach(page);
  expect((await duringLine(page, dg)).length).toBeGreaterThan(3);
  expect((await names(page, "voice:route"))[0]?.detail).toBe("headphones");
});

test("a headset named by the microphone counts when the browser lists no outputs", async ({ page }) => {
  const { dg } = await begin(page, { ms: 2_500, outputLabel: null, inputLabel: "Headset Microphone" });
  await reach(page);
  expect((await duringLine(page, dg)).length).toBeGreaterThan(3);
  expect((await names(page, "voice:route"))[0]?.detail).toBe("headphones");
});

test("talk over off keeps the mic gated even with headphones", async ({ page }) => {
  const { dg } = await begin(page, { ms: 2_500, outputLabel: "Default - AirPods Pro", query: "&talkover=0" });
  await reach(page);
  expect(await duringLine(page, dg)).toEqual([]);
  expect((await names(page, "voice:route"))[0]?.detail).toBe("asked-off");
});

test("on speakers a person cannot cut Nomi with their voice, and the line is played to its end", async ({
  page,
}) => {
  const { dg } = await begin(page, { ms: 3_000 });
  await reach(page);
  await firstAudio(page);
  dg.say("wait why does that happen", false);
  await page.waitForTimeout(500);
  expect(await names(page, "barge-in")).toHaveLength(0);
});

test("an idle mic is not streamed: nothing but KeepAlive reaches the socket while nobody speaks", async ({
  page,
}) => {
  const { dg } = await begin(page, { quiet: true, outputLabel: "Default - AirPods Pro" });
  await reach(page);
  await expect.poll(() => keepAlives(dg), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  expect(dg.sockets[0]?.frames).toEqual([]);
  expect(dg.sockets[0]?.texts.every((t) => t === KEEP_ALIVE)).toBe(true);
});

test("when a voice starts, a short pre-roll goes first, then the voice, then a hangover, and the socket goes quiet again", async ({
  page,
}) => {
  const { dg } = await begin(page, { quiet: true, outputLabel: "Default - AirPods Pro" });
  await reach(page);
  await expect.poll(() => keepAlives(dg), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  const frames = () => dg.sockets[0]?.frames ?? [];
  expect(frames()).toEqual([]);
  await dg.loud(true);
  await page.waitForTimeout(1_000);
  await dg.loud(false);
  await expect.poll(() => frames().length, { timeout: 10_000 }).toBeGreaterThan(14);
  await page.waitForTimeout(1_500);
  const all = frames();
  const first = all.findIndex((f) => !f.silent);
  const last = all.findLastIndex((f) => !f.silent);
  expect(first).toBeGreaterThanOrEqual(2);
  expect(first).toBeLessThanOrEqual(5);
  expect(all.length - 1 - last).toBe(8);
  const count = all.length;
  await page.waitForTimeout(1_200);
  expect(frames()).toHaveLength(count);
});

test("the listen socket moves to a fresh ticket before the server's limit, and the old one is asked to finish", async ({
  page,
}) => {
  const { dg, seen } = await begin(page, { scripts: [ticket({ max_seconds: 5 })] });
  await reach(page);
  await expect.poll(() => dg.sockets.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  expect(dg.sockets[0]?.texts).toContain('{"type":"CloseStream"}');
  const [first, second] = await listening(dg);
  expect(first?.protocols[1]).not.toBe(second?.protocols[1]);
  expect(second?.url).toBe(first?.url);
  await expect.poll(() => dg.sockets[1]?.frames.length ?? 0, { timeout: 10_000 }).toBeGreaterThan(3);
  expect(seen.filter((call) => call.path === "/speech/ticket").length).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
});

test("a dropped socket comes back by itself, and when the route stays down the lesson goes on by browser voice", async ({
  page,
}) => {
  const { dg } = await begin(page, {
    scripts: [
      (path, n) => (path === "/speech/ticket" && n >= 1 ? refusal(503, { error: "unavailable" }) : undefined),
    ],
  });
  await reach(page);
  await expect.poll(() => dg.sockets[0]?.frames.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(2);
  dg.sockets[0]?.end(1011);
  await expect(toast(page)).toContainText("The lesson goes on with the browser's voice.", {
    timeout: 20_000,
  });
  await expect.poll(() => earsStarted(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
});

test("a dropped socket that the server accepts again carries on with no notice", async ({ page }) => {
  const { dg } = await begin(page);
  await reach(page);
  await expect.poll(() => dg.sockets[0]?.frames.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(2);
  dg.sockets[0]?.end(1011);
  await expect.poll(() => dg.sockets.length, { timeout: 15_000 }).toBe(2);
  await expect.poll(() => dg.sockets[1]?.frames.length ?? 0, { timeout: 10_000 }).toBeGreaterThan(2);
  await expect(toast(page)).toBeHidden();
});

test("a ticket the server refuses starts the lesson on the browser voice with one calm line", async ({
  page,
}) => {
  const { dg } = await begin(page, {
    scripts: [ticketRefused(refusal(503, { error: "unavailable" }))],
  });
  await reach(page);
  await expect(toast(page)).toContainText("The lesson goes on with the browser's voice.");
  await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain(OPENING);
  await expect.poll(() => earsStarted(page), { timeout: 30_000 }).toBeGreaterThan(0);
  expect(dg.speaks).toEqual([]);
  expect(dg.sockets).toEqual([]);
});

test("the speech route failing mid-lesson moves the line and the ears to the browser", async ({ page }) => {
  const { dg } = await begin(page, { speakFails: true });
  await reach(page);
  await expect(toast(page)).toContainText("The lesson goes on with the browser's voice.");
  await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain(OPENING);
  await expect.poll(() => earsStarted(page), { timeout: 30_000 }).toBeGreaterThan(0);
  expect(dg.speaks.length).toBeGreaterThan(0);
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
});

test("the speech day is spent at the ticket: an end card says when it resets, and no Aura line plays", async ({
  page,
}) => {
  const { dg } = await begin(page, { scripts: [ticketRefused(dayLimit())] });
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(page.getByRole("heading", { name: "Today's lessons are used up" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator(".nomi-app-card")).toContainText(`You can start again at ${RESET_CLOCK}.`);
  expect(dg.speaks).toEqual([]);
});

test("the budget runs out while the socket is open: the server's refusal ends the lesson with the same card", async ({
  page,
}) => {
  const { dg } = await begin(page, { refuse: dayLimitSocket(RESET.toISOString()) });
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(page.getByRole("heading", { name: "Today's lessons are used up" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator(".nomi-app-card")).toContainText(`You can start again at ${RESET_CLOCK}.`);
  expect(dg.sockets).toHaveLength(1);
  expect((await names(page, "speech-budget-out")).length).toBe(1);
});

test("the person can override the server: ?voice=browser keeps the browser voice and never asks for a ticket", async ({
  page,
}) => {
  const { seen } = await begin(page, { query: "&voice=browser" });
  await reach(page);
  await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain(OPENING);
  expect(seen.some((call) => call.path.startsWith("/speech/"))).toBe(false);
});

test("an invite that Tavus can serve still goes the Tavus way, and ?voice=deepgram overrides it", async ({
  page,
}) => {
  const { seen } = await begin(page, { served: { ...SERVED, tavus: true, voice: "tavus" } });
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect.poll(() => seen.some((call) => call.path === "/tavus/start"), { timeout: 30_000 }).toBe(true);
  expect(seen.some((call) => call.path.startsWith("/speech/"))).toBe(false);
});

test("?voice=deepgram wins over a server that names the browser", async ({ page }) => {
  const { dg } = await begin(page, {
    served: { ...SERVED, voice: "browser", speech: true },
    query: "&voice=deepgram",
  });
  await reach(page);
  await firstAudio(page);
  expect(dg.sockets).toHaveLength(1);
});

test("the face minutes run out and speech is on: the lesson goes on with Aura and Deepgram ears, not the browser's", async ({
  page,
}) => {
  const { dg, roles } = await begin(page, {
    served: { ...SERVED, tavus: true, voice: "tavus" },
    query: "&cap=30",
  });
  await reach(page);
  await expect(toast(page)).toHaveText(FACE_ENDED, { timeout: 45_000 });
  await expect.poll(() => dg.sockets.length, { timeout: 20_000 }).toBe(1);
  await expect.poll(async () => (await names(page, "voice-upgraded")).length).toBe(1);
  const before = roles().length;
  await typeText(page, "why does it work?");
  await expect.poll(() => roles().length, { timeout: 30_000 }).toBeGreaterThan(before);
  await expect.poll(() => dg.speaks.map((s) => s.text), { timeout: 30_000 }).toContain("Voice only now.");
  expect(await spoken(page)).not.toContain("Voice only now.");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
});

test("typing over Aura cuts it and goes to the tutor, as it does with the other voices", async ({ page }) => {
  const { dg, roles } = await begin(page, { ms: 6_000 });
  await reach(page);
  await firstAudio(page);
  const before = roles().length;
  await typeText(page, "hold on, what is a germ?");
  await expect.poll(() => roles().length, { timeout: 30_000 }).toBeGreaterThan(before);
  await expect.poll(() => dg.speaks.map((s) => s.text), { timeout: 30_000 }).toContain("Voice only now.");
  expect(await played(page)).not.toContain(SECOND.length);
  expect(await names(page, "barge-in")).toHaveLength(0);
});

test("the pen works while Aura speaks: a stroke lands on the board and the voice goes on", async ({
  page,
}) => {
  const { dg } = await begin(page, { ms: 3_000 });
  await reach(page);
  await firstAudio(page);
  await tool(page, "Draw");
  const before = await shapes(page).locator("*").count();
  await drag(page, [500, 300], [700, 420]);
  await expect.poll(() => shapes(page).locator("*").count()).toBeGreaterThan(before);
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
  expect(dg.speaks.length).toBeGreaterThan(0);
});

test("the next line is fetched while the current one plays, once, and its audio starts with no wait", async ({
  page,
}) => {
  const { dg } = await begin(page, { ms: 2_500 });
  await reach(page);
  await firstAudio(page);
  await expect.poll(() => dg.speaks.map((s) => s.text)).toEqual([OPENING, SECOND]);
  expect((dg.speaks[1]?.at ?? 0) - (dg.speaks[0]?.at ?? 0)).toBeLessThan(2_000);
  await firstAudio(page, 2);
  const second = (await names(page, "aura:first-audio"))[1];
  const timing = JSON.parse(second?.detail ?? "{}") as { warm: boolean; firstChunkMs: number; gapMs: number };
  expect(timing.warm).toBe(true);
  expect(timing.firstChunkMs).toBeLessThan(100);
  expect(timing.gapMs).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(dg.speaks.map((s) => s.text).filter((t) => t === SECOND)).toHaveLength(1);
});

test("a cut drops the line that was fetched ahead: it is aborted, never played, and the next turn asks again", async ({
  page,
}) => {
  const { dg, roles } = await begin(page, { ms: 6_000 });
  await reach(page);
  await firstAudio(page);
  await expect.poll(() => dg.speaks.map((s) => s.text)).toEqual([OPENING, SECOND]);
  const before = roles().length;
  await typeText(page, "hold on, what is a germ?");
  await expect
    .poll(async () => (await dg.fetched()).filter((c) => c.text === SECOND && c.aborted).length)
    .toBe(1);
  await expect.poll(() => roles().length, { timeout: 30_000 }).toBeGreaterThan(before);
  await expect.poll(() => dg.speaks.map((s) => s.text), { timeout: 30_000 }).toContain("Voice only now.");
  expect(await played(page)).not.toContain(SECOND.length);
});
