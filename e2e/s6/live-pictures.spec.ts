import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { expect, test } from "@playwright/test";
import { inviteCode } from "./kit";
import { Learner, browserArgs } from "./learner";

const live = process.env["S6_LIVE"] === "1";
const topic = process.env["S6_TOPIC"] ?? "Show me the Silk Road on a map";
const ledgerDir = join(process.env["HOME"] ?? "", ".cache/nomi-eval/spend");
const dist = process.env["S6_DIST"] ?? "";
const hosted = "https://ygao2005.github.io/nomi-whiteboard/";
const mimes: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".jsonl": "text/plain",
};
const label = process.env["S6_INVITE"] ?? "overnight-test-1";
const shots = join(
  "/Users/yang/Nomi/local/design/demo/overnight/browser-shots",
  process.env["S6_ROUND"] ?? "pictures-web",
);

test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { args: dist ? browserArgs : [...browserArgs, "--disable-web-security"] },
});

test.skip(!live, "set S6_LIVE=1 to run one live turn through the demo gateway");

test("a live first slide on a picture topic fetches a web picture and draws it", async ({ page }) => {
  test.setTimeout(240_000);
  const code = inviteCode(label);
  expect(code).not.toBe("");
  await page.addInitScript((value) => {
    sessionStorage.setItem("nomi.invite", value);
  }, code);
  mkdirSync(shots, { recursive: true });
  if (dist) {
    await page.context().route(`${hosted}**`, async (route) => {
      const path = new URL(route.request().url()).pathname.replace("/nomi-whiteboard/", "");
      const file = join(dist, path === "" ? "lesson.html" : path);
      if (!existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({
        status: 200,
        contentType: mimes[extname(file)] ?? "application/octet-stream",
        body: readFileSync(file),
      });
    });
  }
  const pictures: { status: number; what: string }[] = [];
  page.on("response", (response) => {
    if (!response.url().endsWith("/ai/picture")) return;
    const sent = response.request().postDataJSON() as { what: string };
    pictures.push({ status: response.status(), what: sent.what });
  });
  const query = `lesson.html?voice=none&topic=${encodeURIComponent(topic)}`;
  await new Learner(page).start(dist ? `${hosted}${query}` : query);
  await page.waitForFunction(() => document.querySelectorAll(".slot-label").length > 0, null, {
    timeout: 120_000,
  });
  await page.waitForTimeout(12_000);
  await page.screenshot({ path: join(shots, "slide.png") });
  console.log(JSON.stringify({ topic, pictures }));
  mkdirSync(ledgerDir, { recursive: true });
  appendFileSync(join(ledgerDir, "pictures-web-1210.ledger"), "live-pictures 0.1500\n");
  expect(pictures.map((p) => p.status)).toContain(200);
});
