import { expect, test, type Page } from "@playwright/test";
import { browserProblem, type Client } from "../src/support/browser";

const SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:135.0) Gecko/20100101 Firefox/135.0";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const chromium = (mobile: boolean, ...names: string[]) => ({
  mobile,
  brands: [{ brand: "Chromium" }, ...names.map((brand) => ({ brand }))],
});

test("the check: Chromium on a computer passes, a phone or another browser gets the notice", () => {
  const cases: [string, Client, ReturnType<typeof browserProblem>][] = [
    [
      "Chrome, Mac",
      { userAgent: MAC_CHROME, maxTouchPoints: 0, userAgentData: chromium(false, "Google Chrome") },
      null,
    ],
    [
      "Edge, Windows",
      { userAgent: MAC_CHROME, maxTouchPoints: 0, userAgentData: chromium(false, "Microsoft Edge") },
      null,
    ],
    ["Safari, Mac", { userAgent: SAFARI, maxTouchPoints: 0 }, "browser"],
    ["Firefox, Mac", { userAgent: FIREFOX, maxTouchPoints: 0 }, "browser"],
    ["Chrome, iPhone", { userAgent: IPHONE_CHROME, maxTouchPoints: 5 }, "phone"],
    [
      "Chrome, Android",
      { userAgent: ANDROID_CHROME, maxTouchPoints: 5, userAgentData: chromium(true) },
      "phone",
    ],
    ["Safari, iPad as a Mac", { userAgent: SAFARI, maxTouchPoints: 5 }, "phone"],
  ];
  for (const [name, client, want] of cases) expect(browserProblem(client), name).toBe(want);
});

const as = async (page: Page, userAgent: string, touch: number) => {
  await page.addInitScript(
    ([ua, points]) => {
      Object.defineProperty(navigator, "userAgent", { get: () => ua });
      Object.defineProperty(navigator, "maxTouchPoints", { get: () => points });
      Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
    },
    [userAgent, touch] as const,
  );
};

test("Chrome on a computer: no notice", async ({ page }) => {
  await page.goto("/lesson.html?replay=caching-draw");
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeVisible();
  await expect(page.locator(".nomi-support")).toHaveCount(0);
});

test("a phone: 'Use Chrome on a computer', and Continue anyway opens the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await as(page, IPHONE_CHROME, 5);
  await page.goto("/lesson.html?replay=caching-draw");
  const notice = page.getByRole("alertdialog", { name: "Use Chrome on a computer" });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("needs a computer");
  await page.screenshot({ path: test.info().outputPath("phone.png") });
  await notice.getByRole("button", { name: "Continue anyway" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeVisible();
});

test("Safari on a computer: 'Use Chrome on a computer' names the tested browsers", async ({ page }) => {
  await as(page, SAFARI, 0);
  await page.goto("/lesson.html?replay=caching-draw");
  const notice = page.getByRole("alertdialog", { name: "Use Chrome on a computer" });
  await expect(notice).toContainText("tested in Chrome");
  await page.screenshot({ path: test.info().outputPath("safari.png") });
});
