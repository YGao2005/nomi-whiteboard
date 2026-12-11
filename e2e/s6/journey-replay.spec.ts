import { expect, test } from "@playwright/test";
import { Learner, browserArgs } from "./learner";
import { record } from "./kit";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const url = "lesson.html?replay=caching-draw&voice=none&topic=caching";

test("a learner starts, takes a hint, answers by typing, pans, zooms, reads the transcript, mutes and ends", async ({
  page,
}, info) => {
  const rec = record(page, info);
  const learner = new Learner(page);
  await learner.start(url);
  await expect(learner.caption).toContainText("Guess first", { timeout: 60_000 });
  await learner.waitQuestion();
  await rec.shot("first-question");

  await learner.hint();
  await expect(page.locator(".nomi-dock-hint-line")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".nomi-dock-hint-line")).not.toHaveText("");
  await expect(learner.caption).toContainText("Guess first");
  await rec.shot("hint");

  await learner.type("Put a cache in front of the database");
  await expect(learner.caption).toContainText("go wrong", { timeout: 30_000 });
  await rec.shot("typed-answer");

  const before = await learner.view();
  await learner.wheelPan(0, 200);
  await expect.poll(async () => (await learner.view()).y).not.toBe(before.y);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeVisible();
  await rec.shot("panned");

  const zoomed = await learner.view();
  await learner.pinchZoom(-300);
  await expect.poll(async () => (await learner.view()).zoom).toBeGreaterThan(zoomed.zoom);
  await rec.shot("zoomed");

  await learner.transcript();
  await expect(page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]')).toContainText(
    "Put a cache in front of the database",
  );
  await rec.shot("transcript");

  await learner.mute();
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "muted");
  await rec.shot("muted");

  await learner.endLesson();
  await expect(page.getByRole("heading", { name: "Lesson ended" })).toBeVisible();
  await rec.shot("ended");
  expect(rec.errors.filter((e) => !/three\.js|deprecated/i.test(e))).toEqual([]);
});

test("dragging the board with the mouse pans it and drops follow", async ({ page }, info) => {
  const rec = record(page, info);
  const learner = new Learner(page);
  await learner.start(url);
  await learner.waitQuestion();
  const before = await learner.view();
  await page.mouse.move(1000, 200);
  await page.mouse.down();
  await page.mouse.move(800, 260, { steps: 8 });
  await page.mouse.up();
  await rec.shot("dragged");
  const after = await learner.view();
  expect(after.x).not.toBe(before.x);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeVisible();
});

test("typing a question while the tutor is still writing interrupts it and gets an answer", async ({
  page,
}, info) => {
  const rec = record(page, info);
  const learner = new Learner(page);
  await learner.start(url.replace("voice=none", "voice=browser"));
  await expect.poll(async () => (await learner.state()).lane, { timeout: 30_000 }).toBe("writing");
  await rec.shot("tutor-writing");
  await learner.type("wait, what is a cache?");
  await rec.shot("interrupted");
  await learner.transcript();
  await expect(
    page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]').last(),
  ).toContainText("what is a cache");
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  const lines = await page.locator('.nomi-transcript[data-thread="transcript"] [data-who="nomi"]').count();
  expect(lines).toBeGreaterThanOrEqual(2);
  expect(rec.errors.filter((e) => !/three\.js|deprecated/i.test(e))).toEqual([]);
});

test("resizing the window refits the slide while following", async ({ page }) => {
  const learner = new Learner(page);
  await learner.start(url);
  await learner.waitQuestion();
  await page.waitForTimeout(1500);
  const before = await learner.view();
  await page.setViewportSize({ width: 900, height: 600 });
  await expect.poll(async () => (await learner.view()).zoom).toBeLessThan(before.zoom);
  await expect
    .poll(
      async () => {
        const slide = await page.locator(".viewport iframe").boundingBox();
        const dock = await page.locator(".nomi-dock").boundingBox();
        if (!slide || !dock) return false;
        return slide.y + slide.height <= dock.y + 2 && slide.x >= 0 && slide.x + slide.width <= 900;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
});

test("M twice while the tutor is busy leaves the mic as it was", async ({ page }) => {
  const learner = new Learner(page);
  await learner.start(url.replace("voice=none", "voice=browser"));
  await expect.poll(async () => (await learner.state()).lane, { timeout: 30_000 }).toBe("writing");
  await learner.mute();
  await learner.mute();
  await learner.waitQuestion();
  await expect(page.locator(".nomi-dock-mic")).not.toHaveAttribute("data-state", "muted");
});
