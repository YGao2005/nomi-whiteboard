import { expect, test, type Page } from "@playwright/test";
import { Learner, browserArgs } from "../s6/learner";
import { inviteCode } from "../s6/kit";

const site = process.env["HOSTED_URL"] ?? "https://ygao2005.github.io/nomi-whiteboard/";
const live = process.env["HOSTED_LIVE"] === "1";
const topic = process.env["HOSTED_TOPIC"] ?? "How do supply and demand set a price?";

test.use({ launchOptions: { args: browserArgs } });

const watch = (page: Page) => {
  const problems: string[] = [];
  const requests = new Set<string>();
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console.error: ${m.text()}`);
  });
  page.on("requestfailed", (r) => {
    if (!r.url().includes("/ai/chat")) problems.push(`requestfailed: ${r.url()}`);
  });
  page.on("response", (r) => {
    requests.add(new URL(r.url()).pathname);
    if (r.status() >= 400) problems.push(`${r.status().toString()}: ${r.url()}`);
  });
  return { problems, requests };
};

test("the site root opens the lesson page and the start screen shows", async ({ page }) => {
  const seen = watch(page);
  await page.goto(site);
  await expect(page).toHaveURL(/lesson\.html/);
  await expect(page.getByRole("heading", { name: "Learn anything on a whiteboard" })).toBeVisible();
  expect(seen.problems).toEqual([]);
});

test("a replay lesson draws its first slide from the hosted files", async ({ page }) => {
  const seen = watch(page);
  const learner = new Learner(page);
  await learner.start(`${site}lesson.html?replay=caching-draw&voice=none&topic=caching`);
  await page.waitForFunction(() => document.querySelectorAll(".slot-label").length > 0, null, {
    timeout: 60_000,
  });
  const files = [...seen.requests];
  expect(files.some((p) => p.endsWith("/board/index.html"))).toBe(true);
  expect(files.some((p) => p.endsWith("/board/worker.js"))).toBe(true);
  expect(files.some((p) => p.endsWith(".wasm"))).toBe(true);
  expect(seen.problems).toEqual([]);
});

test("a live lesson on an invite reaches the first slide and takes one chip answer", async ({ page }) => {
  test.skip(!live, "set HOSTED_LIVE=1 to run against the gateway");
  const code = inviteCode();
  expect(code).not.toBe("");
  await page.addInitScript((value) => {
    sessionStorage.setItem("nomi.invite", value);
  }, code);
  const seen = watch(page);
  const learner = new Learner(page);
  await learner.start(`${site}lesson.html?voice=none&topic=${encodeURIComponent(topic)}`);
  await page.waitForFunction(() => document.querySelectorAll(".slot-label").length > 0, null, {
    timeout: 120_000,
  });
  await learner.waitQuestion(180_000);
  const state = await learner.state();
  if (state.options.length > 0) await learner.chip(/./);
  else await learner.type("I think it depends on how many buyers and sellers there are");
  await expect.poll(async () => (await learner.state()).questionOpen, { timeout: 120_000 }).toBe(false);
  expect(seen.problems).toEqual([]);
});
