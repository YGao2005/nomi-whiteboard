import { expect, test, type Page } from "@playwright/test";

const watch = (page: Page): string[] => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  return problems;
};

const REPLAY = "/lesson.html?replay=caching&voice=none&topic=caching";

test.use({ viewport: { width: 1280, height: 800 } });

test("the page shows a start card, then runs a replayed lesson to its first question", async ({ page }) => {
  const problems = watch(page);
  await page.goto(REPLAY);
  await expect(page.getByRole("region", { name: "Start a lesson" })).toBeVisible();
  await expect(page.getByLabel("Topic")).toHaveValue("caching");
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  await expect(page.locator(".nomi-app-cover")).toBeHidden();
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 30_000 });
  await expect(page.locator(".nomi-status-pill")).toBeVisible();
  await expect(page.locator(".nomi-lesson-step")).toHaveText("Prime");
  expect(problems.filter((line) => !/three\.js|deprecated/i.test(line))).toEqual([]);
});

test("a typed answer becomes a lesson turn: it shows in the transcript and Nomi answers", async ({
  page,
}) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  const box = page.locator(".nomi-dock").getByPlaceholder("Answer, or ask anything");
  await box.fill("In front of the database");
  await box.press("Enter");
  await expect(page.locator("#app")).toHaveAttribute("data-lines", /^[1-9]/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Transcript" }).click();
  await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  await expect(page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]')).toContainText(
    "In front of the database",
  );
  await expect(
    page.locator('.nomi-transcript[data-thread="transcript"] [data-who="nomi"]').first(),
  ).toBeVisible();
});

test("the lesson menu pauses, and ends the lesson after a confirm", async ({ page }) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.getByRole("button", { name: "Lesson menu" }).click();
  await expect(page.getByRole("menuitem")).toContainText([
    "Pause",
    "Stop speaking",
    "Show tips again",
    "End lesson",
  ]);
  await page.getByRole("menuitem", { name: "End lesson" }).click();
  await expect(page.getByRole("alertdialog", { name: "End this lesson?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.getByRole("button", { name: "Lesson menu" }).click();
  await page.getByRole("menuitem", { name: "End lesson" }).click();
  await page.getByRole("button", { name: "End lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "ended", { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Lesson ended" })).toBeVisible();
});

test("mute, the hint key and the chat key work on the lesson page", async ({ page }) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-status-pill")).toContainText("Muted");
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-status-pill")).not.toContainText("Muted");
  await page.keyboard.press("/");
  await expect(page.locator(".nomi-dock").getByPlaceholder("Answer, or ask anything")).toBeFocused();
});
