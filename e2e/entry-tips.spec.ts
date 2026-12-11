import { expect, test, type Page } from "@playwright/test";
import { card, open, rig } from "./support/entry";

test.use({ viewport: { width: 1280, height: 800 } });

const tip = (page: Page) => page.locator(".nomi-coach-tip");
const seenTips = (page: Page) => page.evaluate(() => localStorage.getItem("nomi.lesson.tips"));

const begin = async (page: Page, kept: string) => {
  await rig(page, "wait");
  await page.addInitScript((tips) => {
    localStorage.setItem("nomi.lesson.tips", tips);
  }, kept);
  await open(page);
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(card(page)).toBeVisible();
  await page.evaluate(() => {
    window.__mic.allow();
  });
  await expect(card(page)).toBeHidden();
  await expect(page.locator(".nomi-dock-intro")).toContainText("Want a 10-second tour first?");
};

const underDrawTool = async (page: Page) => {
  const bubble = tip(page);
  await expect(bubble).toHaveAttribute("data-tip", "circle", { timeout: 30_000 });
  await expect(bubble).toHaveAttribute("data-side", "below");
  await expect
    .poll(async () => {
      const box = await bubble.boundingBox();
      const near = await page.locator('.nomi-tool[data-tool="draw"]').boundingBox();
      const caret = await bubble.locator(".nomi-coach-tip-caret").boundingBox();
      if (!box || !near || !caret) return false;
      const gap = box.y - (near.y + near.height);
      const off = Math.abs(caret.x + caret.width / 2 - (near.x + near.width / 2));
      return gap >= 0 && gap <= 6 && off <= 2;
    })
    .toBe(true);
};

test("after the tour, the circle tip shows once under the Draw tool, and not while the tour runs", async ({
  page,
}) => {
  await begin(page, '["chat"]');
  await expect(tip(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Take the tour" }).click();
  await expect(page.locator(".nomi-dock-intro")).toContainText("Hi, I'm Nomi. Talk to me any time.");
  await expect(tip(page)).toHaveCount(0);
  await underDrawTool(page);
  await expect(tip(page)).toHaveCount(0, { timeout: 10_000 });
  expect(await seenTips(page)).toBe('["chat","circle"]');
  await page.waitForTimeout(2000);
  await expect(tip(page)).toHaveCount(0);
});

test("after the skip, the circle tip shows under the Draw tool", async ({ page }) => {
  await begin(page, '["chat"]');
  await page.getByRole("button", { name: "Skip, just start" }).click();
  await underDrawTool(page);
});
