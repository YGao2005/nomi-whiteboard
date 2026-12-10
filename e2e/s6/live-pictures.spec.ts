import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { addSpend, inviteCode, liveAllowed } from "./kit";
import { Learner, browserArgs } from "./learner";

const live = process.env["S6_LIVE"] === "1";
const topic = process.env["S6_TOPIC"] ?? "Show me the parts of the human heart";
const label = process.env["S6_INVITE"] ?? "overnight-test-1";
const shots = join(
  "/Users/yang/Nomi/local/design/demo/overnight/browser-shots",
  process.env["S6_ROUND"] ?? "pictures-web",
);

test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { args: [...browserArgs, "--disable-web-security"] },
});

test.skip(!live, "set S6_LIVE=1 to run one live turn through the demo gateway");

test("a live first slide on a picture topic fetches a web picture and draws it", async ({ page }) => {
  test.setTimeout(240_000);
  expect(liveAllowed(0.2)).toBe(true);
  const code = inviteCode(label);
  expect(code).not.toBe("");
  await page.addInitScript((value) => {
    sessionStorage.setItem("nomi.invite", value);
  }, code);
  mkdirSync(shots, { recursive: true });
  const pictures: { status: number; what: string }[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/ai/picture")) return;
    const sent = response.request().postDataJSON() as { what: string };
    pictures.push({ status: response.status(), what: sent.what });
  });
  await new Learner(page).start(`lesson.html?voice=none&topic=${encodeURIComponent(topic)}`);
  await page.waitForFunction(() => document.querySelectorAll(".slot-label").length > 0, null, {
    timeout: 120_000,
  });
  await page.waitForTimeout(12_000);
  await page.screenshot({ path: join(shots, "slide.png") });
  console.log(JSON.stringify({ topic, pictures }));
  addSpend("pictures-web", 0.15);
  expect(pictures.length).toBeGreaterThan(0);
});
