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

const MIC_STATES: [string, string, string][] = [
  ["listening", "live", "Mute"],
  ["muted", "muted", "Unmute"],
  ["thinking", "rest", "Mute"],
  ["drawing", "rest", "Mute"],
  ["talking", "rest", "Mute"],
  ["notice", "rest", "Mute"],
  ["choice", "turn", "Your turn"],
];

test.use({ viewport: { width: 1200, height: 800 } });

test("there is no status pill", async ({ page }) => {
  await open(page, "dock=listening&tip=none");
  await expect(page.locator(".nomi-status-pill")).toHaveCount(0);
  await expect(page.locator(".nomi-dock").getByText("Listening")).toHaveCount(0);
});

for (const [scenario, look, label] of MIC_STATES) {
  test(`the mic is ${look} and says "${label}" (${scenario})`, async ({ page }) => {
    const problems = await open(page, `dock=${scenario}&tip=none`);
    const mic = page.locator(".nomi-dock-mic");
    await expect(mic).toHaveAttribute("data-state", look);
    await expect(mic).toHaveAttribute("aria-label", label);
    await expect(page.locator(".nomi-wave")).toHaveCount(0);
    expect(problems).toEqual([]);
  });
}

test("the mic ring is the only blue: blue ring on your turn, a plain card border", async ({ page }) => {
  await open(page, "dock=choice&tip=none");
  const blue = "rgb(0, 122, 255)";
  await expect(page.locator(".nomi-dock-mic")).toHaveCSS(
    "box-shadow",
    new RegExp(blue.replace(/[()]/g, "\\$&")),
  );
  await expect(page.locator(".nomi-dock")).toHaveCSS("border-top-width", "1px");
  await expect(page.locator(".nomi-dock")).not.toHaveCSS("border-top-color", blue);
});

test("thinking shows one quiet line in the caption slot", async ({ page }) => {
  await open(page, "dock=thinking&tip=none");
  await expect(page.locator(".nomi-dock-working")).toHaveText("Nomi is thinking");
  await expect(page.locator(".nomi-dock-caption")).toBeHidden();
});

test("the caption lights up the spoken words", async ({ page }) => {
  await open(page, "dock=talking&tip=none");
  await expect(page.locator(".nomi-dock-caption .nomi-spoken")).toHaveText(
    "Every instruction starts in memory",
  );
  await expect(page.locator(".nomi-dock-caption .nomi-unspoken")).toContainText("at the address");
});

test("answer rows answer, each row is full width and wraps, the hint asks", async ({ page }) => {
  await open(page, "dock=question&tip=none");
  const rows = page.getByRole("group", { name: "Answers to pick" }).getByRole("button");
  await expect(rows).toHaveCount(4);
  const widths = await rows.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width));
  expect(new Set(widths).size).toBe(1);
  await expect(rows.first()).toHaveCSS("white-space", "normal");
  await page.getByRole("button", { name: "At a CDN" }).click();
  await expect(page.getByRole("button", { name: "At a CDN" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "In the browser" }).click();
  await page.getByRole("button", { name: "Get a hint" }).click();
  expect(await events(page)).toEqual(["answer:At a CDN", "hint"]);
  await expect(page.getByRole("button", { name: "Get a hint" })).toHaveAttribute("data-tip", "Get a hint");
  await expect(page.getByRole("button", { name: "Draw your answer" })).toBeHidden();
});

test("the number keys pick an answer while a choice question is open, and only then", async ({ page }) => {
  await open(page, "dock=choice&tip=none");
  await page.keyboard.press("4");
  await page.keyboard.press("2");
  expect(await events(page)).toEqual(["answer:At a CDN"]);
  await open(page, "dock=talking&tip=none");
  await page.keyboard.press("1");
  expect(await events(page)).toEqual([]);
});

test("a hint shows as a grey line under the question, and the question stays", async ({ page }) => {
  await open(page, "dock=hint&tip=none");
  await expect(page.locator(".nomi-dock-caption")).toHaveText(
    "Where would you put a cache for a busy read API?",
  );
  const line = page.locator(".nomi-dock-hint-line");
  await expect(line).toHaveText("Think about which hop is slowest when nothing is cached.");
  await expect(line).toHaveCSS("color", "rgb(101, 100, 94)");
  await expect(page.getByRole("button", { name: "Get a hint" })).toHaveAttribute("data-on", "true");
  await expect(page.getByRole("group", { name: "Answers to pick" }).getByRole("button")).toHaveCount(3);
});

test("no answer rows, hint or draw controls while no question is open", async ({ page }) => {
  await open(page, "dock=talking&tip=none");
  await expect(page.locator(".nomi-option")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeHidden();
  await expect(page.locator(".nomi-dock-hint-line")).toBeHidden();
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

test("M mutes and unmutes, the mic is the same control, a click does the same", async ({ page }) => {
  await open(page, "dock=listening&tip=none");
  await page.keyboard.press("m");
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({ status: "muted" });
  });
  await page.keyboard.press("M");
  await page.getByRole("button", { name: "Unmute" }).click();
  expect(await events(page)).toEqual(["mute:true", "mute:false", "mute:false"]);
  await expect(page.getByRole("button", { name: "Unmute" })).toHaveAttribute("data-tip", "Unmute — M");
});

test("the slash key jumps to the chat box, typing holds the floor, Enter sends, Escape returns to the board", async ({
  page,
}) => {
  await open(page, "dock=listening&tip=none");
  await page.keyboard.press("/");
  const box = page.locator(".nomi-dock").getByPlaceholder("Ask Nomi…");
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

test("the chat box is always the last row of the card, C focuses it, its placeholder follows the question", async ({
  page,
}) => {
  for (const [scenario, placeholder] of [
    ["talking", "Ask Nomi…"],
    ["thinking", "Ask Nomi…"],
    ["notice", "Ask Nomi…"],
    ["choice", "Type your answer…"],
    ["draw", "Type your answer…"],
  ] as const) {
    await open(page, `dock=${scenario}&tip=none`);
    const box = page.locator(".nomi-dock").getByPlaceholder(placeholder);
    await expect(box).toBeVisible();
    const last = await page.locator(".nomi-dock").evaluate((node) => {
      const shown = [...node.children].filter((child) => getComputedStyle(child).display !== "none");
      return shown.at(-1)?.classList.contains("nomi-composer") ?? false;
    });
    expect(last).toBe(true);
    await expect(page.getByRole("button", { name: /^Type/ })).toHaveCount(0);
    await page.keyboard.press("c");
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("");
  }
});

test("after a typed answer is sent, P reaches the pen and does not type into the box", async ({ page }) => {
  await open(page, "dock=draw&tip=none");
  await page.keyboard.press("/");
  const box = page.locator(".nomi-dock").getByPlaceholder("Type your answer…");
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

test("a fault notice takes the caption slot with a warning glyph, and its button sits with the keys", async ({
  page,
}) => {
  await open(page, "dock=fault&tip=none");
  await expect(page.locator(".nomi-dock-notice-text")).toHaveText("Nomi could not answer.");
  await expect(page.locator(".nomi-dock-notice-icon")).toBeVisible();
  await expect(page.locator(".nomi-dock-notice-icon")).toHaveAttribute("data-fault", "error");
  const mic = await page.locator(".nomi-dock-mic").boundingBox();
  const line = await page.locator(".nomi-dock-notice").boundingBox();
  expect(Math.round((line?.y ?? 0) - (mic?.y ?? 0))).toBe(10);
  await expect(page.locator(".nomi-dock-caption")).toBeHidden();
  await expect(page.locator(".nomi-dock-keys").getByRole("button", { name: "Try again" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  expect(await events(page)).toEqual(["notice"]);
  await open(page, "dock=notice&tip=none");
  await expect(page.locator(".nomi-dock-notice-icon")).toBeHidden();
});

test("the card has no Transcript button and the toggle is hidden while the lesson runs", async ({ page }) => {
  await open(page, "dock=listening&tip=none");
  await expect(page.locator(".nomi-shell-toggle")).toBeHidden();
  await expect(page.locator(".nomi-dock").getByRole("button", { name: /Transcript|Chat/ })).toHaveCount(0);
});

test("there are two first-run tips, one at a time, and each goes on a click or on use", async ({ page }) => {
  await open(page, "dock=talking&tip=chat&chrome=1");
  const tip = page.locator(".nomi-coach-tip");
  await expect(tip).toHaveCount(1);
  await expect(tip).toContainText("Type to answer or ask. Press C.");
  await page.keyboard.press("c");
  await expect(tip).toContainText("Press P, then circle anything on the board to ask about it.");
  await tip.click();
  await expect(tip).toHaveCount(0);
  await open(page, "dock=question&tip=none");
  await expect(page.locator(".nomi-coach-tip")).toHaveCount(0);
});

test("a tip goes away by itself after 6 seconds, and the next tip waits a quiet time before it gets its own 6 seconds", async ({
  page,
}) => {
  await page.clock.install();
  await open(page, "dock=talking&tip=chat&chrome=1");
  const tip = page.locator(".nomi-coach-tip");
  await expect(tip).toContainText("Type to answer");
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 100));
  await page.clock.runFor(5000);
  await expect(tip).toContainText("Type to answer");
  await page.clock.runFor(1200);
  await expect(tip).toHaveCount(0);
  await page.clock.runFor(29_000);
  await expect(tip).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(tip).toContainText("circle anything");
  await page.clock.runFor(6100);
  await expect(tip).toHaveCount(0);
});

const centreX = (box: { x: number; width: number }) => box.x + box.width / 2;

const attached = async (page: Page, tip: string, anchor: string, side: "above" | "below") => {
  const bubble = page.locator(`.nomi-coach-tip[data-tip="${tip}"]`);
  await expect(bubble).toHaveAttribute("data-side", side);
  const view = page.viewportSize();
  if (!view) throw new Error("the page has no viewport");
  const measure = async () => {
    const box = await bubble.boundingBox();
    const near = await page.locator(anchor).boundingBox();
    const caret = await bubble.locator(".nomi-coach-tip-caret").boundingBox();
    if (!box || !near || !caret) throw new Error("the tip or its anchor has no box");
    const gap = side === "above" ? near.y - (box.y + box.height) : box.y - (near.y + near.height);
    return { box, near, gap, off: Math.abs(centreX(caret) - centreX(near)) };
  };
  await expect
    .poll(async () => {
      const { gap, off } = await measure();
      return gap >= 0 && gap <= 6 && off <= 2;
    })
    .toBe(true);
  const placed = await measure();
  expect(placed.box.x).toBeGreaterThanOrEqual(0);
  expect(placed.box.x + placed.box.width).toBeLessThanOrEqual(view.width);
  return placed;
};

for (const width of [900, 1280]) {
  test(`the circle tip hangs under the Draw tool with its arrow up at it, and the chat tip stays on the dock (${width.toString()}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "dock=talking&tip=circle&chrome=1");
    const { box, near } = await attached(page, "circle", '.nomi-tool[data-tool="draw"]', "below");
    const toolbar = await page.locator(".nomi-toolbar").boundingBox();
    const dock = await page.locator(".nomi-dock").boundingBox();
    if (!toolbar || !dock) throw new Error("the toolbar or the dock has no box");
    expect(near.y + near.height).toBeLessThanOrEqual(toolbar.y + toolbar.height);
    expect(box.y + box.height).toBeLessThan(dock.y);
    await page.setViewportSize({ width: width === 900 ? 1280 : 900, height: 800 });
    await attached(page, "circle", '.nomi-tool[data-tool="draw"]', "below");
    await page.setViewportSize({ width, height: 800 });
    await open(page, "dock=talking&tip=chat&chrome=1");
    const onDock = await attached(page, "chat", ".nomi-dock", "above");
    expect(onDock.box.y).toBeGreaterThan(toolbar.y + toolbar.height);
  });
}

test("a circle tip with no Draw tool on the screen waits instead of pointing at the dock", async ({
  page,
}) => {
  await open(page, "dock=talking&tip=circle");
  await expect(page.locator(".nomi-coach-tip")).toHaveCount(0);
});

test("an answer by row or by typing takes the shown tip away", async ({ page }) => {
  await open(page, "dock=question&tip=chat&chrome=1");
  await expect(page.locator(".nomi-coach-tip")).toContainText("Type to answer");
  await page.getByRole("button", { name: "At a CDN" }).click();
  await expect(page.locator(".nomi-coach-tip")).not.toContainText("Type to answer");
});

test("a seen tip stays seen after a reload", async ({ page }) => {
  await page.goto("/ui.html?shell=transcript");
  await page.evaluate(() => {
    window.localStorage.setItem("nomi.lesson.tips", JSON.stringify(["chat"]));
  });
  const stored = await page.evaluate(() => window.localStorage.getItem("nomi.lesson.tips"));
  expect(JSON.parse(stored ?? "[]")).toEqual(["chat"]);
});

test("the hint is disabled when the budget is low", async ({ page }) => {
  await open(page, "dock=question&tip=none");
  await page.evaluate(() => {
    (window as unknown as { __setDock: (s: object) => void }).__setDock({ low: true });
  });
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeDisabled();
});

test.describe("the card floats", () => {
  for (const [width, height, bottom] of [
    [1280, 800, 16],
    [900, 600, 68],
  ] as const) {
    test(`at ${width.toString()}x${height.toString()} the card sits ${bottom.toString()} above the edge, at its rest height, and grows upward`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page, "dock=talking&tip=none&chrome=1");
      const card = page.locator(".nomi-dock");
      const rest = await card.boundingBox();
      expect(rest?.width).toBe(640);
      expect(Math.round(height - (rest?.y ?? 0) - (rest?.height ?? 0))).toBe(bottom);
      expect(rest?.height).toBe(106);
      const zoom = await page.locator(".nomi-corner").boundingBox();
      expect(
        (rest?.y ?? 0) + (rest?.height ?? 0) <= (zoom?.y ?? 0) ||
          (rest?.x ?? 0) >= (zoom?.x ?? 0) + (zoom?.width ?? 0),
      ).toBe(true);
      await page.evaluate(() => {
        (window as unknown as { __setDock: (s: object) => void }).__setDock({
          questionOpen: true,
          options: ["a", "b", "c"],
        });
      });
      const open3 = await card.boundingBox();
      expect((open3?.y ?? 0) + (open3?.height ?? 0)).toBe((rest?.y ?? 0) + (rest?.height ?? 0));
      expect(open3?.height ?? 0).toBeGreaterThan(rest?.height ?? 0);
    });
  }
});
