import { expect, test } from "@playwright/test";
import { browserArgs } from "./s6/learner";
import { drag, label, nextPrompt, open, runtimeInk, scribble, shapes, tool } from "./support/sketch";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const focused = (prompt: string): string[] => {
  const block = prompt.split("FOCUSED:\n")[1] ?? "";
  return block.split("\n").filter((line) => /^s\d+ /.test(line));
};

const idOf = (lines: string[], pattern: RegExp): string => {
  const line = lines.find((each) => pattern.test(each));
  expect(line, `a line like ${pattern.source} in\n${lines.join("\n")}`).toBeDefined();
  return line?.split(" ")[0] ?? "";
};

const did = (prompt: string): string => /PERSON DID SINCE YOUR LAST TURN: ([^\n]*)/.exec(prompt)?.[1] ?? "";

test("two labelled boxes and an arrow between them reach the tutor as a box labelled app, a box labelled cache and an arrow from one to the other", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await expect(page.getByRole("button", { name: "Selection", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await label(page, [460, 340], "app");
  await tool(page, "Rectangle");
  await drag(page, [760, 300], [920, 380]);
  await label(page, [840, 340], "cache");
  await tool(page, "Arrow");
  await drag(page, [500, 340], [800, 340]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "3");
  const prompt = await nextPrompt(lesson, "app talks to a cache");
  const lines = focused(prompt);
  const app = idOf(lines, /^s\d+ rect \[\d+,\d+,\d+,\d+\] black$/);
  expect(lines.filter((line) => / rect /.test(line))).toHaveLength(2);
  expect(lines.some((line) => / text \[[^\]]+\] black "app"$/.test(line))).toBe(true);
  expect(lines.some((line) => / text \[[^\]]+\] black "cache"$/.test(line))).toBe(true);
  const arrow = lines.find((line) => / arrow /.test(line)) ?? "";
  expect(arrow).toMatch(
    new RegExp(`^s\\d+ arrow \\[\\d+,\\d+\\] to \\[\\d+,\\d+\\] black from ${app} to s\\d+$`),
  );
  const cache = /to (s\d+)$/.exec(arrow)?.[1] ?? "";
  expect(lines.find((line) => line.startsWith(`${cache} `))).toMatch(/ rect /);
  expect(did(prompt)).toMatch(/^added s\d+, s\d+, s\d+, s\d+, s\d+$/);
});

test("a box moves with the mouse, its bound arrow follows, and the tutor hears it changed", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await tool(page, "Ellipse");
  await drag(page, [760, 300], [920, 380]);
  await tool(page, "Arrow");
  await drag(page, [500, 340], [800, 340]);
  const first = focused(await nextPrompt(lesson, "two parts"));
  const box = idOf(first, / rect /);
  const arrowBefore = first.find((line) => / arrow /.test(line)) ?? "";
  await page.keyboard.press("Escape");
  await drag(page, [420, 320], [420, 520]);
  const prompt = await nextPrompt(lesson, "I moved it down");
  const lines = focused(prompt);
  const arrowAfter = lines.find((line) => / arrow /.test(line)) ?? "";
  expect(did(prompt)).toContain(`changed ${box}`);
  expect(arrowAfter).toMatch(/from s\d+ to s\d+$/);
  expect(arrowAfter).not.toEqual(arrowBefore);
  const [, top] = /^s\d+ rect \[\d+,(\d+),/.exec(lines.find((line) => / rect /.test(line)) ?? "") ?? [];
  const [, topBefore] = /^s\d+ rect \[\d+,(\d+),/.exec(first.find((line) => / rect /.test(line)) ?? "") ?? [];
  expect(Number(top) - Number(topBefore)).toBeGreaterThan(100);
});

test("a selected shape goes with the Delete button or the Delete key, and the tutor hears it was removed", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await tool(page, "Line");
  await drag(page, [700, 300], [900, 420]);
  const before = focused(await nextPrompt(lesson, "a box and a line"));
  expect(before.some((line) => / line \[\d+,\d+,\d+,\d+\] black$/.test(line))).toBe(true);
  await page.mouse.click(460, 300);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await page.mouse.click(800, 360);
  await page.keyboard.press("Delete");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
  const prompt = await nextPrompt(lesson, "I cleared it");
  expect(did(prompt)).toMatch(/^removed 2 outside the view$/);
  expect(focused(prompt).filter((line) => / (rect|line) /.test(line))).toEqual([]);
});

test("undo takes the last shape away and redo brings it back, from the view bar with the mouse and with the keys", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Diamond");
  await drag(page, [400, 300], [560, 420]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
  const gone = await nextPrompt(lesson, "nothing yet");
  expect(focused(gone).some((line) => / diamond /.test(line))).toBe(false);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  const back = await nextPrompt(lesson, "a decision");
  expect(focused(back).some((line) => /^s\d+ diamond \[\d+,\d+,\d+,\d+\] black$/.test(line))).toBe(true);
  expect(did(back)).toMatch(/^added s\d+$/);
});

test("the text tool places a label where you click; Enter or Esc keeps it, and an empty one is dropped", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Text");
  await page.mouse.click(420, 320);
  await expect(page.locator(".nomi-sketch-editor")).toBeFocused();
  await page.keyboard.type("users");
  await page.keyboard.press("Enter");
  await tool(page, "Text");
  await page.mouse.click(820, 320);
  await page.keyboard.type("database");
  await page.keyboard.press("Escape");
  await tool(page, "Text");
  await page.mouse.click(620, 480);
  await page.keyboard.press("Escape");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "2");
  await expect(page.locator(".nomi-sketch-text")).toHaveText(["users", "database"]);
  const lines = focused(await nextPrompt(lesson, "two words"));
  expect(lines.filter((line) => / text /.test(line)).map((line) => /"(.*)"$/.exec(line)?.[1])).toEqual([
    "users",
    "database",
  ]);
});

test("stroke colour, width and style from the properties panel reach the shape and the tutor", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Ellipse");
  await page.getByRole("button", { name: "Red ink" }).click();
  await page.getByRole("button", { name: "Bold" }).click();
  await page.getByRole("button", { name: "Dashed line" }).click();
  await drag(page, [400, 300], [600, 420]);
  const outline = page.locator('.nomi-sketch-outlines g[data-kind="ellipse"] ellipse');
  await expect(outline).toHaveAttribute("stroke-width", "5");
  await expect(outline).toHaveAttribute("stroke-dasharray", /\d/);
  await expect(outline).toHaveAttribute("stroke", "var(--nomi-error)");
  await page.getByRole("button", { name: "Blue ink" }).click();
  await expect(outline).toHaveAttribute("stroke", "var(--nomi-link)");
  const lines = focused(await nextPrompt(lesson, "a red circle, now blue"));
  expect(lines.some((line) => /^s\d+ ellipse \[\d+,\d+,\d+,\d+\] blue$/.test(line))).toBe(true);
});

test("a sticky note with a click opens for typing and reaches the tutor as a note with its words", async ({
  page,
}) => {
  const lesson = await open(page);
  await page.getByRole("button", { name: "More tools" }).click();
  await page.getByRole("button", { name: "Sticky note" }).click();
  await page.mouse.click(500, 320);
  await expect(page.locator(".nomi-sketch-editor")).toBeFocused();
  await page.keyboard.type("short links");
  await page.keyboard.press("Enter");
  const lines = focused(await nextPrompt(lesson, "an idea"));
  expect(lines.some((line) => /^s\d+ note \[\d+,\d+,\d+,\d+\] black "short links"$/.test(line))).toBe(true);
});

test("a pen stroke is undone and redone on the slide itself, and the tutor sees it go and come back", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Draw");
  await scribble(page, 420, 300);
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
  const drawn = await nextPrompt(lesson, "a squiggle");
  expect(focused(drawn).some((line) => /^s\d+ pen \[\d+,\d+,\d+,\d+\] black$/.test(line))).toBe(true);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => runtimeInk(page)).toEqual([]);
  const gone = await nextPrompt(lesson, "never mind");
  expect(focused(gone).some((line) => / pen /.test(line))).toBe(false);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toBeDisabled();
});

test("the eraser takes away the person's shapes and pen strokes it touches, and Nomi's slide stays", async ({
  page,
}) => {
  const lesson = await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await tool(page, "Text");
  await page.mouse.click(760, 330);
  await page.keyboard.type("keep me");
  await page.keyboard.press("Enter");
  await tool(page, "Draw");
  await scribble(page, 420, 450);
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
  const before = await nextPrompt(lesson, "three things");
  const nomi = (await page.locator(".world iframe").count()) + (await page.locator(".slot-frame").count());
  expect(focused(before).filter((line) => / (rect|pen|text) /.test(line))).toHaveLength(3);
  await tool(page, "Eraser");
  await expect(page.locator(".viewport")).toHaveAttribute("data-drag", "erase");
  await drag(page, [460, 290], [460, 470]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await expect.poll(() => runtimeInk(page)).toEqual([]);
  await expect(page.getByRole("button", { name: "Eraser", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const after = await nextPrompt(lesson, "cleaned up");
  const lines = focused(after);
  expect(lines.filter((line) => / (rect|pen) /.test(line))).toEqual([]);
  expect(lines.some((line) => / text \[[^\]]+\] black "keep me"$/.test(line))).toBe(true);
  expect((await page.locator(".world iframe").count()) + (await page.locator(".slot-frame").count())).toBe(
    nomi,
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "3");
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
});
