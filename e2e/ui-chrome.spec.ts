import { expect, test, type Page } from "@playwright/test";
import file from "../src/ui/toolbar/board-tools.json" with { type: "json" };

test.use({ viewport: { width: 1280, height: 800 } });

const open = async (page: Page, query = "") => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  await page.goto(`/ui.html?dock=listening&tip=none&timeline=live&chrome=1${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
  return problems;
};

const events = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __dockEvents: string[] }).__dockEvents.slice());

const setChrome = (page: Page, state: object) =>
  page.evaluate((next) => {
    (window as unknown as { __setChrome: (s: object) => void }).__setChrome(next);
  }, state);

test("the toolbar lists the tools of board-tools.json in order, with numbers and tooltips", async ({
  page,
}) => {
  const problems = await open(page);
  const bar = file.tools.filter((tool) => !tool.tray);
  const tiles = page.locator(".nomi-toolbar > .nomi-tool:not(.nomi-tool-more)");
  await expect(tiles).toHaveCount(bar.length);
  const names = await tiles.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  expect(names).toEqual(bar.map((tool) => tool.name));
  const titles = await tiles.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-tip")));
  expect(titles).toEqual(bar.map((tool) => tool.tooltip));
  await expect(page.locator(".nomi-toolbar .nomi-tool-number")).toHaveText(
    bar.filter((tool) => tool.number !== null).map((tool) => tool.number),
  );
  await expect(page.getByRole("button", { name: "Selection" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".nomi-toolbar .nomi-bar-divider")).toHaveCount(2);
  expect(problems).toEqual([]);
});

test("a click, a letter and a number choose the tool, but not while typing", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Ellipse" }).click();
  await page.keyboard.press("r");
  await page.keyboard.press("3");
  await page.keyboard.press("q");
  await page.keyboard.press("m");
  await page.keyboard.press("/");
  await page.keyboard.type("rect 3");
  expect(await events(page)).toEqual([
    "tool:ellipse",
    "tool:rectangle",
    "tool:diamond",
    "tool:lock",
    "mute:true",
    "typing:true",
  ]);
});

test("the active tool, the lock and the more tray follow the state", async ({ page }) => {
  await open(page);
  await setChrome(page, { tool: "draw", locked: true });
  await expect(page.getByRole("button", { name: "Draw" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Selection" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Lock" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-tool="lock"] [data-icon="toolLock"]')).toHaveCount(1);
  await expect(page.locator(".nomi-toolbar-tray")).toBeHidden();
  await page.getByRole("button", { name: "More tools" }).click();
  await expect(page.locator(".nomi-toolbar-tray .nomi-tool")).toHaveCount(1);
  await page.getByRole("button", { name: "Sticky note" }).click();
  await setChrome(page, { tool: "sticky" });
  await expect(page.locator(".nomi-toolbar-tray")).toBeHidden();
  await expect(page.locator(".nomi-tool-more")).toHaveAttribute("data-on", "true");
  expect(await events(page)).toEqual(["tool:sticky"]);
});

test("every tool on the bar works: no image, no frame, and no Coming soon", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-tip*='Coming soon']")).toHaveCount(0);
  await expect(page.locator(".nomi-toolbar .nomi-tool:disabled")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Image" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Frame" })).toHaveCount(0);
  await page.keyboard.press("9");
  await page.keyboard.press("f");
  expect(await events(page)).toEqual([]);
});

test("the properties panel shows what the tool needs", async ({ page }) => {
  await open(page);
  await expect(page.locator(".nomi-properties")).toBeHidden();
  await setChrome(page, { tool: "draw" });
  await expect(page.locator(".nomi-property-title")).toHaveText(["Brush", "Stroke"]);
  await page.getByRole("button", { name: "Highlighter" }).click();
  await page.getByRole("button", { name: "Red ink" }).click();
  await setChrome(page, { tool: "rectangle" });
  await expect(page.locator(".nomi-property-title")).toHaveText([
    "Stroke",
    "Fill",
    "Stroke width",
    "Stroke style",
  ]);
  await page.getByRole("button", { name: "Dashed line" }).click();
  await page.getByRole("button", { name: "Bold" }).click();
  await setChrome(page, { tool: "line" });
  await expect(page.locator(".nomi-property-title")).toHaveText(["Stroke", "Stroke width", "Stroke style"]);
  await setChrome(page, { tool: "sticky" });
  await expect(page.locator(".nomi-property-title")).toHaveText(["Stroke", "Fill"]);
  await page.getByRole("button", { name: "No fill" }).click();
  await page.getByRole("button", { name: "Blue fill" }).click();
  await setChrome(page, { tool: "selection", selected: 2 });
  await expect(page.locator(".nomi-property-title")).toHaveText([
    "Stroke",
    "Fill",
    "Stroke width",
    "Stroke style",
    "Actions",
  ]);
  await page.getByRole("button", { name: "Delete" }).click();
  await setChrome(page, { tool: "selection", selected: 0 });
  await expect(page.locator(".nomi-properties")).toBeHidden();
  expect(await events(page)).toEqual([
    "brush:highlighter",
    "color:1",
    "dashed:true",
    "width:2",
    "fill:null",
    "fill:3",
    "delete",
  ]);
});

test("the properties panel marks the chosen swatch", async ({ page }) => {
  await open(page);
  await setChrome(page, { tool: "line", color: 3, dashed: true });
  await expect(page.getByRole("button", { name: "Blue ink" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Dashed line" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Solid line" })).toHaveAttribute("aria-pressed", "false");
});

test("the board menu zooms, and the view bar has undo and redo", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Board menu" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Zoom to fit", "Zoom to selection", "Zoom to 100%"]);
  await page.getByRole("menuitem", { name: "Zoom to selection" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await setChrome(page, { canUndo: true, canRedo: false });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Redo" })).toBeDisabled();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByRole("button", { name: "Zoom to fit" })).toHaveCount(0);
  const seen = await events(page);
  expect(seen).toContain("undo");
});

test("the toolbar sits at the top centre, the menu top left, the properties under the menu", async ({
  page,
}) => {
  await open(page);
  await setChrome(page, { tool: "rectangle" });
  const bar = await page.locator(".nomi-toolbar").boundingBox();
  const menu = await page.locator(".nomi-menu-wrap").boundingBox();
  const properties = await page.locator(".nomi-properties").boundingBox();
  if (!bar || !menu || !properties) throw new Error("missing chrome");
  expect(Math.abs(bar.x + bar.width / 2 - 640)).toBeLessThan(2);
  expect(bar.y).toBe(12 + 53);
  expect(menu.x).toBe(16);
  expect(properties.x).toBe(16);
  expect(properties.y).toBeGreaterThan(bar.y + bar.height);
  expect(properties.width).toBe(168);
  await page.screenshot({ path: "test-results/web-chrome.png" });
});
