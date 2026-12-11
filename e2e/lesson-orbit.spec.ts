import { expect, test, type Page } from "@playwright/test";

const REPLAY = "/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1";
const SLIDE = "orbit-3d";

interface Label {
  text: string;
  at: [number, number];
  box?: unknown;
}

interface Probe {
  __app: {
    canvas: {
      load: (slide: unknown, options: unknown) => Promise<unknown>;
      show: (step: number) => Promise<unknown>;
      refit: () => void;
      setTool: (tool: string) => void;
      slots: Map<string, { report: { things: { kind: string; labels: Label[] }[] } }>;
      scenes: () => { x: number; y: number; w: number; h: number }[];
    };
  };
}

const labels = (page: Page): Promise<Label[]> =>
  page.evaluate((id) => {
    const slot = (window as unknown as Probe).__app.canvas.slots.get(id);
    return slot?.report.things.find((thing) => thing.kind === "3d")?.labels ?? [];
  }, SLIDE);

const centre = (page: Page): Promise<{ x: number; y: number }> =>
  page.evaluate(() => {
    const scene = (window as unknown as Probe).__app.canvas.scenes()[0];
    const viewport = document.querySelector<HTMLElement>(".viewport");
    if (!scene || !viewport) throw new Error("no scene");
    const rect = viewport.getBoundingClientRect();
    const zoom = Number(viewport.dataset["zoom"]);
    return {
      x: rect.left + Number(viewport.dataset["x"]) + (scene.x + scene.w / 2) * zoom,
      y: rect.top + Number(viewport.dataset["y"]) + (scene.y + scene.h / 2) * zoom,
    };
  });

const moved = (a: Label[], b: Label[]): boolean =>
  a.some((label, n) => {
    const other = b[n];
    return !other || Math.hypot(label.at[0] - other.at[0], label.at[1] - other.at[1]) > 5;
  });

const settle = (page: Page) => page.waitForTimeout(900);

test.use({ viewport: { width: 1280, height: 800 } });

test.beforeEach(async ({ page }) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.evaluate(
    async ([id]) => {
      const deck = (await (await fetch("/fixtures/lesson-replay.json")).json()) as {
        slides: { slide: { parts: string[] } }[];
      };
      const slide = deck.slides[2]?.slide;
      if (!slide) throw new Error("no 3D slide");
      const canvas = (window as unknown as Probe).__app.canvas;
      await canvas.load(slide, { id, motion: false });
      await canvas.show(slide.parts.length - 1);
      canvas.refit();
    },
    [SLIDE],
  );
  await settle(page);
});

test("a drag turns the 3D scene, keeps its labels, and Reset view brings it back", async ({ page }) => {
  const reset = page.getByRole("button", { name: "Reset view" });
  await expect(reset).toBeHidden();
  const before = await labels(page);
  expect(before.length).toBeGreaterThan(0);
  const at = await centre(page);
  await page.mouse.move(at.x, at.y);
  await expect(page.locator(".nomi-orbit-hint")).toBeVisible();
  await expect(page.locator(".viewport")).toHaveCSS("cursor", "grab");
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 10, { steps: 5 });
  await page.mouse.move(at.x + 120, at.y + 30, { steps: 8 });
  await expect(page.locator(".viewport")).toHaveAttribute("data-orbit", "drag");
  await page.mouse.up();
  await settle(page);
  const turned = await labels(page);
  expect(turned.length).toBe(before.length);
  expect(moved(before, turned)).toBe(true);
  expect(turned.filter((label) => label.box).length).toBeGreaterThan(0);
  await expect(reset).toBeVisible();
  await reset.click();
  await settle(page);
  await expect(reset).toBeHidden();
  expect(moved(before, await labels(page))).toBe(false);
});

test("shift-drag pans and ctrl-wheel zooms the 3D camera, not the board", async ({ page }) => {
  const view = () =>
    page.evaluate(() => document.querySelector<HTMLElement>(".viewport")?.dataset["x"] ?? "");
  const boardAt = await view();
  const before = await labels(page);
  const at = await centre(page);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(at.x + 50, at.y + 20, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await settle(page);
  const panned = await labels(page);
  expect(moved(before, panned)).toBe(true);
  const first = before[0];
  const next = panned[0];
  if (!first || !next) throw new Error("no label");
  expect(next.at[0] - first.at[0]).toBeGreaterThan(20);
  expect(await view()).toBe(boardAt);
  await page.mouse.move(at.x + 50, at.y + 20);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await settle(page);
  const zoomed = await labels(page);
  expect(moved(panned, zoomed)).toBe(true);
  expect(await view()).toBe(boardAt);
  const boardY = await page.evaluate(() => document.querySelector<HTMLElement>(".viewport")?.dataset["y"]);
  await page.mouse.wheel(0, 120);
  await settle(page);
  expect(await page.evaluate(() => document.querySelector<HTMLElement>(".viewport")?.dataset["y"])).not.toBe(
    boardY,
  );
});

test("a drag during the tutor's camera move finishes the move and keeps the learner's turn", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const before = await labels(page);
  const at = await centre(page);
  const playing = page.evaluate(() => {
    const canvas = (window as unknown as Probe).__app.canvas;
    return canvas
      .show(0)
      .then(() => (canvas as unknown as { play: (n: number) => Promise<unknown> }).play(2));
  });
  await page.waitForTimeout(700);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 100, at.y + 20, { steps: 8 });
  await page.mouse.up();
  await playing;
  await settle(page);
  await expect(page.getByRole("button", { name: "Reset view" })).toBeVisible();
  const after = await labels(page);
  expect(after.length).toBe(before.length);
  expect(problems).toEqual([]);
});

test("the pen draws over a 3D scene and does not turn it, and a stroke keeps the learner's view", async ({
  page,
}) => {
  const before = await labels(page);
  const at = await centre(page);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 10, { steps: 5 });
  await page.mouse.up();
  await settle(page);
  await page.evaluate(() => {
    (window as unknown as Probe).__app.canvas.setTool("draw");
  });
  await page.mouse.move(at.x - 60, at.y - 40);
  await page.mouse.down();
  await page.mouse.move(at.x - 20, at.y - 10, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  const turned = await labels(page);
  expect(moved(before, turned)).toBe(true);
  await page.mouse.move(at.x + 30, at.y + 30);
  await page.mouse.down();
  await page.mouse.move(at.x + 90, at.y + 70, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  expect(moved(turned, await labels(page))).toBe(false);
});
