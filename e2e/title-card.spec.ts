import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

test("the board shows the topic as a title card from the start, before the first slide, and the slide replaces it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const times: Record<string, number> = {};
    (window as unknown as { __times: typeof times }).__times = times;
    new MutationObserver(() => {
      const card = document.querySelector(".slot-title");
      if (card) times["card"] ??= performance.now();
      if (card && card.textContent === "caching") times["text"] ??= performance.now();
      if (document.querySelector(".slot-label")) times["slide"] ??= performance.now();
      if (times["card"] !== undefined && !card) times["gone"] ??= performance.now();
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await page.goto("/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1");
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await expect(page.locator(".slot-title")).toHaveCount(0);
  const times = await page.evaluate(() => (window as unknown as { __times: Record<string, number> }).__times);
  expect(times["text"]).toBeDefined();
  expect(times["slide"]).toBeDefined();
  expect(times["text"] ?? Infinity).toBeLessThanOrEqual(times["slide"] ?? 0);
  expect(times["gone"] ?? Infinity).toBeGreaterThanOrEqual(times["text"] ?? 0);
});
