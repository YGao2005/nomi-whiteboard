import { expect, test, type Page } from "@playwright/test";
import { CORS } from "./support/mock-api";

test.use({ viewport: { width: 1280, height: 800 } });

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
};

const overlap = (page: Page) =>
  page.evaluate(() => {
    const slide = document.querySelector("iframe")?.getBoundingClientRect();
    const face = document.querySelector(".nomi-face")?.getBoundingClientRect();
    if (!slide || !face) return null;
    const w = Math.min(slide.right, face.right) - Math.max(slide.left, face.left);
    const h = Math.min(slide.bottom, face.bottom) - Math.max(slide.top, face.top);
    return w > 0 && h > 0 ? w * h : 0;
  });

test("the face tile never covers the slide: the camera refits when the face goes live, and the chat panel opens over the board without moving it", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const { face } = (window as unknown as { __app: { face: { element: HTMLElement } } }).__app;
    document.querySelector(".nomi-shell-face")?.append(face.element);
    face.element.setAttribute("data-state", "live");
  });
  await expect.poll(() => overlap(page)).toBe(0);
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
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  await page.waitForTimeout(600);
  expect(await camera()).toBe(before);
  await expect.poll(() => overlap(page)).toBe(0);
  await page.screenshot({ path: "test-results/b17-after.png" });
  const zoom = Number(await page.locator(".viewport").getAttribute("data-zoom"));
  expect(zoom).toBeGreaterThan(0.4);
});
