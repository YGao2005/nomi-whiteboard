import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 } });

test("no empty white pill shows at the top while the lesson runs", async ({ page }) => {
  await page.goto("/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1");
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  for (let look = 0; look < 6; look++) {
    const empty = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".nomi-pill, .nomi-app-toast")]
        .filter((pill) => pill.getBoundingClientRect().width > 0)
        .filter((pill) => pill.textContent.trim() === "")
        .map((pill) => pill.className),
    );
    expect(empty).toEqual([]);
    await page.waitForTimeout(500);
  }
});
