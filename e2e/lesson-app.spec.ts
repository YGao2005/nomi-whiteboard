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
  await expect(page.locator(".nomi-dock-mic")).toBeVisible();
  await expect(page.locator(".nomi-lesson-step")).toHaveText("Prime");
  expect(problems.filter((line) => !/three\.js|deprecated/i.test(line))).toEqual([]);
});

test("a tip leaves after 6 seconds and stays away for the quiet time", async ({ page }) => {
  await page.goto(`${REPLAY}&autostart=1`);
  const tip = page.locator(".nomi-coach-tip");
  await expect(tip).toBeVisible({ timeout: 60_000 });
  await expect(tip).toBeHidden({ timeout: 8_000 });
  await page.waitForTimeout(1500);
  await expect(tip).toHaveCount(0);
});

test("a typed answer becomes a lesson turn: it shows in the transcript and Nomi answers", async ({
  page,
}) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  const box = page.locator(".nomi-dock").getByPlaceholder("Type your answer…");
  await box.fill("In front of the database");
  await box.press("Enter");
  await expect(page.locator("#app")).toHaveAttribute("data-lines", /^[1-9]/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  await expect(page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]')).toContainText(
    "In front of the database",
  );
  await expect(
    page.locator('.nomi-transcript[data-thread="transcript"] [data-who="nomi"]').first(),
  ).toBeVisible();
});

test("the lesson bar pauses and continues, mutes Nomi's voice, opens the chat, and ends the lesson after a confirm", async ({
  page,
}) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  const bar = page.getByRole("toolbar", { name: "Lesson" });
  await expect(bar.getByRole("button")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Lesson menu" })).toHaveCount(0);
  await expect(page.locator(".nomi-dock-caption")).toBeVisible();
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-lane", /paused|stopped/);
  await bar.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#app")).not.toHaveAttribute("data-lane", /paused|stopped/);
  await bar.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  await expect(page.getByRole("region", { name: "Chat" }).getByRole("heading")).toHaveText("Chat");
  await expect(page.locator(".nomi-side-panel-composer")).toHaveCount(0);
  await bar.getByRole("button", { name: "End lesson" }).click();
  await expect(page.getByRole("alertdialog", { name: "End the lesson?" })).toBeVisible();
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
  await bar.getByRole("button", { name: "End lesson" }).click();
  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "ended", { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Lesson ended" })).toBeVisible();
});

test("mute, the hint key and the chat key work on the lesson page", async ({ page }) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "muted");
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-dock-mic")).not.toHaveAttribute("data-state", "muted");
  await page.keyboard.press("/");
  await expect(page.locator(".nomi-dock").getByPlaceholder("Type your answer…")).toBeFocused();
});

test("the board draws in step, the slide clears the dock, and the next slide piles up to the right with the first kept as a picture", async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto("/lesson.html?replay=caching-draw&voice=none&autostart=1");
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await expect(page.locator(".slot-label")).toHaveText(["1. Guess"]);
  await expect
    .poll(async () => (await page.locator(".viewport").getAttribute("data-zoom")) ?? "1")
    .not.toBe("1.000");
  await page.waitForTimeout(800);
  const frame = await page.locator(".viewport iframe").boundingBox();
  const dock = await page.locator(".nomi-dock").boundingBox();
  if (!frame || !dock) throw new Error("no boxes");
  expect(frame.y + frame.height).toBeLessThanOrEqual(dock.y + 1);
  const answers = ["Next to the reader", "The data changes", "Put a cache in front of the database"];
  const deadline = Date.now() + 90_000;
  for (let round = 0; Date.now() < deadline && (await page.locator(".slot-label").count()) < 2; round++) {
    const open = await page.evaluate(() => {
      const ctl = (
        window as unknown as { __app: { controller: { state: { questionOpen: boolean; lane: string } } } }
      ).__app.controller;
      return ctl.state.questionOpen && ctl.state.lane === "waiting";
    });
    if (open) {
      await page.evaluate(
        (text) => {
          (
            window as unknown as { __app: { controller: { answer: (t: string) => void } } }
          ).__app.controller.answer(text);
        },
        answers[round % answers.length] ?? "",
      );
    }
    await page.waitForTimeout(1000);
  }
  await expect(page.locator(".slot-label")).toHaveCount(2);
  await expect(page.locator(".slot-picture")).toHaveCount(1, { timeout: 30_000 });
  const labels = await page
    .locator(".slot-label")
    .evaluateAll((nodes) => nodes.map((node) => Number.parseFloat((node as HTMLElement).style.left)));
  expect(labels[1]).toBeGreaterThan(labels[0] ?? 0);
  expect(problems.filter((line) => !/three\.js|deprecated/i.test(line))).toEqual([]);
});

test("a plain mouse drag pans the board and drops Following, and the board has a dot grid", async ({
  page,
}) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await expect(page.locator(".viewport")).toHaveClass(/nomi-grid/);
  await page.waitForTimeout(800);
  const before = await page.locator(".viewport").getAttribute("data-x");
  await page.mouse.move(600, 250);
  await page.mouse.down();
  await page.mouse.move(500, 220, { steps: 5 });
  await page.mouse.up();
  const after = await page.locator(".viewport").getAttribute("data-x");
  expect(Number(after)).toBeLessThan(Number(before) - 50);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Following Nomi" })).toHaveCount(0);
  await page.keyboard.press("b");
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__app.controller.state.following)).toBe(true);
});

declare global {
  interface Window {
    __app: {
      call: { phase: string } | null;
      marks: () => { name: string }[];
      controller: { state: { questionOpen: boolean; lane: string; following: boolean } };
    };
  }
}

test("with no invite the page opens on the start screen", async ({ page }) => {
  await page.goto("/lesson.html");
  await expect(page.getByRole("button", { name: "Start the lesson" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Start a lesson" })).toHaveCount(0);
});

test("after the start screen hands off an invite and a topic, the lesson card shows that topic", async ({
  page,
}) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.start", JSON.stringify({ mode: "invite", topic: "How tides work" }));
    sessionStorage.setItem("nomi.invite", "test-code-0000000000");
  });
  await page.goto("/lesson.html?voice=none");
  await expect(page.getByLabel("Topic")).toHaveValue("How tides work");
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeEnabled();
});

test("a hand-off with own keys shows the topic and a lesson you can start", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.start", JSON.stringify({ mode: "keys", topic: "How tides work" }));
    localStorage.setItem("nomi.key.anthropic", "sk-ant-test");
    localStorage.setItem("nomi.key.tavus", "tavus-test");
  });
  await page.goto("/lesson.html?voice=none");
  await expect(page.getByLabel("Topic")).toHaveValue("How tides work");
  await expect(page.locator(".nomi-app-notice")).toBeHidden();
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeEnabled();
});

test("model failures are told in plain words", async () => {
  const { describeModelFailure } = await import("../src/app/failure");
  expect(describeModelFailure("HTTP 401: unauthorized", false)).toContain("invite code is not valid");
  expect(describeModelFailure("HTTP 429: rate_limited", true)).toContain("used today's lessons");
  expect(describeModelFailure("HTTP 502: provider_error", false)).toContain("not available");
  expect(describeModelFailure("HTTP 403: demo_off", false)).toContain("switched off");
  expect(describeModelFailure("Failed to fetch", false)).toContain("lost its connection");
});

test("a gateway failure shows a plain-words toast and the page does not break", async ({ page }) => {
  await page.route("https://gw.test/demo/**", async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({
      status: 502,
      headers: cors,
      contentType: "application/json",
      body: '{"error":"provider_error"}',
    });
  });
  await page.goto(
    "/lesson.html?gw=https%3A%2F%2Fgw.test%2Fdemo&voice=none&autostart=1#code=test-code-0000000000",
  );
  await expect(page.locator(".nomi-app-toast")).toContainText("not available right now", { timeout: 60_000 });
});

test("a pen answer: Draw turns the pen on, a mouse stroke lands on the slide, Done sends it as the answer", async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto("/lesson.html?replay=caching-draw&voice=none&autostart=1");
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  const answers = ["Next to the reader", "The data changes", "Put a cache in front of the database"];
  const deadline = Date.now() + 120_000;
  for (let round = 0; Date.now() < deadline; round++) {
    const state = await page.evaluate(() => {
      const ctl = window.__app.controller as unknown as {
        state: { drawQuestion: boolean; questionOpen: boolean; lane: string };
      };
      return { draw: ctl.state.drawQuestion, open: ctl.state.questionOpen && ctl.state.lane === "waiting" };
    });
    if (state.draw) break;
    if (state.open) {
      await page.evaluate(
        (text) => {
          (window.__app.controller as unknown as { answer: (t: string) => void }).answer(text);
        },
        answers[round % answers.length] ?? "",
      );
    }
    await page.waitForTimeout(1000);
  }
  const draw = page.getByRole("button", { name: "Draw your answer" });
  await expect(draw).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Send your drawing" })).toBeDisabled();
  await page.waitForTimeout(1500);
  await draw.click();
  await expect(draw).toHaveAttribute("aria-pressed", "true");
  const frame = await page.locator(".viewport iframe").last().boundingBox();
  if (!frame) throw new Error("no board");
  await page.mouse.move(frame.x + frame.width * 0.3, frame.y + frame.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(frame.x + frame.width * 0.5, frame.y + frame.height * 0.4, { steps: 8 });
  await page.mouse.move(frame.x + frame.width * 0.7, frame.y + frame.height * 0.6, { steps: 8 });
  await page.mouse.up();
  const done = page.getByRole("button", { name: "Send your drawing" });
  await expect(done).toBeEnabled();
  await expect(page.locator(".viewport")).toHaveAttribute("data-drag", "pen");
  await done.click();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const drawn = page.locator('[data-thread="transcript"] [data-who="person"]').last();
  await expect(drawn).toHaveAttribute("data-kind", "drawing", { timeout: 15_000 });
  await expect(drawn).toContainText("Your drawing");
  await expect(drawn.locator(".nomi-transcript-ink path")).toHaveCount(1);
  await expect(draw).toBeHidden();
  await expect(page.locator(".viewport")).toHaveAttribute("data-drag", "pan");
  expect(problems.filter((line) => !/three\.js|deprecated/i.test(line))).toEqual([]);
});

test("a demo invite at its daily limit is told plainly, with no Upgrade button", async ({ page }) => {
  await page.route("https://gw.test/demo/**", async (route) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({
      status: 429,
      headers: cors,
      contentType: "application/json",
      body: '{"error":"rate_limited","limit":"daily_limit"}',
    });
  });
  await page.goto(
    "/lesson.html?gw=https%3A%2F%2Fgw.test%2Fdemo&voice=none&autostart=1#code=test-code-0000000000",
  );
  const notice = page.locator(".nomi-dock-notice");
  await expect(notice).toContainText("Your invite has used today's lessons. You can start again at", {
    timeout: 60_000,
  });
  await expect(page.locator(".nomi-app-toast")).toContainText("ask the person who sent your invite");
  await expect(notice.getByRole("button")).toBeHidden();
  await expect(page.getByRole("button", { name: "Upgrade" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/b25-after.png" });
});

test("in a real lesson the nudge shows when Nomi stops, and a press sends the stuck event so Nomi explains again", async ({
  page,
}) => {
  await page.goto(`${REPLAY}&autostart=1`);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  const nudge = page.getByRole("button", { name: "Lost? Explain it again" });
  await expect(nudge).toBeVisible({ timeout: 30_000 });
  await nudge.click();
  await expect(nudge).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.__app.marks().some((m) => m.name === "lost")))
    .toBe(true);
  await expect(page.locator("#app")).toHaveAttribute("data-lane", /writing|thinking/, { timeout: 15_000 });
  await expect(page.locator(".nomi-dock-caption")).not.toContainText("Guess first", { timeout: 15_000 });
});
