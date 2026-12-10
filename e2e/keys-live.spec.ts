import { expect, test } from "@playwright/test";

const anthropic = process.env["ANTHROPIC_API_KEY"] ?? "";
const tavus = process.env["TAVUS_API_KEY"] ?? "";

test.skip(
  process.env["KEYS_LIVE"] !== "1" || anthropic === "" || tavus === "",
  "needs KEYS_LIVE=1 and both keys",
);
test.use({ video: "off", trace: "off", screenshot: "off" });

test("live: the browser reaches Tavus with CORS and the page says in plain words what Anthropic answered", async ({
  page,
}) => {
  await page.goto("/lesson.html");
  const tavusStatus = await page.evaluate(async (key) => {
    const response = await fetch("https://tavusapi.com/v2/pals?limit=1", { headers: { "x-api-key": key } });
    return response.status;
  }, tavus);
  expect(tavusStatus).toBe(200);

  await page.getByRole("tab", { name: "Use your own keys" }).click();
  await page.getByLabel(/Anthropic API key/).fill(anthropic);
  await page.getByLabel(/Tavus API key/).fill(tavus);
  await page.locator(".start-chip").first().click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(/no credit left or has reached its usage limit/, { timeout: 30_000 });
  await expect(alert).toContainText("Plans and Billing");
  await expect(page.locator("#app")).not.toHaveAttribute("data-app", "running");
});
