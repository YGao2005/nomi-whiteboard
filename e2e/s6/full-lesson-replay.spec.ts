import { expect, test } from "@playwright/test";
import { Learner, browserArgs } from "./learner";
import { record } from "./kit";
import { boardDips, hasFfmpeg } from "./flicker";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

test("a replayed lesson runs warm-up to wrap: 6+ slides, typed answers, ends by itself", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const rec = record(page, info);
  const learner = new Learner(page);
  await learner.start("/lesson.html?replay=caching-draw&voice=none&topic=caching");
  const answered: string[] = [];
  const deadline = Date.now() + 200_000;
  while (Date.now() < deadline) {
    const app = await page.locator("#app").getAttribute("data-app");
    if (app === "ended") break;
    const state = await learner.state();
    if (state.questionOpen && state.lane === "waiting") {
      await learner.type(`answer ${String(answered.length + 1)}: a cache in front of the database`);
      answered.push("typed");
      await rec.shot(`answer-${String(answered.length)}`);
      await page.waitForTimeout(1500);
    } else {
      await page.waitForTimeout(500);
    }
  }
  await rec.shot("end");
  expect(await page.locator("#app").getAttribute("data-app")).toBe("ended");
  expect(await page.locator(".slot-label").count()).toBeGreaterThanOrEqual(6);
  expect(answered.length).toBeGreaterThanOrEqual(2);
  expect(rec.errors.filter((e) => !/three\.js|deprecated/i.test(e))).toEqual([]);
  const video = page.video();
  await page.close();
  if (video && hasFfmpeg()) {
    const { dips, peakInk } = boardDips(await video.path());
    expect(peakInk).toBeGreaterThan(400);
    expect(dips, "the board went blank for a moment").toEqual([]);
  }
});

test("a pen answer to a drawing question is sent as a lesson turn", async ({ page }, info) => {
  test.fail(true, "B12: pen input is not wired on the web board yet (Done stays disabled)");
  const rec = record(page, info);
  const learner = new Learner(page);
  await learner.start("/lesson.html?replay=caching-draw&voice=none&topic=caching");
  for (let round = 0; round < 40; round++) {
    await page.waitForTimeout(1000);
    const state = await learner.state();
    if (!state.questionOpen || state.lane !== "waiting") continue;
    if (await page.getByRole("button", { name: "Draw your answer" }).isVisible()) break;
    await learner.type("a cache");
  }
  await rec.shot("draw-question");
  await page.getByRole("button", { name: "Draw your answer" }).click();
  await learner.pen();
  await rec.shot("pen-sent");
  await expect(page.locator('.nomi-transcript [data-who="person"]').last()).toBeVisible();
});
