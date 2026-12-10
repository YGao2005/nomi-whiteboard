import { expect, test } from "@playwright/test";
import { boardDips, hasFfmpeg } from "./s6/flicker";
import { Learner, browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

test("the board never goes blank while the tutor draws the next step", async ({ page }) => {
  test.skip(!hasFfmpeg(), "needs ffmpeg to read the test video");
  await page.addInitScript(() => {
    const moves: number[] = [];
    (window as unknown as { __moves: number[] }).__moves = moves;
    let last = "";
    new MutationObserver(() => {
      const view = document.querySelector<HTMLElement>(".viewport");
      const at = `${view?.dataset["x"] ?? ""} ${view?.dataset["zoom"] ?? ""}`;
      if (at === last) return;
      last = at;
      moves.push(performance.now() / 1000);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-x"] });
  });
  const learner = new Learner(page);
  await learner.start("lesson.html?replay=caching-draw&voice=none&topic=caching");
  for (let round = 0; round < 3; round++) {
    await learner.waitQuestion();
    await learner.type("a cache in front of the database");
    await page.waitForTimeout(4000);
  }
  const moves = await page.evaluate(() => (window as unknown as { __moves: number[] }).__moves);
  const video = page.video();
  await page.close();
  if (!video) throw new Error("no video");
  const { dips, peakInk } = boardDips(await video.path());
  expect(peakInk).toBeGreaterThan(400);
  const still = dips.filter((dip) => !moves.some((move) => Math.abs(move - dip.second) < 1));
  expect(still, "the board went blank for a moment").toEqual([]);
});
