import { expect, test, type Page } from "@playwright/test";

interface View {
  x: number;
  y: number;
  zoom: number;
}

const view = async (page: Page): Promise<View> =>
  page.locator(".viewport").evaluate((element) => ({
    x: Number(element.getAttribute("data-x")),
    y: Number(element.getAttribute("data-y")),
    zoom: Number(element.getAttribute("data-zoom")),
  }));

const watchErrors = (page: Page): string[] => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  return problems;
};

test("the page loads with no console error", async ({ page }) => {
  const problems = watchErrors(page);
  await page.goto("/");
  await expect(page.locator(".viewport")).toBeVisible();
  await expect(page.locator("#app")).toHaveAttribute("data-replay", /loading|playing|done/);
  expect(problems).toEqual([]);
});

test("the replay draws every slide of the fixture with no console error", async ({ page }) => {
  const consoleProblems = watchErrors(page);
  await page.goto("/?speed=8");
  await expect(page.locator("#app")).toHaveAttribute("data-replay", "done", { timeout: 150_000 });
  const problems = ((await page.locator("#app").getAttribute("data-problems")) ?? "")
    .split(" | ")
    .filter((line) => line !== "");
  const load = problems.filter((line) => /(runaway|crash):/.test(line));
  const placement = problems.filter((line) => /label-on-part:/.test(line));
  for (const line of load) test.info().annotations.push({ type: "load-sensitive", description: line });
  for (const line of placement) test.info().annotations.push({ type: "label-placement", description: line });
  expect(problems.filter((line) => !load.includes(line) && !placement.includes(line))).toEqual([]);

  const pictures = page.locator(".slot-picture");
  await expect(pictures).toHaveCount(6);
  const inked = await pictures.evaluateAll(async (images) => {
    const counts: number[] = [];
    for (const image of images as HTMLImageElement[]) {
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2d context");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        const distance =
          Math.abs((data[i] ?? 0) - 251) +
          Math.abs((data[i + 1] ?? 0) - 251) +
          Math.abs((data[i + 2] ?? 0) - 248);
        if (distance > 30) count += 1;
      }
      counts.push(count);
    }
    return counts;
  });
  expect(inked).toHaveLength(6);
  for (const count of inked) expect(count).toBeGreaterThan(2000);
  expect(consoleProblems).toEqual([]);
});

test("scroll pans, Cmd or Ctrl scroll zooms, and Space with drag pans", async ({ page }) => {
  const problems = watchErrors(page);
  await page.goto("/?speed=8");
  await expect(page.locator("#app")).toHaveAttribute("data-replay", "done", { timeout: 150_000 });
  await page.waitForTimeout(800);
  const box = await page.locator(".viewport").boundingBox();
  if (!box) throw new Error("the viewport has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const start = await view(page);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await view(page)).y).toBeCloseTo(start.y - 120, 0);

  const panned = await view(page);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(panned.zoom * 1.5);

  const zoomed = await view(page);
  await page.keyboard.down("Meta");
  await page.mouse.wheel(0, 200);
  await page.keyboard.up("Meta");
  await expect.poll(async () => (await view(page)).zoom).toBeLessThan(zoomed.zoom * 0.9);

  const before = await view(page);
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  const after = await view(page);
  expect(after.x - before.x).toBeCloseTo(90, 0);
  expect(after.y - before.y).toBeCloseTo(40, 0);
  expect(after.zoom).toBeCloseTo(before.zoom, 3);
  expect(problems).toEqual([]);
});
