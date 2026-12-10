import { expect, test, type Page } from "@playwright/test";
import { CORS } from "./support/mock-api";

test.use({ viewport: { width: 1280, height: 800 } });

const GATEWAY = "https://gw.test/demo";

const mockGateway = async (page: Page): Promise<void> => {
  await page.route("https://gw.test/demo/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (route.request().url().endsWith("/status"))
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: "application/json",
        body: '{"ai":true,"tavus":true,"lessons_left":3}',
      });
    return route.fulfill({
      status: 502,
      headers: CORS,
      contentType: "application/json",
      body: '{"error":"provider_error"}',
    });
  });
};

test("the start screen starts the lesson in the same page: no second start card", async ({ page }) => {
  await mockGateway(page);
  const loads: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) loads.push(frame.url());
  });
  await page.goto(`/lesson.html?voice=none&gw=${encodeURIComponent(GATEWAY)}`);
  await page.getByRole("tab", { name: "Use an invite code" }).click();
  await page.getByLabel("Invite code").fill("test-code-0000000000");
  await page.locator(".start-chip").first().click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  await expect(page.getByRole("region", { name: "Start a lesson" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeHidden();
  await expect(page.locator(".nomi-app-cover")).toBeHidden();
  expect(loads).toHaveLength(1);
  const started = await page.evaluate(() =>
    window.__app.marks().filter((mark) => mark.name === "lesson:start"),
  );
  expect(started).toHaveLength(1);
});

test("an invite link with no topic opens the start screen with the code filled and topic suggestions", async ({
  page,
}) => {
  await mockGateway(page);
  const auth: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/status")) auth.push(request.headers()["authorization"] ?? "");
  });
  await page.goto(`/lesson.html?voice=none&gw=${encodeURIComponent(GATEWAY)}#code=link-code-0000000000`);
  await expect(page.getByLabel("Invite code")).toHaveValue("link-code-0000000000");
  await expect(page.getByText("Your invite link filled this in. Now pick a topic.")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Use your own keys" })).toBeHidden();
  await expect(page.locator(".start-chip")).toHaveCount(8);
  await expect(page.getByRole("region", { name: "Start a lesson" })).toHaveCount(0);
  await page.locator(".start-chip").first().click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  expect(auth).toEqual(["Bearer link-code-0000000000"]);
  const started = await page.evaluate(() => {
    const app = (window as unknown as { __app: { marks: () => { name: string; detail?: string }[] } }).__app;
    return app.marks().find((mark) => mark.name === "lesson:start")?.detail ?? "";
  });
  expect(started).toContain("supply and demand");
});

test("an invite link that names a topic keeps the one-button start card", async ({ page }) => {
  await mockGateway(page);
  await page.goto(
    `/lesson.html?voice=none&topic=${encodeURIComponent("How tides work")}&gw=${encodeURIComponent(GATEWAY)}#code=link-code-0000000000`,
  );
  await expect(page.getByRole("region", { name: "Start a lesson" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Topic" })).toHaveValue("How tides work");
});
