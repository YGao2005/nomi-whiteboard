import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { frame } from "./support/sse";
import { Learner, browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const reply = readFileSync("packages/lesson-wasm/test/fixtures/tags/levers/question.html", "utf8").replace(
  /<ask format="type">[\s\S]*?<\/ask>/,
  '<ask format="choice">At four dollars, what would help sellers sell the rest?<option>Lower the price</option><option>Raise the price</option><option>Wait</option></ask>',
);

const resetAt = new Date(Date.now() + 3 * 3600_000);
const resetClock = resetAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const refuse = (body: Record<string, unknown>, headers: Record<string, string> = {}) => ({
  status: 429,
  contentType: "application/json",
  headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "retry-after", ...headers },
  body: JSON.stringify({ error: "rate_limited", ...body }),
});

const lessonThenRefusal = async (
  page: import("@playwright/test").Page,
  refusal: ReturnType<typeof refuse>,
) => {
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  let calls = 0;
  await page.route("**/demo/ai/chat", (route) => {
    calls += 1;
    if (calls === 1) {
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
        body: frame(reply),
      });
    }
    return route.fulfill(refusal);
  });
  const learner = new Learner(page);
  await learner.start("lesson.html?voice=none&topic=prices&gw=https://gateway.invalid/demo");
  await learner.waitQuestion();
  await learner.chip("Lower the price");
  return learner;
};

const endLesson = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: "Lesson menu" }).click();
  await page.getByRole("menuitem", { name: "End lesson" }).click();
  await page.getByRole("button", { name: "End lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "ended", { timeout: 15_000 });
};

test("a daily limit mid-lesson keeps the board and transcript and tells the reset time", async ({ page }) => {
  await lessonThenRefusal(
    page,
    refuse({ limit: "daily_limit", reset_at: resetAt.toISOString() }, { "retry-after": "10800" }),
  );
  const message = `Your invite has used today's lessons. You can start again at ${resetClock}.`;
  await expect(page.locator(".nomi-dock-notice")).toContainText(message, { timeout: 30_000 });
  await page.waitForTimeout(11_000);
  await expect(page.locator(".nomi-dock-notice")).toContainText(message);
  await expect(page.locator(".nomi-app-cover")).toBeHidden();
  await expect(page.locator(".viewport iframe")).toHaveCount(1);
  await expect(page.locator(".viewport")).toBeVisible();
  await endLesson(page);
  await expect(page.locator(".nomi-app-limit")).toContainText(message);
  await expect(page.locator(".nomi-app-cover")).toBeHidden();
  await page.getByRole("button", { name: "Transcript" }).click();
  await expect(page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]')).toContainText(
    "Lower the price",
  );
  await expect(
    page.locator('.nomi-transcript[data-thread="transcript"] [data-who="nomi"]').first(),
  ).toBeVisible();
});

test("a pool or budget limit without reset_at uses the Retry-After header", async ({ page }) => {
  await lessonThenRefusal(page, refuse({ limit: "promo_pool_limit" }, { "retry-after": "7200" }));
  const at = new Date(Date.now() + 7200_000);
  const clock = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  await expect(page.locator(".nomi-dock-notice")).toContainText(`You can start again at ${clock}.`, {
    timeout: 30_000,
  });
});

test("a short rate limit mid-lesson is told as a wait, not as the end of the day", async ({ page }) => {
  await lessonThenRefusal(page, refuse({ limit: "rate_limit" }, { "retry-after": "30" }));
  await expect(page.locator(".nomi-app-toast")).toContainText("Too many requests right now", {
    timeout: 30_000,
  });
  await expect(page.locator(".nomi-dock-notice")).not.toContainText("used today's lessons");
});

test("a limit on the first call leaves the reason on the page after the toast is gone", async ({ page }) => {
  await page.route("**/demo/ai/chat", (route) =>
    route.fulfill(refuse({ limit: "daily_limit", reset_at: resetAt.toISOString() })),
  );
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.goto("lesson.html?voice=none&topic=prices&gw=https://gateway.invalid/demo");
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator(".nomi-dock-notice")).toContainText("You can start again at", {
    timeout: 30_000,
  });
  await endLesson(page);
  await page.waitForTimeout(11_000);
  await expect(page.locator(".nomi-app-card")).toContainText(
    `Your invite has used today's lessons. You can start again at ${resetClock}.`,
  );
});
