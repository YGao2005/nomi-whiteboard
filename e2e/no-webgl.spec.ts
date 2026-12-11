import { expect, test, type Page } from "@playwright/test";
import { demoPrompts } from "../src/demo-prompts";
import { mock, type Seen } from "./support/mock-api";

test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { args: ["--disable-gpu", "--disable-software-rasterizer"] },
});

const GW = "https://gw.test/demo";

const gateway = (page: Page): Promise<Seen[]> =>
  mock(page, `${GW}/**`, (request) =>
    request.url.endsWith("/status")
      ? { status: 200, json: { ai: true, tavus: true, lessons_left: 3 } }
      : { status: 502, json: { error: "provider_error" } },
  );

const tutorPrompt = (seen: Seen[]): string => seen.find((call) => call.url.endsWith("/ai/chat"))?.body ?? "";

test("without WebGL the 3D chips drop '3D' and the tutor gets the prompt with no 3D block", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /webgl/i.test(message.text())) errors.push(message.text());
  });
  const seen = await gateway(page);
  await page.goto(`/lesson.html?voice=none&gw=${encodeURIComponent(GW)}#code=code-123`);
  await expect(page.locator(".start-chip")).toHaveText([...demoPrompts(false)]);
  await expect(page.locator(".start-chip", { hasText: "3D" })).toHaveCount(0);

  await page.getByRole("button", { name: "What does the DNA double helix look like?" }).click();
  await expect.poll(() => tutorPrompt(seen).length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(tutorPrompt(seen)).not.toContain("K.view3d");
  expect(tutorPrompt(seen)).toContain("What does the DNA double helix look like?");
  expect(errors).toEqual([]);
});
