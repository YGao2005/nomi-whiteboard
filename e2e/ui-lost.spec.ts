import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, query: string) => {
  await page.goto(`/ui.html?${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
};

const setDock = (page: Page, state: object) =>
  page.evaluate((next) => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock(next);
  }, state);

const events = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __dockEvents: string[] }).__dockEvents.slice());

test.use({ viewport: { width: 1280, height: 800 } });

test("when Nomi finishes an idea, 'Lost? Explain it again' shows above the card, and a press asks once and hides it", async ({
  page,
}) => {
  await open(page, "dock=talking&tip=none&chrome=1");
  const nudge = page.getByRole("button", { name: "Lost? Explain it again" });
  await expect(nudge).toBeHidden();
  await setDock(page, { status: "waiting" });
  await expect(nudge).toBeVisible();
  const place = await nudge.evaluate((node) => {
    const el = node as HTMLElement;
    return {
      bottom: el.offsetTop + el.offsetHeight,
      left: el.offsetLeft,
      parent: el.offsetParent?.className,
    };
  });
  expect(place).toEqual({ bottom: -8, left: 8, parent: "nomi-dock" });
  await nudge.click();
  await expect(nudge).toBeHidden();
  expect(await events(page)).toEqual(["lost"]);
});

test("the nudge hides while Nomi talks or thinks, and after 12 seconds on its own", async ({ page }) => {
  await page.clock.install();
  await open(page, "dock=talking&tip=none&chrome=1");
  const nudge = page.getByRole("button", { name: "Lost? Explain it again" });
  await setDock(page, { status: "waiting" });
  await expect(nudge).toBeVisible();
  await setDock(page, { status: "thinking" });
  await expect(nudge).toBeHidden();
  await setDock(page, { status: "yourTurn" });
  await expect(nudge).toBeVisible();
  await page.clock.runFor(11_500);
  await expect(nudge).toBeVisible();
  await page.clock.runFor(600);
  await expect(nudge).toBeHidden();
});

test("the ? key asks to explain again at any time, and a sent message hides the nudge", async ({ page }) => {
  await open(page, "dock=talking&tip=none&chrome=1");
  await page.keyboard.press("Shift+Slash");
  await setDock(page, { status: "waiting" });
  const nudge = page.getByRole("button", { name: "Lost? Explain it again" });
  await expect(nudge).toBeVisible();
  const box = page.locator(".nomi-dock").getByPlaceholder("Ask Nomi…");
  await box.fill("why");
  await box.press("Enter");
  await expect(nudge).toBeHidden();
  expect(await events(page)).toContain("lost");
  expect(await events(page)).not.toContain("submit:?");
});

test("the chat box grows to four lines then scrolls, the card grows upward, and the answer rows stay uncovered with the nudge above", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, "dock=choice&tip=none&chrome=1");
  await setDock(page, { status: "talking" });
  await setDock(page, { status: "yourTurn" });
  const card = page.locator(".nomi-dock");
  const rest = await card.boundingBox();
  const input = page.locator(".nomi-dock .nomi-composer-input");
  const heights: number[] = [];
  for (const text of ["one", "one\ntwo", "one\ntwo\nthree", "one\ntwo\nthree\nfour", "1\n2\n3\n4\n5\n6"]) {
    await input.fill(text);
    heights.push(Math.round((await input.boundingBox())?.height ?? 0));
  }
  expect(heights[1]).toBeGreaterThan(heights[0] ?? 0);
  expect(heights[3]).toBeGreaterThan(heights[2] ?? 0);
  expect(heights[4]).toBe(heights[3]);
  const grown = await card.boundingBox();
  expect(Math.round((grown?.y ?? 0) + (grown?.height ?? 0))).toBe(
    Math.round((rest?.y ?? 0) + (rest?.height ?? 0)),
  );
  expect(grown?.y ?? 0).toBeLessThan(rest?.y ?? 0);
  const last = await page.locator(".nomi-option").last().boundingBox();
  const field = await page.locator(".nomi-dock .nomi-composer-field").boundingBox();
  expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(field?.y ?? 0);
  const nudge = await page.getByRole("button", { name: "Lost? Explain it again" }).boundingBox();
  expect((nudge?.y ?? 0) + (nudge?.height ?? 0)).toBeLessThanOrEqual(grown?.y ?? 0);
});
