import { expect, test } from "@playwright/test";
import { DEMO_PROMPTS } from "../src/demo-prompts";
import { mock } from "./support/mock-api";

test.use({ viewport: { width: 1280, height: 800 } });

const GW = "https://gw.test/demo";

test("with WebGL the 3D chips keep '3D' and the tutor gets the 3D block", async ({ page }) => {
  const seen = await mock(page, `${GW}/**`, (request) =>
    request.url.endsWith("/status")
      ? { status: 200, json: { ai: true, tavus: true, lessons_left: 3 } }
      : { status: 502, json: { error: "provider_error" } },
  );
  await page.goto(`/lesson.html?voice=none&gw=${encodeURIComponent(GW)}#code=code-123`);
  await expect(page.locator(".start-chip")).toHaveText([...DEMO_PROMPTS]);
  await page.getByRole("button", { name: "What does the DNA double helix look like in 3D?" }).click();
  const prompt = () => seen.find((call) => call.url.endsWith("/ai/chat"))?.body ?? "";
  await expect.poll(() => prompt().length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect(prompt()).toContain("K.view3d");
});
