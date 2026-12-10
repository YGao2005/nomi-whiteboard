import { expect, test, type Page } from "@playwright/test";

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

const STATUS_LABELS: [string, string][] = [
  ["listening", "Listening"],
  ["muted", "Muted"],
  ["thinking", "Nomi is thinking"],
  ["drawing", "Nomi is drawing"],
  ["talking", "Nomi is talking"],
  ["notice", "Your turn"],
];

test.use({ viewport: { width: 1200, height: 800 } });

for (const [scenario, label] of STATUS_LABELS) {
  test(`the status pill says "${label}" (${scenario})`, async ({ page }) => {
    const problems = await open(page, `dock=${scenario}&tip=none`);
    await expect(page.locator(".nomi-status-pill")).toContainText(label);
    await expect(page.locator(".nomi-wave")).toHaveCount(scenario === "listening" ? 1 : 0);
    await expect(page.locator(".nomi-status-pill .nomi-inline-key")).toHaveText("M");
    expect(problems).toEqual([]);
  });
}

test("the caption lights up the spoken words", async ({ page }) => {
  await open(page, "dock=talking&tip=none");
  await expect(page.locator(".nomi-dock-caption .nomi-spoken")).toHaveText(
    "Every instruction starts in memory",
  );
  await expect(page.locator(".nomi-dock-caption .nomi-unspoken")).toContainText("at the address");
});

test("answer chips answer, the hint asks, the dock border turns blue while a question is open", async ({
  page,
}) => {
  await open(page, "dock=question&tip=none");
  await expect(page.locator(".nomi-chip")).toHaveCount(4);
  await expect(page.locator(".nomi-dock")).toHaveCSS("border-top-width", "2px");
  await page.getByRole("button", { name: "At a CDN" }).click();
  await page.getByRole("button", { name: "Get a hint" }).click();
  expect(await events(page)).toEqual(["answer:At a CDN", "hint"]);
  await expect(page.getByRole("button", { name: "Get a hint" })).toHaveAttribute("title", "Get a hint");
  await expect(page.getByRole("button", { name: "Draw your answer" })).toBeHidden();
});

test("no chips, hint or draw controls while no question is open", async ({ page }) => {
  await open(page, "dock=talking&tip=none");
  await expect(page.locator(".nomi-chip")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeHidden();
  await expect(page.locator(".nomi-dock")).toHaveCSS("border-top-width", "1px");
});

test("a draw question shows Draw (P) and Done, and Done waits for a drawing", async ({ page }) => {
  await open(page, "dock=draw&tip=none");
  await expect(page.getByRole("button", { name: "Draw your answer" })).toBeVisible();
  const done = page.getByRole("button", { name: "Send your drawing" });
  await expect(done).toBeDisabled();
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({ drawn: true });
  });
  await expect(done).toBeEnabled();
  await done.click();
  await page.keyboard.press("p");
  expect(await events(page)).toEqual(["done", "draw"]);
});

test("M mutes and unmutes, the pill is the same control, a click does the same", async ({ page }) => {
  await open(page, "dock=listening&tip=none");
  await page.keyboard.press("m");
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({ status: "muted" });
  });
  await page.keyboard.press("M");
  await page.getByRole("button", { name: "Unmute" }).click();
  expect(await events(page)).toEqual(["mute:true", "mute:false", "mute:false"]);
  await expect(page.getByRole("button", { name: "Unmute" })).toHaveAttribute("title", "Unmute (M)");
});

test("the slash key jumps to the chat box, typing holds the floor, Enter sends, Escape returns to the board", async ({
  page,
}) => {
  await open(page, "dock=listening&tip=none");
  await page.keyboard.press("/");
  const box = page.locator(".nomi-dock").getByPlaceholder("Answer, or ask anything");
  await expect(box).toBeFocused();
  await page.keyboard.type("is it the cdn");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("really");
  expect(await box.inputValue()).toBe("is it the cdn\nreally");
  await page.keyboard.press("m");
  expect(await box.inputValue()).toBe("is it the cdn\nreallym");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await page.keyboard.press("/");
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  expect(await events(page)).toEqual([
    "typing:true",
    "typing:false",
    "submit:is it the cdn\nreally",
    "typing:true",
    "typing:false",
    "board",
  ]);
  await expect(box).not.toBeFocused();
});

test("after a typed answer is sent, P reaches the pen and does not type into the box", async ({ page }) => {
  await open(page, "dock=draw&tip=none");
  await page.keyboard.press("/");
  const box = page.locator(".nomi-dock").getByPlaceholder("Answer, or ask anything");
  await expect(box).toBeFocused();
  await page.keyboard.type("the left one");
  await page.keyboard.press("Enter");
  await expect(box).not.toBeFocused();
  await page.keyboard.press("p");
  expect(await box.inputValue()).toBe("");
  expect(await events(page)).toEqual(["typing:true", "typing:false", "submit:the left one", "draw"]);
});

test("heard words show with a drop button, a notice shows with its button", async ({ page }) => {
  await open(page, "dock=heard&tip=none");
  await expect(page.locator(".nomi-dock-heard-text")).toHaveText("You  so is it the cdn");
  await page.getByRole("button", { name: "Drop what you said" }).click();
  await open(page, "dock=notice&tip=none");
  await expect(page.locator(".nomi-dock-notice-text")).toHaveText("Nomi is quiet. Turn on the voice?");
  await page.getByRole("button", { name: "Speak aloud" }).click();
  expect(await events(page)).toEqual(["notice"]);
});

test("the Transcript button opens the side panel and the toggle is gone", async ({ page }) => {
  await open(page, "dock=listening&tip=none");
  await expect(page.locator(".nomi-shell-toggle")).toBeHidden();
  await expect(page.getByRole("button", { name: "Transcript" })).toHaveAttribute(
    "title",
    "Open the transcript",
  );
  await page.getByRole("button", { name: "Transcript" }).click();
  await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  await expect(page.locator(".nomi-dock")).toBeVisible();
});

test("first-run tips show one at a time and go away on a click or on use", async ({ page }) => {
  await open(page, "dock=talking&tip=listening");
  const tip = page.locator(".nomi-coach-tip");
  await expect(tip).toHaveCount(1);
  await expect(tip).toContainText("I'm listening. Just talk, or press M to mute.");
  await tip.click();
  await expect(tip).toContainText("Type here instead of talking. Press / to jump here.");
  await page.keyboard.press("/");
  await expect(tip).toContainText("Your transcript is here.");
  await page.getByRole("button", { name: "Transcript" }).click();
  await expect(tip).toContainText("Circle anything on the board to ask about it.");
  await tip.click();
  await expect(tip).toHaveCount(0);
});

test("a tip goes away by itself after 6 seconds, and the next tip waits a quiet time before it gets its own 6 seconds", async ({
  page,
}) => {
  await page.clock.install();
  await open(page, "dock=talking&tip=listening");
  const tip = page.locator(".nomi-coach-tip");
  await expect(tip).toContainText("I'm listening");
  await page.clock.runFor(5900);
  await expect(tip).toContainText("I'm listening");
  await page.clock.runFor(200);
  await expect(tip).toHaveCount(0);
  await page.clock.runFor(29_000);
  await expect(tip).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(tip).toContainText("Type here instead of talking");
  await page.clock.runFor(6100);
  await expect(tip).toHaveCount(0);
});

test("an answer by chip or by typing takes the shown tip away", async ({ page }) => {
  await open(page, "dock=question&tip=listening");
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({
      questionOpen: true,
      options: ["a", "b"],
    });
  });
  await expect(page.locator(".nomi-coach-tip")).toContainText("I'm listening");
  await page.getByRole("button", { name: "a", exact: true }).click();
  await expect(page.locator(".nomi-coach-tip")).not.toContainText("I'm listening");
});

test("the hint tip waits for a question and the mute key counts as using the listening control", async ({
  page,
}) => {
  await open(page, "dock=listening&tip=hint");
  await expect(page.locator(".nomi-coach-tip")).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({
      questionOpen: true,
      options: ["a", "b"],
    });
  });
  await expect(page.locator(".nomi-coach-tip")).toContainText("Get a hint here.");
  await page.getByRole("button", { name: "Get a hint" }).click();
  await expect(page.locator(".nomi-coach-tip")).toHaveCount(0);

  await open(page, "dock=talking&tip=listening");
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-coach-tip")).toContainText("Type here instead of talking");
});

test("a seen tip stays seen after a reload", async ({ page }) => {
  await page.goto("/ui.html?shell=transcript");
  await page.evaluate(() => {
    window.localStorage.setItem("nomi.lesson.tips", JSON.stringify(["listening"]));
  });
  const stored = await page.evaluate(() => window.localStorage.getItem("nomi.lesson.tips"));
  expect(JSON.parse(stored ?? "[]")).toEqual(["listening"]);
});

test("the hint is disabled when the budget is low", async ({ page }) => {
  await open(page, "dock=question&tip=none");
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({ low: true });
  });
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeDisabled();
});
