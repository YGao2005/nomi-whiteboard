import { expect, test, type Page } from "@playwright/test";
import { CORS } from "./support/mock-api";

const GATEWAY = "https://gw.test/demo";

const open = async (page: Page): Promise<void> => {
  await page.route(`${GATEWAY}/**`, (route) =>
    route.request().method() === "OPTIONS"
      ? route.fulfill({ status: 204, headers: CORS })
      : route.fulfill({ status: 502, headers: CORS, contentType: "application/json", body: "{}" }),
  );
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&replay=caching-draw&voice=tavus&video=0&autostart=1#code=test-code-0000000000`,
  );
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.evaluate(() => {
    const face = (window as unknown as { __app: { face: { element: HTMLElement } } }).__app.face.element;
    if (!face.isConnected) document.querySelector(".nomi-shell-face")?.append(face);
    face.dataset["size"] = "full";
    face.dataset["state"] = "live";
  });
};

const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const slide = box("iframe");
    const face = box(".nomi-face");
    const dock = box(".nomi-dock");
    if (!slide || !face || !dock) return null;
    const w = Math.min(slide.right, face.right) - Math.max(slide.left, face.left);
    const h = Math.min(slide.bottom, face.bottom) - Math.max(slide.top, face.top);
    return {
      overlap: w > 0 && h > 0 ? Math.round(w * h) : 0,
      offCentre: Math.abs((slide.left + slide.right) / 2 - window.innerWidth / 2),
      aboveCard: dock.top - slide.bottom,
    };
  });

const camera = (page: Page) =>
  page.locator(".viewport").evaluate((node) => {
    const data = (node as HTMLElement).dataset;
    return `${data["x"] ?? ""} ${data["y"] ?? ""} ${data["zoom"] ?? ""}`;
  });

const settle = async (page: Page): Promise<string> => {
  let before = await camera(page);
  for (let still = 0; still < 4;) {
    await page.waitForTimeout(250);
    const now = await camera(page);
    still = now === before ? still + 1 : 0;
    before = now;
  }
  return before;
};

const expectClear = async (page: Page): Promise<void> => {
  const now = await layout(page);
  expect(now).not.toBeNull();
  expect(now?.overlap).toBe(0);
  expect(now?.offCentre).toBeLessThanOrEqual(2);
  expect(now?.aboveCard).toBeGreaterThanOrEqual(0);
};

for (const size of [
  { width: 1280, height: 800 },
  { width: 1280, height: 720 },
  { width: 1280, height: 640 },
  { width: 1024, height: 900 },
]) {
  test(`with the face tile at ${String(size.width)}x${String(size.height)} the slide stays centred, shrinks only to clear the tile and the card, and the Chat panel does not move it`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await open(page);
    const fitted = await settle(page);
    await expectClear(page);
    await page.getByRole("button", { name: "Chat", exact: true }).click();
    await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
    expect(await settle(page)).toBe(fitted);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Board menu" }).click();
    await page.getByRole("menuitem", { name: "Zoom to fit" }).click();
    await settle(page);
    await expectClear(page);
    await page.screenshot({ path: `test-results/b17-${String(size.width)}x${String(size.height)}.png` });
  });
}

test("making the face small gives the slide its room back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page);
  await settle(page);
  const full = Number(await page.locator(".viewport").getAttribute("data-zoom"));
  await page.evaluate(() => {
    (window as unknown as { __app: { face: { setSize: (size: string) => void } } }).__app.face.setSize(
      "small",
    );
  });
  await settle(page);
  await expectClear(page);
  const small = Number(await page.locator(".viewport").getAttribute("data-zoom"));
  expect(small).toBeGreaterThanOrEqual(full);
});
