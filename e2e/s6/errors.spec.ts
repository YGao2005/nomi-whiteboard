import { expect, test } from "@playwright/test";
import { Learner, browserArgs } from "./learner";
import { record } from "./kit";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const cases = [
  {
    name: "daily limit",
    status: 429,
    body: { error: "rate_limited", limit: "daily_limit" },
    shows: /demo lessons are used up/i,
  },
  {
    name: "provider down",
    status: 502,
    body: { error: "provider_error" },
    shows: /not available right now/i,
  },
  { name: "bad invite", status: 401, body: { error: "unauthorized" }, shows: /invite code is not valid/i },
];

for (const c of cases) {
  test(`gateway ${c.name} reaches the learner in plain words`, async ({ page }, info) => {
    const rec = record(page, info);
    await page.addInitScript(() => {
      sessionStorage.setItem("nomi.invite", "not-a-real-code");
    });
    await page.route("**/demo/ai/chat", (route) =>
      route.fulfill({ status: c.status, contentType: "application/json", body: JSON.stringify(c.body) }),
    );
    const learner = new Learner(page);
    await learner.start(
      "lesson.html?voice=none&topic=how%20a%20lever%20works&gw=https://gateway.invalid/demo",
    );
    await expect(page.locator("body")).toContainText(c.shows, { timeout: 20_000 });
    await rec.shot("error-shown");
    expect(await page.locator("body").innerText()).not.toMatch(
      /provider_error|rate_limited|unauthorized|\{"error"/,
    );
  });
}
