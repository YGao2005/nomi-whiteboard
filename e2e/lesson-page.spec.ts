import { expect, test } from "@playwright/test";

test("the lesson page plays a replayed lesson on plain slots: every slide in order, checks ok, lane ends, no console errors", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto("/?lesson=1");
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-lesson", "waiting", { timeout: 60_000 });
  const answers = ["Next to the reader", "The data changes", "Put a cache in front of the database"];
  const deadline = Date.now() + 120_000;
  for (let round = 0; Date.now() < deadline; round++) {
    if ((await app.getAttribute("data-ended")) !== "") break;
    if (
      (await app.getAttribute("data-lesson")) === "waiting" &&
      (await app.getAttribute("data-question")) === "true"
    ) {
      await page.evaluate(
        (text) => {
          window.lessonPage?.controller.answer(text);
        },
        answers[round % answers.length] ?? "",
      );
    }
    await page.waitForTimeout(1000);
  }
  const got = await page.evaluate(() => {
    const lesson = window.lessonPage;
    return {
      history: lesson?.stage.history ?? [],
      frames: lesson?.controller.state.frames.map((frame) => frame.id) ?? [],
      ended: lesson?.controller.state.endedHow ?? null,
      notes: lesson?.controller.debugState()["notes"],
    };
  });
  expect(got.frames.length).toBeGreaterThan(0);
  expect(got.history.length).toBeGreaterThan(0);
  expect(new Set(got.history.map((play) => play.slide)).size).toBeGreaterThan(1);
  expect(got.history.every((play) => play.ok)).toBe(true);
  const order = [...new Set(got.history.map((play) => play.slide))];
  expect(order).toEqual(got.frames.filter((id) => order.includes(id)));
  for (const slide of order) {
    const steps = got.history.filter((play) => play.slide === slide).map((play) => play.step);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  }
  expect(got.notes).toEqual([]);
  expect(got.ended).not.toBeNull();
  expect(problems).toEqual([]);
});
