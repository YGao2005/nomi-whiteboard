import { expect, test } from "@playwright/test";
import {
  FACE_ENDED,
  earsStarted,
  marks,
  reach,
  refusal,
  rehearse,
  spoken,
  status,
  toast,
  typeText,
} from "./support/rehearse";

test.use({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });

const OPENING = "A vaccine shows your body a harmless piece of a germ.";
const NO_FACE_LINE = "The video tutor isn't available right now. The lesson goes on with voice only.";

test("face minutes run out mid-lesson: the face goes, the lesson stays, and the voice and ears are the browser's", async ({
  page,
}) => {
  const { roles } = await rehearse(page, [], "&cap=30");
  await reach(page);
  await expect(page.locator("[data-minute]")).toContainText("1 minute of video left");
  await expect(toast(page)).toHaveText(FACE_ENDED, { timeout: 45_000 });
  const after = await marks(page);
  expect(after.find((m) => m.name === "call-ended")?.detail).toBe("cap");
  expect(after.some((m) => m.name === "lesson-ended")).toBe(false);
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
  await expect(page.locator(".nomi-face")).toHaveCount(0);
  await expect(page.locator("[data-minute]")).toHaveCount(0);
  await expect(page.locator(".slot-label")).toHaveCount(1);
  await expect(page.locator(".viewport iframe")).toHaveCount(1);
  await expect.poll(() => earsStarted(page)).toBeGreaterThan(0);
  const before = roles().length;
  await typeText(page, "why does it work?");
  await expect.poll(() => roles().length, { timeout: 30_000 }).toBeGreaterThan(before);
  await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain("Voice only now.");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
});

test("the invite has no video minutes left: the lesson begins with the browser voice and says why", async ({
  page,
}) => {
  const { seen } = await rehearse(page, [
    (path) =>
      path === "/tavus/start" ? refusal(429, { error: "rate_limited", limit: "tavus_cap" }) : undefined,
  ]);
  await reach(page);
  await expect(toast(page)).toContainText(
    "The video minutes for this invite are used up. The lesson goes on with voice only.",
  );
  await expect(page.locator(".nomi-face")).toHaveCount(0);
  await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain(OPENING);
  await expect.poll(() => earsStarted(page), { timeout: 30_000 }).toBeGreaterThan(0);
  expect(seen.filter((call) => call.path === "/tavus/start")).toHaveLength(1);
  expect((await marks(page)).some((m) => m.name === "call-failed" && m.detail === "minutes")).toBe(true);
});

for (const [name, answer] of [
  ["Tavus fails the create (502)", refusal(502, { error: "tavus_error" })],
  ["Tavus is paused after a failed create (503)", refusal(503, { error: "tavus_unavailable" })],
  ["the Tavus switch turns off between the page and the start (403)", refusal(403, { error: "demo_off" })],
] as const) {
  test(`${name}: one calm line, the lesson starts and goes on by voice`, async ({ page }) => {
    await rehearse(page, [(path) => (path === "/tavus/start" ? answer : undefined)]);
    await reach(page);
    await expect(toast(page)).toHaveText(NO_FACE_LINE);
    await expect(page.locator(".nomi-face")).toHaveCount(0);
    await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
    await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain(OPENING);
    expect((await marks(page)).some((m) => m.name === "lesson-ended")).toBe(false);
  });
}

for (const [name, body] of [
  ["the Tavus switch is off", { ai: true, tavus: false, lessons_left: 3 }],
  ["the server says Tavus is paused", { ai: true, tavus: false, lessons_left: 3, tavus_seconds_left: 300 }],
  ["the invite has no video seconds left", { ai: true, tavus: true, lessons_left: 3, tavus_seconds_left: 0 }],
] as const) {
  test(`${name}: the entry opens, no camera card and no Tavus call, one calm line, and the lesson speaks by voice`, async ({
    page,
  }) => {
    const { seen } = await rehearse(page, [status(body)]);
    await reach(page);
    await expect(toast(page)).toHaveText(NO_FACE_LINE);
    await expect.poll(() => spoken(page), { timeout: 30_000 }).toContain(OPENING);
    await expect.poll(() => earsStarted(page), { timeout: 30_000 }).toBeGreaterThan(0);
    expect(seen.some((call) => call.path.startsWith("/tavus/"))).toBe(false);
    await expect(page.locator(".nomi-face")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Camera and microphone" })).toHaveCount(0);
  });
}
