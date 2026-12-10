import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";

const levers = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "packages",
    "lesson-wasm",
    "test",
    "fixtures",
    "tags",
    "levers",
    "question.html",
  ),
  "utf8",
);

const gateway = process.env["NOMI_GATEWAY_URL"] ?? "";
const code = process.env["NOMI_INVITE_CODE"] ?? "";
const live = process.env["SMOKE_LIVE"] === "1";

const state = async (page: Page) =>
  page.locator("#app").evaluate((app) => Object.fromEntries(Object.entries((app as HTMLElement).dataset)));

test.describe("the live page (?live=1) on a mock gateway", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/gateway/ai/chat", async (route) => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: frame(levers),
      });
    });
  });

  test("one turn arrives through the gateway and ends", async ({ page }) => {
    await page.goto("/?live=1&gateway=/gateway&code=invite");
    await expect(page.locator("#app")).toHaveAttribute("data-live", "done");
    const got = await state(page);
    expect(got["applies"]).toBe("8");
    expect(got["error"]).toBe("");
    expect(got["interrupt"]).toBe("no");
  });

  test("with cancel=1 the page interrupts after the first spoken line", async ({ page }) => {
    await page.goto("/?live=1&gateway=/gateway&code=invite&cancel=1");
    await expect(page.locator("#app")).toHaveAttribute("data-interrupt", "sent");
    expect((await state(page))["error"]).toBe("");
  });

  test("a page with no gateway or code says what to set", async ({ page }) => {
    await page.goto("/?live=1");
    await expect(page.locator("#app")).toHaveAttribute("data-live", "error");
    expect((await state(page))["error"]).toContain("gateway");
  });
});

test.describe("the live smoke against the deployed gateway", () => {
  test.skip(
    !live || !gateway || !code,
    "set SMOKE_LIVE=1, NOMI_GATEWAY_URL and NOMI_INVITE_CODE to run against the gateway",
  );

  test("one real turn draws at least one part and ends", async ({ page }) => {
    await page.goto(`/?live=1&gateway=${encodeURIComponent(gateway)}&code=${encodeURIComponent(code)}`);
    await expect(page.locator("#app")).toHaveAttribute("data-live", "done", { timeout: 120_000 });
    const got = await state(page);
    expect(Number(got["applies"])).toBeGreaterThan(0);
    expect(got["error"]).toBe("");
  });

  test("cancelling after the first spoken line stops the stream and draws no more", async ({ page }) => {
    await page.goto(
      `/?live=1&cancel=1&gateway=${encodeURIComponent(gateway)}&code=${encodeURIComponent(code)}`,
    );
    await expect(page.locator("#app")).toHaveAttribute("data-interrupt", "sent", { timeout: 120_000 });
    await expect(page.locator("#app")).toHaveAttribute("data-cancelled", "yes");
    const before = (await state(page))["applies"];
    await page.waitForTimeout(3000);
    expect((await state(page))["applies"]).toBe(before);
    expect((await state(page))["error"]).toBe("");
  });
});
