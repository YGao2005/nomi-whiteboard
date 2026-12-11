import { expect, test, type Page } from "@playwright/test";
import { card, open, rig } from "./support/entry";

test.use({ viewport: { width: 1280, height: 800 } });

const intro = (page: Page) => page.locator(".nomi-dock-intro");
const slide = (page: Page) => page.locator(".slot-label");
const stored = (page: Page, key: string) => page.evaluate((name) => localStorage.getItem(name), key);
const echoes = (page: Page) => page.evaluate(() => window.__mic.echoes);

const chipThenAllow = async (page: Page) => {
  await open(page);
  await page.getByRole("button", { name: "How do vaccines train your immune system?" }).click();
  await expect(card(page)).toBeVisible();
  await page.evaluate(() => {
    window.__mic.allow();
  });
  await expect(card(page)).toBeHidden();
};

test("the fast path: chip, Allow, Skip; the skip line, then the topic, and one tip under the first question", async ({
  page,
}) => {
  await rig(page, "wait");
  await chipThenAllow(page);
  await expect(intro(page)).toContainText("Nomi is ready. Want a 10-second tour first?");
  await expect(slide(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Skip, just start" }).click();
  await expect.poll(() => echoes(page)).toContain("OK, let's start. I'm drawing the first part now.");
  expect(await stored(page, "nomi.tour")).toBe("skip");
  await expect(slide(page)).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator(".nomi-dock-note")).toContainText(
    "Say your answer, pick one, or circle any part of the board to ask about it.",
    { timeout: 30_000 },
  );
  await expect(page.locator(".nomi-dock-options button").first()).toBeVisible();
});

test("doing nothing for 5 s starts the topic, and the choice is remembered", async ({ page }) => {
  await rig(page, "wait");
  await chipThenAllow(page);
  await expect(intro(page)).toContainText("Want a 10-second tour first?");
  const shown = Date.now();
  await expect
    .poll(() => echoes(page), { timeout: 10_000 })
    .toContain("OK, let's start. I'm drawing the first part now.");
  expect(Date.now() - shown).toBeGreaterThan(4000);
  expect(await stored(page, "nomi.tour")).toBe("skip");
  await expect(slide(page)).toHaveCount(1, { timeout: 30_000 });
});

test("the 10 s tour: three fixed lines from the face, a ghost pen on the title, no model call, then the topic", async ({
  page,
}) => {
  const calls = await rig(page, "wait");
  await chipThenAllow(page);
  await page.getByRole("button", { name: "Take the tour" }).click();
  const started = Date.now();
  await expect(intro(page)).toContainText("Hi, I'm Nomi. Talk to me any time. Just speak.");
  await expect(page.getByRole("button", { name: "Skip, start my topic" })).toBeVisible();
  await expect(page.locator("[data-tour-glow='mic']")).toHaveCount(1);
  await expect(intro(page)).toContainText("You can draw on the board too.", { timeout: 5000 });
  await expect(page.locator(".ghost-stroke")).toHaveCount(1);
  await expect(page.locator("[data-tour-glow='draw']")).toHaveCount(1);
  await expect(intro(page)).toContainText("And if something is confusing, circle it and ask me.", {
    timeout: 5000,
  });
  await expect(page.locator(".ghost-stroke")).toHaveCount(2);
  await expect(page.locator(".ghost-ask")).toBeVisible();
  const tutorCalls = calls.filter((call) => call.path === "/ai/chat").length;
  await expect(slide(page)).toHaveCount(0);
  await expect(slide(page)).toHaveCount(1, { timeout: 30_000 });
  expect(Date.now() - started).toBeGreaterThan(9000);
  await expect(page.locator("[data-ghost]")).toHaveCount(0);
  expect(await echoes(page)).toEqual(
    expect.arrayContaining([
      "Hi, I'm Nomi. Talk to me any time. Just speak.",
      "You can draw on the board too.",
      "And if something is confusing, circle it and ask me.",
    ]),
  );
  expect(calls.filter((call) => call.path === "/ai/chat").length).toBe(tutorCalls);
  expect(await stored(page, "nomi.tour")).toBe("tour");
  await expect(page.locator(".nomi-dock-note")).toBeEmpty();
});

test("Skip, start my topic ends the tour at once", async ({ page }) => {
  await rig(page, "wait");
  await chipThenAllow(page);
  await page.getByRole("button", { name: "Take the tour" }).click();
  await expect(intro(page)).toContainText("Hi, I'm Nomi.");
  await page.getByRole("button", { name: "Skip, start my topic" }).click();
  await expect(page.locator("[data-ghost]")).toHaveCount(0);
  await expect(slide(page)).toHaveCount(1, { timeout: 30_000 });
});

test("a second visit: no mic card, no tour offer, straight into the topic", async ({ page }) => {
  await rig(page, "allow", "granted");
  await page.addInitScript(() => {
    localStorage.setItem("nomi.tour", "skip");
    localStorage.setItem("nomi.tour.tip", "shown");
  });
  await open(page);
  await page.getByRole("button", { name: "How do vaccines train your immune system?" }).click();
  await expect(slide(page)).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator("[data-mic-layer]")).toHaveCount(0);
  await expect(page.getByText("Want a 10-second tour first?")).toHaveCount(0);
  await expect(page.locator(".nomi-dock-note")).toBeEmpty();
});

test("Menu, How it works replays the tour with Close and comes back", async ({ page }) => {
  await rig(page, "allow", "granted");
  await page.addInitScript(() => {
    localStorage.setItem("nomi.tour", "tour");
  });
  await open(page);
  await page.getByRole("button", { name: "How do vaccines train your immune system?" }).click();
  await expect(slide(page)).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("menuitem", { name: "How it works" }).click();
  await expect(intro(page)).toContainText("Hi, I'm Nomi. Talk to me any time. Just speak.");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(intro(page)).toBeEmpty();
  await expect(page.locator("[data-ghost]")).toHaveCount(0);
});

test("route A: the tour runs on the live call before the talker gets its first cue", async ({ page }) => {
  await rig(page, "allow", "granted");
  await open(page, "&route=a");
  await page.getByRole("button", { name: "How does Redis make apps faster?" }).click();
  await page.getByRole("button", { name: "Take the tour" }).click();
  await expect
    .poll(() => echoes(page), { timeout: 20_000 })
    .toContain("And if something is confusing, circle it and ask me.");
  const marks = () =>
    page.evaluate(() =>
      (window as unknown as { __app: { marks: () => { name: string; at: number }[] } }).__app.marks(),
    );
  await expect
    .poll(async () => (await marks()).some((mark) => mark.name === "talker:cue"), { timeout: 20_000 })
    .toBe(true);
  const all = await marks();
  const lastEcho = Math.max(...all.filter((mark) => mark.name === "call:echo").map((mark) => mark.at));
  const cue = all.find((mark) => mark.name === "talker:cue")?.at ?? 0;
  expect(cue).toBeGreaterThan(lastEcho + 3000);
});
