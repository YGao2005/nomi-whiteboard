import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, query: string) => {
  await page.goto(`/ui.html?${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
};

const tooltip = (page: Page) => page.getByRole("tooltip");

test.use({ viewport: { width: 1280, height: 800 } });

test("no control on the lesson page uses the native title tooltip", async ({ page }) => {
  await open(page, "dock=draw&tip=none&chrome=1&timeline=live");
  const titled = await page.locator("button[title], [role='button'][title]").count();
  expect(titled).toBe(0);
  const silent = await page
    .locator(".nomi-shell button:visible")
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.textContent.trim() === "" && !(node as HTMLElement).dataset["tip"])
        .map((node) => node.getAttribute("aria-label") ?? node.outerHTML.slice(0, 60)),
    );
  expect(silent).toEqual([]);
});

for (const [name, text] of [
  ["Draw", "Draw — P or 7"],
  ["Zoom in", "Zoom in"],
  ["Get a hint", "Get a hint"],
  ["Mute", "Mute — M"],
  ["Draw your answer", "Draw your answer — P"],
  ["Board menu", "Menu"],
] as const) {
  test(`hovering "${name}" shows its tooltip after the delay, and it goes when the pointer leaves`, async ({
    page,
  }) => {
    await open(page, "dock=draw&tip=none&chrome=1");
    await page.getByRole("button", { name, exact: true }).hover();
    await page.waitForTimeout(400);
    await expect(tooltip(page)).toBeHidden();
    await expect(tooltip(page)).toBeVisible({ timeout: 1500 });
    await expect(tooltip(page)).toHaveText(text.replace(" — ", ""));
    await page.mouse.move(640, 300);
    await expect(tooltip(page)).toBeHidden();
  });
}

test("the key hint shows apart from the label, and a disabled tool still explains itself", async ({
  page,
}) => {
  await open(page, "dock=draw&tip=none&chrome=1");
  await page.evaluate(() => {
    (window as unknown as { __setChrome: (s: object) => void }).__setChrome({
      unavailable: new Set(["image"]),
    });
  });
  await page.getByRole("button", { name: "Draw", exact: true }).hover();
  await expect(page.locator(".nomi-tooltip-label")).toHaveText("Draw");
  await expect(page.locator(".nomi-tooltip-key")).toHaveText("P or 7");
  await page.getByRole("button", { name: "Image", exact: true }).hover({ force: true });
  await expect(page.locator(".nomi-tooltip-label")).toHaveText("Image", { timeout: 1500 });
  await expect(page.locator(".nomi-tooltip-key")).toHaveText("Coming soon");
});

test("a click or a key press takes the tooltip away", async ({ page }) => {
  await open(page, "dock=draw&tip=none&chrome=1");
  await page.getByRole("button", { name: "Get a hint" }).hover();
  await expect(tooltip(page)).toBeVisible({ timeout: 1500 });
  await page.keyboard.press("Shift");
  await expect(tooltip(page)).toBeHidden();
});

test("a first-run tip leaves by itself after 6 seconds", async ({ page }) => {
  await page.clock.install();
  await open(page, "dock=talking&tip=listening");
  const tip = page.locator(".nomi-coach-tip");
  await expect(tip).toBeVisible();
  await page.clock.runFor(6100);
  await expect(tip).toHaveCount(0);
});
