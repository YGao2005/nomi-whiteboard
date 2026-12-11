import { expect, test, type Page } from "@playwright/test";

const SIZES = [
  { width: 1024, height: 640, zoom: 0.33 },
  { width: 1280, height: 720, zoom: 0.45 },
  { width: 1280, height: 800, zoom: 0.5 },
  { width: 1440, height: 900, zoom: 0.6 },
];

const measure = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const slide = box("iframe");
    const dock = box(".nomi-dock");
    const toolbar = box(".nomi-shell-toolbar");
    const zoom = Number(document.querySelector(".viewport")?.getAttribute("data-zoom"));
    return slide && dock && toolbar
      ? {
          offCentre: Math.abs((slide.left + slide.right) / 2 - window.innerWidth / 2),
          underToolbar: slide.top - toolbar.bottom,
          aboveCard: dock.top - slide.bottom,
          zoom: Math.round(zoom * 100) / 100,
        }
      : null;
  });

const settle = async (page: Page): Promise<void> => {
  const camera = () =>
    page.locator(".viewport").evaluate((node) => {
      const data = (node as HTMLElement).dataset;
      return `${data["x"] ?? ""} ${data["y"] ?? ""} ${data["zoom"] ?? ""}`;
    });
  let before = await camera();
  for (let still = 0; still < 4;) {
    await page.waitForTimeout(250);
    const now = await camera();
    still = now === before ? still + 1 : 0;
    before = now;
  }
};

for (const size of SIZES) {
  test(`the first slide sits in the middle of the board, between the toolbar and the card, at ${String(size.width)}x${String(size.height)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1");
    await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
    await settle(page);
    const fit = await measure(page);
    expect(fit).not.toBeNull();
    expect(fit?.offCentre).toBeLessThanOrEqual(2);
    expect(fit?.underToolbar).toBeGreaterThanOrEqual(0);
    expect(fit?.aboveCard).toBeGreaterThanOrEqual(0);
    expect(fit?.zoom).toBeGreaterThanOrEqual(size.zoom);
    await page.getByRole("button", { name: "Board menu" }).click();
    await page.getByRole("menuitem", { name: "Zoom to fit" }).click();
    await settle(page);
    const again = await measure(page);
    expect(again?.offCentre).toBeLessThanOrEqual(2);
    expect(again?.aboveCard).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: `test-results/b10-${String(size.width)}x${String(size.height)}.png` });
  });
}
