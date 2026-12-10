import { expect, test, type Page } from "@playwright/test";

const REPLAY = "/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1";

interface Probe {
  __app: {
    canvas: { host: { show: (step: number) => Promise<{ things: { box: Box }[] }> } };
  };
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const firstThing = (page: Page) =>
  page.evaluate(async () => {
    const report = await (window as unknown as Probe).__app.canvas.host.show(0);
    return report.things[0]?.box ?? null;
  });

const loopAround = async (page: Page, box: Box, margin: number) => {
  const frame = await page.locator(".viewport iframe").boundingBox();
  if (!frame) throw new Error("no slide");
  const scale = frame.width / 1280;
  const cx = frame.x + (box.x + box.w / 2) * scale;
  const cy = frame.y + (box.y + box.h / 2) * scale;
  const rx = (box.w / 2 + margin) * scale;
  const ry = (box.h / 2 + margin) * scale;
  const at = (n: number) => [
    cx + Math.cos((n / 24) * 2 * Math.PI) * rx,
    cy + Math.sin((n / 24) * 2 * Math.PI) * ry,
  ];
  await page.keyboard.down("Alt");
  const [x0, y0] = at(0);
  await page.mouse.move(x0 ?? 0, y0 ?? 0);
  await page.mouse.down();
  for (let n = 1; n <= 24; n++) {
    const [x, y] = at(n);
    await page.mouse.move(x ?? 0, y ?? 0);
  }
  await page.mouse.up();
  await page.keyboard.up("Alt");
};

test.use({ viewport: { width: 1280, height: 800 } });

test("holding Alt and circling a thing on the slide asks about it", async ({ page }) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const box = await firstThing(page);
  if (!box) throw new Error("the slide has no thing to circle");
  await loopAround(page, box, 30);
  await expect(page.locator(".nomi-ring")).toBeVisible();
  await page.getByRole("button", { name: "Transcript" }).click();
  await expect(
    page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]').last(),
  ).toContainText("I circled the");
  await expect(page.locator(".nomi-ink")).toHaveCount(0, { timeout: 10_000 });
});
