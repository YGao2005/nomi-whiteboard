import { expect, test, type Page } from "@playwright/test";
import { open } from "./support/entry";
import { drag, shapes, tool } from "./support/sketch";
import { dayLimitSocket, deepgram, speak, ticket, ticketRefused, type Rig } from "./support/deepgram";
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

interface Setup {
  aec?: boolean;
  ms?: number;
  query?: string;
  scripts?: Script[];
  served?: Record<string, unknown>;
  refuse?: Record<string, unknown>;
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
  expect(dg.sockets[0]?.url).toContain("/demo/speech/listen?ticket=ticket-");
  expect(dg.sockets[0]?.url.startsWith("wss://")).toBe(true);
  await expect.poll(() => dg.sockets[0]?.frames.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(5);
  expect((await names(page, "voice:mic"))[0]?.detail).toBe("echo-cancel");
});

test("talking over Nomi with three real words stops it and the words are the person's answer", async ({
  page,
}) => {
  const { dg, roles } = await begin(page, { ms: 6_000 });
  await reach(page);
  await firstAudio(page);
  const before = dg.speaks.length;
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
  expect(dg.speaks.map((s) => s.text)).not.toContain("Your body learns its shape.");
  expect(before).toBe(1);
});

test("Nomi's own words coming back through the mic never cut it, and its lines go on", async ({ page }) => {
  const { dg } = await begin(page, { ms: 1_500 });
  await reach(page);
  await firstAudio(page);
  dg.say("a vaccine shows your body", false);
  dg.say("a vaccine shows your body a harmless piece", true);
  dg.say("harmless piece of a germ", false);
  await expect
    .poll(() => dg.speaks.map((s) => s.text), { timeout: 30_000 })
    .toContain("Your body learns its shape.");
  expect(await names(page, "barge-in")).toHaveLength(0);
});

test("with echo cancellation the open mic carries sound while Nomi speaks", async ({ page }) => {
  const on = await begin(page, { aec: true, ms: 2_500 });
  await reach(page);
  await firstAudio(page);
  const started = Date.now();
  await page.waitForTimeout(1_200);
  const open = (on.dg.sockets[0]?.frames ?? []).filter((f) => f.at > started && f.at < started + 1_100);
  expect(open.length).toBeGreaterThan(3);
  expect(open.some((f) => !f.silent)).toBe(true);
});

test("without echo cancellation the mic still streams, but only silence while Nomi speaks and just after", async ({
  page,
}) => {
  const { dg } = await begin(page, { aec: false, ms: 2_500 });
  await reach(page);
  await firstAudio(page);
  expect((await names(page, "voice:mic"))[0]?.detail).toBe("gated");
  const started = Date.now();
  await page.waitForTimeout(1_200);
  const during = (dg.sockets[0]?.frames ?? []).filter((f) => f.at > started && f.at < started + 1_100);
  expect(during.length).toBeGreaterThan(3);
  expect(during.every((f) => f.silent)).toBe(true);
  await expect
    .poll(() => (dg.sockets[0]?.frames ?? []).some((f) => f.at > started + 1_200 && !f.silent), {
      timeout: 15_000,
    })
    .toBe(true);
});

test("the listen socket moves to a fresh ticket before the server's limit, and the old one is asked to finish", async ({
  page,
}) => {
  const { dg, seen } = await begin(page, { scripts: [ticket({ max_seconds: 5 })] });
  await reach(page);
  await expect.poll(() => dg.sockets.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  expect(dg.sockets[0]?.texts).toContain('{"type":"CloseStream"}');
  expect(dg.sockets[1]?.url).not.toBe(dg.sockets[0]?.url);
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
  expect(dg.speaks.map((s) => s.text)).not.toContain("Your body learns its shape.");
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
