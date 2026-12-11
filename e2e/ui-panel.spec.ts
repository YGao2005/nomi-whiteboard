import { expect, test, type Page } from "@playwright/test";

const SCALE = 2;
test.use({ deviceScaleFactor: SCALE, viewport: { width: 900, height: 500 } });

const open = async (page: Page, query: string) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  await page.goto(`/ui.html?${query}`);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
  return problems;
};

const FIXTURES = [
  ["beside", "testOpenBeside"],
  ["over", "testOpenOver"],
  ["closed", "testClosedOverShowsOnlyTheDrawing"],
  ["card", "testComposerAtItsMinimumHeight"],
  ["card4", "testComposerGrownToFourLines"],
] as const;

for (const [theme, mac] of [
  ["light", "desktop"],
  ["dark", "desktopDark"],
] as const) {
  for (const [fixture, name] of FIXTURES) {
    test(`panel fixture ${fixture} (${theme}) has the Mac snapshot size`, async ({ page }) => {
      const problems = await open(page, `fixture=${fixture}${theme === "dark" ? "&theme=dark" : ""}`);
      const frame = page.locator(".fx-frame");
      const box = await frame.boundingBox();
      const { readFileSync } = await import("node:fs");
      const png = readFileSync(`e2e/mac-reference/${name}.${mac}.png`);
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      expect(Math.round((box?.width ?? 0) * SCALE)).toBe(width);
      expect(Math.round((box?.height ?? 0) * SCALE)).toBe(height);
      await frame.screenshot({ path: `test-results/web-${fixture}.${theme}.png` });
      expect(problems).toEqual([]);
    });
  }
}

test("panel geometry equals the Mac metrics", async ({ page }) => {
  await open(page, "fixture=beside");
  const card = await page.locator(".nomi-side-panel-card").boundingBox();
  const header = await page.locator(".nomi-side-panel-header").boundingBox();
  const frame = await page.locator(".fx-frame").boundingBox();
  if (!card || !header || !frame) throw new Error("no boxes");
  expect(card.width).toBe(280 - 16);
  expect(card.x + card.width).toBe(frame.x + frame.width - 16 - 8);
  expect(card.y).toBe(frame.y + 16 + 8);
  expect(header.height).toBe(44);
  const close = await page.getByRole("button", { name: "Close" }).boundingBox();
  expect(close?.width).toBe(28);
  expect(close?.height).toBe(28);
  const corner = await page
    .locator(".nomi-side-panel-card")
    .evaluate((node) => getComputedStyle(node).borderRadius);
  expect(corner).toBe("16px");
});

test.describe("lesson shell", () => {
  test.use({ deviceScaleFactor: 1, viewport: { width: 1280, height: 800 } });

  test("the panel is titled Chat, floats over the board, scrolls, and marks the current line", async ({
    page,
  }) => {
    const problems = await open(page, "shell=transcript");
    const card = page.locator(".nomi-side-panel-card");
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    expect(box?.width).toBe(340 - 16);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(1280 - 8);
    await expect(page.locator(".nomi-side-panel-title")).toHaveText("Chat");
    await expect(page.locator(".nomi-panel-tab")).toHaveCount(0);
    await expect(page.locator(".nomi-transcript-line[data-current]")).toHaveCount(1);
    await expect(page.locator(".nomi-transcript-line[data-current]")).toContainText("watch the execute");
    await page.screenshot({ path: "test-results/web-shell-chat.png" });
    expect(problems).toEqual([]);
  });

  test("nothing moves when the panel opens, and Close and the toggle hide and show it", async ({ page }) => {
    await open(page, "shell=transcript");
    const row = page.locator(".nomi-shell-bottom");
    expect(await row.evaluate((node) => getComputedStyle(node).paddingRight)).toBe("16px");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "false");
    await expect(page.locator(".nomi-shell-toggle")).toBeVisible();
    expect(await row.evaluate((node) => getComputedStyle(node).paddingRight)).toBe("16px");
    await page.locator(".nomi-shell-toggle").click();
    await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
    await page.keyboard.press("Escape");
  });

  test("a sent line goes to the thread, Shift+Enter makes a new line, and the thread follows the newest line", async ({
    page,
  }) => {
    await open(page, "shell=transcript");
    const input = page.locator(".nomi-side-panel-composer .nomi-composer-input");
    await input.fill("first");
    await input.press("Shift+Enter");
    await input.pressSequentially("second");
    expect(await input.inputValue()).toBe("first\nsecond");
    await input.press("Enter");
    expect(await input.inputValue()).toBe("");
    await expect(page.locator(".nomi-transcript-line").last()).toContainText("first");
    const gap = await page
      .locator('.nomi-transcript[data-thread="transcript"]')
      .evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
    expect(gap).toBeLessThan(2);
  });
});

test.describe("replay page", () => {
  test.use({ deviceScaleFactor: 1, viewport: { width: 1280, height: 800 } });

  test("the replay page uses the shell: canvas full bleed, corner controls, panel on request", async ({
    page,
  }) => {
    const problems = await open(page, "");
    await page.goto("/?speed=8");
    await expect(page.locator("#app")).toHaveAttribute("data-slide", /[1-9]/, { timeout: 60_000 });
    const viewport = await page.locator(".viewport").boundingBox();
    expect(viewport).toMatchObject({ x: 0, y: 0, width: 1280, height: 800 });
    await expect(page.getByRole("button", { name: "Following Nomi" })).toBeVisible();
    await page.getByRole("button", { name: "Zoom out" }).click();
    await expect(page.getByRole("button", { name: "Free" })).toBeVisible();
    await page.getByRole("button", { name: "Open the transcript" }).click();
    await expect(page.locator(".nomi-side-panel-card")).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: "test-results/web-replay-shell.png" });
    expect(problems).toEqual([]);
  });
});

test.describe("lesson page chrome", () => {
  for (const [width, height] of [
    [1280, 800],
    [900, 600],
  ] as const) {
    test(`at ${width.toString()}x${height.toString()} the lesson bar opens the Chat panel between the bar and the card, with no composer, and nothing under it moves`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page, "dock=talking&tip=none&chrome=1");
      const boxes = () =>
        Promise.all(
          [".nomi-dock", ".nomi-toolbar", ".nomi-view-bar", ".nomi-lesson-bar"].map((selector) =>
            page.locator(selector).boundingBox(),
          ),
        );
      const before = await boxes();
      const bar = page.getByRole("toolbar", { name: "Lesson" });
      await expect(bar.getByRole("button")).toHaveCount(5);
      const chat = bar.getByRole("button", { name: "Chat", exact: true });
      await chat.click();
      await expect(chat).toHaveAttribute("aria-pressed", "true");
      const card = await page.locator(".nomi-side-panel-card").boundingBox();
      const [dock, toolbar, , lessonBar] = before;
      expect(Math.round(card?.y ?? 0)).toBe(Math.round((lessonBar?.y ?? 0) + (lessonBar?.height ?? 0) + 8));
      expect(Math.round((card?.y ?? 0) + (card?.height ?? 0))).toBe(Math.round((dock?.y ?? 0) - 8));
      await expect(page.locator(".nomi-side-panel-title")).toHaveText("Chat");
      await expect(page.locator(".nomi-side-panel-composer")).toHaveCount(0);
      expect(await boxes()).toEqual(before);
      expect((toolbar?.x ?? 0) + (toolbar?.width ?? 0)).toBeLessThanOrEqual((lessonBar?.x ?? 0) - 8);
      const menu = await page.locator(".nomi-shell-menu").boundingBox();
      expect(toolbar?.x ?? 0).toBeGreaterThanOrEqual((menu?.x ?? 0) + (menu?.width ?? 0) + 8);
      await page.keyboard.press("Escape");
      await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "false");
      await chat.click();
      await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
      await chat.click();
      await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "false");
    });
  }

  test("End asks first: Keep going closes the confirm, End ends; Esc closes the confirm", async ({
    page,
  }) => {
    await open(page, "dock=talking&tip=none&chrome=1");
    const end = page.getByRole("button", { name: "End lesson" });
    await end.click();
    const confirm = page.getByRole("alertdialog", { name: "End the lesson?" });
    await expect(confirm).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(confirm).toBeHidden();
    await end.click();
    await page.getByRole("button", { name: "Keep going" }).click();
    await expect(confirm).toBeHidden();
    await end.click();
    await page.getByRole("button", { name: "End", exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { __dockEvents: string[] }).__dockEvents)).toEqual(
      ["end"],
    );
  });

  test("the bar buttons follow the lesson: pause becomes Continue, mute turns captions off and says why", async ({
    page,
  }) => {
    await open(page, "dock=talking&tip=none&chrome=1");
    const bar = page.getByRole("toolbar", { name: "Lesson" });
    await expect(bar.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "true");
    await bar.getByRole("button", { name: "Pause" }).click();
    await bar.getByRole("button", { name: "Mute Nomi's voice" }).click();
    await page.evaluate(() => {
      (window as unknown as { __lessonBar: { set: (s: object) => void } }).__lessonBar.set({
        paused: true,
        voice: false,
      });
    });
    await expect(bar.getByRole("button", { name: "Continue" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Unmute Nomi's voice" })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Captions" })).toBeDisabled();
    await expect(bar.getByRole("button", { name: "Captions" })).toHaveAttribute(
      "data-tip",
      "Words show while Nomi is muted",
    );
    expect(await page.evaluate(() => (window as unknown as { __dockEvents: string[] }).__dockEvents)).toEqual(
      ["pause", "voice:false"],
    );
  });
});

test.describe("chat transcript", () => {
  const openChat = async (page: Page, size: [number, number], chat = "lesson", theme = "light") => {
    await page.setViewportSize({ width: size[0], height: size[1] });
    const problems = await open(
      page,
      `dock=talking&tip=none&chrome=1&face=full&look=idle&chat=${chat}${theme === "dark" ? "&theme=dark" : ""}`,
    );
    await page
      .getByRole("toolbar", { name: "Lesson" })
      .getByRole("button", { name: "Chat", exact: true })
      .click();
    return problems;
  };
  const gap = (page: Page) =>
    page
      .locator('.nomi-transcript[data-thread="transcript"]')
      .evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);

  for (const theme of ["light", "dark"]) {
    test(`your words sit in a visible bubble on the right and Nomi's words are plain on the left (${theme})`, async ({
      page,
    }) => {
      const problems = await openChat(page, [1280, 800], "lesson", theme);
      await page.waitForTimeout(400);
      const panel = await page.locator(".nomi-side-panel-card").boundingBox();
      const typed = page.locator('.nomi-transcript-line[data-kind="typed"] .nomi-transcript-bubble');
      await typed.scrollIntoViewIfNeeded();
      const bubble = await typed.boundingBox();
      if (!panel || !bubble) throw new Error("no boxes");
      expect(Math.round(bubble.x + bubble.width)).toBeGreaterThan(Math.round(panel.x + panel.width - 24));
      expect(bubble.x).toBeGreaterThan(panel.x + 40);
      const fill = await typed.evaluate((node) => getComputedStyle(node).backgroundColor);
      const ground = await page
        .locator(".nomi-side-panel-card")
        .evaluate((node) => getComputedStyle(node).backgroundColor);
      expect(fill).not.toBe(ground);
      expect(fill).not.toBe("rgba(0, 0, 0, 0)");
      const nomi = page.locator('.nomi-transcript-line[data-who="nomi"] .nomi-transcript-text').first();
      expect(await nomi.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
      await expect(page.locator('.nomi-transcript-line[data-kind="voice"] .nomi-transcript-via')).toHaveCount(
        1,
      );
      await expect(page.locator('.nomi-transcript-line[data-kind="choice"]')).toContainText("Your answer");
      await expect(
        page.locator('.nomi-transcript-line[data-kind="circle"] .nomi-transcript-chip'),
      ).toHaveText("the green add box");
      await expect(
        page.locator('.nomi-transcript-line[data-kind="drawing"] .nomi-transcript-ink path'),
      ).toHaveCount(2);
      await expect(page.locator('.nomi-transcript-line[data-kind="question"]').first()).toContainText(
        "Question",
      );
      await expect(page.locator('.nomi-transcript-line[data-kind="hint"]')).toContainText("Hint");
      await expect(page.locator(".nomi-transcript-cut")).toHaveText("Stopped");
      await expect(page.locator('.nomi-transcript-line[data-who="note"]')).toContainText(
        "Nomi could not answer.",
      );
      expect(problems).toEqual([]);
    });
  }

  test("each new slide starts with a row you can click, and it sends the board to that slide", async ({
    page,
  }) => {
    await openChat(page, [1280, 800]);
    const rows = page.locator(".nomi-transcript-slide");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1)).toContainText("Two boxes");
    await expect(rows.nth(1).locator("time")).toHaveText(/2:16/);
    await rows.nth(1).scrollIntoViewIfNeeded();
    await rows.nth(1).click();
    await page.locator('.nomi-transcript-line[data-kind="circle"] .nomi-transcript-chip').click();
    expect(await page.evaluate(() => (window as unknown as { __chatGo: string[] }).__chatGo)).toEqual([
      "t3s1",
      "t3s1:area",
    ]);
  });

  test("the chat follows new words, stops when you scroll up, and Jump to latest brings it back", async ({
    page,
  }) => {
    await openChat(page, [900, 600]);
    expect(await gap(page)).toBeLessThan(2);
    const jump = page.getByRole("button", { name: "Jump to latest" });
    await expect(jump).toHaveAttribute("data-shown", "false");
    await page.locator('.nomi-transcript[data-thread="transcript"]').evaluate((node) => {
      node.scrollTop = 0;
    });
    await expect(jump).toHaveAttribute("data-shown", "true");
    await page.evaluate(() => {
      const w = window as unknown as {
        __transcript: { set: (lines: object[]) => void };
        __chatLesson: object[];
      };
      w.__transcript.set([...w.__chatLesson, { id: "t11-0", who: "nomi", text: "One more line." }]);
    });
    expect(
      await page.locator('.nomi-transcript[data-thread="transcript"]').evaluate((node) => node.scrollTop),
    ).toBe(0);
    await expect(page.locator('.nomi-transcript-fresh[data-on="true"]')).toHaveCount(1);
    await jump.click();
    await expect.poll(() => gap(page)).toBeLessThan(2);
    await expect(jump).toHaveAttribute("data-shown", "false");
  });

  test("Nomi's live line is kept from screen readers until it is done, and the empty chat says what comes", async ({
    page,
  }) => {
    await openChat(page, [1280, 800], "live");
    const live = page.locator(".nomi-transcript-line[data-live]");
    await expect(live).toHaveAttribute("aria-hidden", "true");
    await expect(live).toHaveAttribute("aria-current", "true");
    await page.goto("/ui.html?dock=talking&tip=none&chrome=1&chat=empty");
    await page
      .getByRole("toolbar", { name: "Lesson" })
      .getByRole("button", { name: "Chat", exact: true })
      .click();
    await expect(page.locator('.nomi-transcript-list[data-empty="true"]')).toBeVisible();
  });

  test("copying a stretch of the chat copies the words, not the labels or times", async ({ page }) => {
    await openChat(page, [1280, 800]);
    const copied = await page.evaluate(() => {
      const list = document.querySelector(".nomi-transcript-list");
      if (!list) return "";
      const range = document.createRange();
      range.selectNodeContents(list);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return selection?.toString() ?? "";
    });
    expect(copied).toContain("Each step has to finish inside one beat.");
    expect(copied).toContain("wait, what's the red X?");
    expect(copied).not.toContain("Your answer");
    expect(copied).not.toContain("Stopped");
    expect(copied).not.toMatch(/\d:\d\d/);
  });
});
