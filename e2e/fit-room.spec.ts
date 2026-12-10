import { expect, test } from "@playwright/test";

const SIZES = [
  { width: 1024, height: 640, zoom: 0.42 },
  { width: 1280, height: 800, zoom: 0.64 },
];

for (const size of SIZES) {
  test(`the first slide fills the free room at ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1");
    await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
    const measure = () =>
      page.evaluate(() => {
        const slide = document.querySelector("iframe")?.getBoundingClientRect();
        const dock = document.querySelector(".nomi-dock")?.getBoundingClientRect();
        const zoom = Number(document.querySelector(".viewport")?.getAttribute("data-zoom"));
        return slide && dock
          ? { gap: dock.top - slide.bottom, slideTop: slide.top, zoom: Math.round(zoom * 100) / 100 }
          : { gap: -1, slideTop: 0, zoom: 0 };
      });
    await expect.poll(async () => (await measure()).gap).toBeGreaterThanOrEqual(0);
    await page.waitForTimeout(800);
    const fit = await measure();
    expect(fit.zoom).toBeGreaterThanOrEqual(size.zoom);
    expect(fit.slideTop).toBeGreaterThanOrEqual(40);
    await page.screenshot({ path: `test-results/b10-${String(size.width)}.png` });
  });
}
