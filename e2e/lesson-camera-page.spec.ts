import { expect, test, type Page } from "@playwright/test";
import { SLOT_W } from "../src/canvas/slots";

const REPLAY = "/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1";

interface Probe {
  __app: {
    controller: { state: { questionOpen: boolean; lane: string }; answer: (text: string) => void };
    canvas: { showCue: (cue: unknown) => void };
  };
}

const slideInView = (page: Page, index: number) =>
  page.evaluate((at) => {
    const stage = document.querySelector(".viewport")?.getBoundingClientRect();
    const label = document.querySelectorAll(".slot-label")[at]?.getBoundingClientRect();
    if (!stage || !label) return false;
    return label.left >= stage.left && label.right <= stage.right;
  }, index);

test.use({ viewport: { width: 1280, height: 800 } });

test("a small wheel keeps Following, a big one drops it, and the cue brings the learner back", async ({
  page,
}) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, 6);
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
  await page.mouse.wheel(0, 12);
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
  await page.mouse.wheel(0, 120);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeVisible();
  await page.evaluate((x) => {
    (window as unknown as Probe).__app.canvas.showCue({
      target: { x, y: 0, w: 1280, h: 720 },
      label: "slide 2",
      pulseAfterMs: 0,
      hold: false,
    });
  }, SLOT_W);
  const cue = page.locator(".nomi-cue");
  await expect(cue).toHaveText("slide 2");
  const stage = await page.locator(".viewport").boundingBox();
  const box = await cue.boundingBox();
  if (!stage || !box) throw new Error("no boxes");
  expect(box.x).toBeGreaterThanOrEqual(stage.x);
  expect(box.x + box.width).toBeLessThanOrEqual(stage.x + stage.width);
  expect(box.y + box.height).toBeLessThanOrEqual(stage.y + stage.height);
  await cue.click();
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
});

test("a new slide pulls a learner who looked away back to it", async ({ page }) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.mouse.move(640, 300);
  await page.mouse.wheel(0, 200);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeVisible();
  const answers = ["Next to the reader", "The data changes", "Put a cache in front of the database"];
  const deadline = Date.now() + 90_000;
  for (let round = 0; Date.now() < deadline && (await page.locator(".slot-label").count()) < 2; round++) {
    const open = await page.evaluate(() => {
      const { controller } = (window as unknown as Probe).__app;
      return controller.state.questionOpen && controller.state.lane === "waiting";
    });
    if (open) {
      await page.evaluate(
        (text) => {
          (window as unknown as Probe).__app.controller.answer(text);
        },
        answers[round % answers.length] ?? "",
      );
    }
    await page.waitForTimeout(1000);
  }
  await expect(page.locator(".slot-label")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  expect(await slideInView(page, 1)).toBe(true);
});

test("a slide row in the Chat sends the board back to that slide, and Back to Nomi returns", async ({
  page,
}) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.mouse.move(640, 300);
  await page.mouse.wheel(2400, 0);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeVisible();
  await expect.poll(() => slideInView(page, 0)).toBe(false);
  await page
    .getByRole("toolbar", { name: "Lesson" })
    .getByRole("button", { name: "Chat", exact: true })
    .click();
  const row = page.locator(".nomi-transcript-slide").first();
  await expect(row).toContainText("1");
  await row.click();
  await expect.poll(() => slideInView(page, 0), { timeout: 5_000 }).toBe(true);
  await page.waitForTimeout(1500);
  expect(await slideInView(page, 0)).toBe(true);
  await page.getByRole("button", { name: "Back to Nomi" }).click();
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
});
