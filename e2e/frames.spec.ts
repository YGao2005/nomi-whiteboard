import { expect, test, type Page } from "@playwright/test";
import { FRAME_GAP, framePlace, framesExtent, type FrameBox } from "../src/canvas/frames";

const SIZE = { w: 1280, h: 720 };
const box = (x: number): FrameBox => ({ x, y: 40, w: 1280, h: 720 });

test("the first frame sits at the origin", () => {
  expect(framePlace([], null, "new", SIZE)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
});

test("a new frame goes right of the rightmost frame with a gap", () => {
  const next = framePlace([box(0), box(1280 + FRAME_GAP)], 0, "new", SIZE);
  expect(next.x).toBe(2 * 1280 + 2 * FRAME_GAP);
  expect(next.y).toBe(40);
});

test("the current slot reuses the current frame, and falls back to a new one", () => {
  expect(framePlace([box(0), box(1600)], 1, "current", SIZE).x).toBe(1600);
  expect(framePlace([box(0)], null, "current", SIZE).x).toBe(1280 + FRAME_GAP);
});

test("the extent covers every frame", () => {
  expect(framesExtent([])).toBeNull();
  expect(framesExtent([box(0), box(1600)])).toEqual({ x: 0, y: 40, w: 2880, h: 720 });
});

const view = async (page: Page) =>
  page.locator(".viewport").evaluate((element) => ({
    x: Number(element.getAttribute("data-x")),
    zoom: Number(element.getAttribute("data-zoom")),
  }));

test("a replay piles frames in a row, and a scrub makes an earlier frame live again", async ({ page }) => {
  await page.goto("/?speed=8&frames=1");
  await expect(page.locator("#app")).toHaveAttribute("data-replay", "done", { timeout: 150_000 });
  const lefts = await page
    .locator(".slot-picture")
    .evaluateAll((images) => images.map((image) => Number.parseFloat((image as HTMLElement).style.left)));
  expect(lefts).toHaveLength(6);
  lefts.forEach((left, index) => {
    expect(left).toBe(index * (1280 + FRAME_GAP));
  });
  expect(
    await page.evaluate(() => (window as unknown as { nomiFrames: { live: string } }).nomiFrames.live),
  ).toBe("slide-5");
  await page.waitForTimeout(700);
  const before = await view(page);
  await page.evaluate(() =>
    (window as unknown as { nomiFrames: { goTo: (id: string) => Promise<unknown> } }).nomiFrames.goTo(
      "slide-1",
    ),
  );
  await page.waitForTimeout(700);
  const after = await view(page);
  expect(after.zoom).toBeGreaterThan(before.zoom);
  expect(after.x).toBeLessThan(before.x);
  expect(
    await page.evaluate(() => (window as unknown as { nomiFrames: { live: string } }).nomiFrames.live),
  ).toBe("slide-1");
  await expect(page.locator(".slot-picture")).toHaveCount(5);
  await expect(page.locator('.slot-picture[data-frame="slide-1"]')).toHaveCount(0);
  await expect(page.locator('.slot-picture[data-frame="slide-5"]')).toHaveCount(1);
});
