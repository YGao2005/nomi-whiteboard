import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1200, height: 800 } });

const open = async (page: Page, query: string) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  await page.goto(`/ui.html?${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
  return problems;
};

const events = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __dockEvents: string[] }).__dockEvents.slice());

test("the timeline is absent until the lesson has a tape", async ({ page }) => {
  await open(page, "dock=talking&tip=none");
  await expect(page.locator(".nomi-timeline")).toBeHidden();
});

test("live tape: three chapters, two asks; no play button, no Back to live, no slide counter", async ({
  page,
}) => {
  const problems = await open(page, "dock=talking&tip=none&timeline=live");
  await expect(page.locator(".nomi-track-bar")).toHaveCount(3);
  await expect(page.locator(".nomi-track-ask")).toHaveCount(2);
  await expect(page.locator(".nomi-track-ahead")).toHaveCount(1);
  await expect(page.locator(".nomi-track-live")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
  await expect(page.getByRole("button", { name: /^(Back to live|Pause|Play)$/ })).toHaveCount(0);
  await expect(page.locator(".nomi-timeline").getByText(/Slide \d of \d/)).toHaveCount(0);
  await expect(page.locator(".nomi-timeline [data-icon='replaySentence']")).toHaveCount(1);
  await expect(page.getByRole("slider", { name: "Lesson timeline" })).toHaveAttribute(
    "aria-valuetext",
    "Slide 3 of 3",
  );
  expect(problems).toEqual([]);
});

test("behind the live edge: red dot, and one Back to Nomi pill (B) above the card", async ({ page }) => {
  await open(page, "dock=listening&tip=none&timeline=behind");
  await expect(page.locator(".nomi-track-live")).toHaveCount(1);
  const pill = page.getByRole("button", { name: "Back to Nomi" });
  await expect(pill).toBeVisible();
  const card = await page.locator(".nomi-dock").boundingBox();
  const box = await pill.boundingBox();
  expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) - ((card?.y ?? 0) - 8))).toBeLessThanOrEqual(1);
  expect(Math.round((box?.x ?? 0) + (box?.width ?? 0) / 2)).toBe(
    Math.round((card?.x ?? 0) + (card?.width ?? 0) / 2),
  );
  await pill.click();
  await page.keyboard.press("b");
  expect(await events(page)).toEqual(["live", "live"]);
});

test("play, back one sentence, arrow keys and the speed menu", async ({ page }) => {
  await open(page, "dock=talking&tip=none&timeline=live");
  await page.getByRole("button", { name: "Back one sentence" }).click();
  await page.getByRole("slider", { name: "Lesson timeline" }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Speed" }).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(5);
  await expect(page.getByRole("menuitemradio", { name: "1×" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "1.5×" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  expect(await events(page)).toEqual(["back", "back", "forward", "speed:1.5"]);
});

test("a click on the track scrubs to that sentence and releases, hovering shows the sentence and the time", async ({
  page,
}) => {
  await open(page, "dock=talking&tip=none&timeline=live");
  const track = page.getByRole("slider", { name: "Lesson timeline" });
  const box = await track.boundingBox();
  if (!box) throw new Error("no track");
  await page.mouse.move(box.x + box.width * 0.5, box.y + 10);
  await expect(page.locator(".nomi-track-tip")).toBeVisible();
  await expect(page.locator(".nomi-track-tip-time")).toHaveText(/^\d:\d\d$/);
  await expect(page.locator(".nomi-track-tip-text")).not.toHaveText("");
  await page.mouse.down();
  await page.mouse.up();
  const seen = await events(page);
  expect(seen.some((line) => line.startsWith("peek:"))).toBe(true);
  expect(seen.some((line) => /^scrub:\d\.\d+$/.test(line))).toBe(true);
  expect(seen).toContain("release");
  await page.mouse.move(box.x + box.width * 0.5, box.y - 100);
  await expect(page.locator(".nomi-track-tip")).toBeHidden();
});

test("a release past the last sentence goes back to live", async ({ page }) => {
  await open(page, "dock=talking&tip=none&timeline=live");
  const track = page.getByRole("slider", { name: "Lesson timeline" });
  const box = await track.boundingBox();
  if (!box) throw new Error("no track");
  await page.mouse.move(box.x + 20, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + 10);
  await page.mouse.up();
  const seen = await events(page);
  expect(seen).toContain("live");
});
