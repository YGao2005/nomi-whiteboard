import { test, expect } from "@playwright/test";
import { browserArgs } from "../s6/learner";
import {
  STATUS_FAILURE,
  TURN,
  begin,
  frames,
  gateway,
  head,
  midLesson,
  notice,
  ok,
  planStreams,
  raw,
  refuse,
  slideReply,
  transcriptWho,
  watch,
  type AppWindow,
  type Planned,
  type Step,
} from "./kit";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

test("a daily limit mid-lesson shows the limit lane, keeps the board, and does not crash", async ({
  page,
}) => {
  const problems = watch(page, [STATUS_FAILURE]);
  await gateway(page, [
    ok(),
    refuse(429, { error: "rate_limited", limit: "daily_limit", reset_at: "2099-01-01T00:00:00Z" }),
  ]);
  const learner = await midLesson(page);
  await learner.chip("Left");
  await expect(notice(page)).toContainText("used today's lessons", { timeout: 30_000 });
  expect((await learner.state()).lane).toBe("failed_limit");
  await expect(notice(page).getByRole("button")).toBeHidden();
  await expect(page.locator(".nomi-app-cover")).toBeHidden();
  await expect(page.locator(".viewport iframe")).toHaveCount(1);
  await learner.transcript();
  await expect(transcriptWho(page, "person")).toContainText("Left");
  expect(problems()).toEqual([]);
});

test("a gateway 500 mid-lesson is a stream error, and Try again carries the lesson on", async ({ page }) => {
  const problems = watch(page, [STATUS_FAILURE]);
  const gw = await gateway(page, [
    ok(),
    refuse(500, { error: "model_error" }),
    refuse(500, { error: "model_error" }),
    ok(),
  ]);
  const learner = await midLesson(page);
  await learner.chip("Left");
  await expect(notice(page)).toContainText("Nomi could not answer", { timeout: 30_000 });
  expect((await learner.state()).lane).toBe("failed_model");
  await expect(page.locator(".nomi-app-toast")).toContainText("not available right now");
  await notice(page).getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  await learner.waitQuestion();
  await expect(notice(page)).toBeHidden();
  expect(gw.tutorCalls()).toBe(4);
  expect(problems()).toEqual([]);
});

test("a gateway 500 on the first call of the lesson is a stream error, and Try again starts the lesson", async ({
  page,
}) => {
  const problems = watch(page, [STATUS_FAILURE]);
  const gw = await gateway(page, [
    refuse(500, { error: "model_error" }),
    refuse(500, { error: "model_error" }),
    ok(),
  ]);
  const learner = await begin(page);
  await expect(notice(page)).toContainText("Nomi could not answer", { timeout: 30_000 });
  expect((await learner.state()).lane).toBe("failed_model");
  await notice(page).getByRole("button", { name: "Try again" }).click();
  await learner.waitQuestion();
  await expect(notice(page)).toBeHidden();
  expect(await frames(page)).toBe(1);
  expect(gw.tutorCalls()).toBe(3);
  expect(problems()).toEqual([]);
});

test("an error event inside a 200 stream is a stream error, and Try again carries the lesson on", async ({
  page,
}) => {
  const problems = watch(page);
  const overloaded = raw(
    `${head(TURN, 3)}event: error\ndata: ${JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })}\n\n`,
  );
  const gw = await gateway(page, [ok(), overloaded, overloaded, ok()]);
  const learner = await midLesson(page);
  await learner.chip("Left");
  await expect(notice(page)).toContainText("Nomi could not answer", { timeout: 30_000 });
  await expect(page.locator(".nomi-app-toast")).toContainText("did not answer");
  await notice(page).getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  expect(gw.tutorCalls()).toBe(4);
  expect(problems()).toEqual([]);
});

test("a network cut after some of the stream is one stream error, and Try again carries the lesson on", async ({
  page,
}) => {
  const problems = watch(page);
  const cut: Step = { kind: "cut", head: head(TURN, 4) };
  await planStreams(page, "pass", cut, "pass");
  const gw = await gateway(page, [ok(), ok()]);
  const learner = await midLesson(page);
  await learner.chip("Left");
  await expect(notice(page)).toContainText("Nomi could not answer", { timeout: 30_000 });
  expect((await learner.state()).lane).toBe("failed_model");
  await expect(page.locator(".nomi-app-toast")).toContainText("No network connection");
  await notice(page).getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  await learner.waitQuestion();
  await expect(notice(page)).toBeHidden();
  expect(gw.tutorCalls()).toBe(2);
  expect(await page.evaluate(() => (window as unknown as Planned).__held.length)).toBe(1);
  expect(problems()).toEqual([]);
});

test("x-nomi-budget: low turns hints off, and the lesson wraps up on the next answer", async ({ page }) => {
  const problems = watch(page);
  await gateway(page, [ok(TURN, { "x-nomi-budget": "low" }), ok()]);
  const learner = await midLesson(page);
  await expect(page.getByRole("button", { name: "Get a hint" })).toBeDisabled();
  expect(
    await page.evaluate(() => (window as unknown as AppWindow).__app.controller.debugState()["low"]),
  ).toBe(true);
  await learner.chip("Left");
  await learner.transcript();
  await expect(transcriptWho(page, "nomi").filter({ hasText: "That is enough for today" })).toHaveCount(1, {
    timeout: 60_000,
  });
  expect(problems()).toEqual([]);
});

const BAD_SLIDES = {
  throws: 'slide("Lever", 3, (g, t) => { throw new Error("boom"); });',
  "names an unknown icon": 'slide("Lever", 3, (g, t) => { K.icon(g, "zzz-no-such-thing", 640, 360); });',
};

for (const [name, code] of Object.entries(BAD_SLIDES)) {
  test(`a slide that ${name} does not stop the lesson`, async ({ page }) => {
    const problems = watch(page);
    const gw = await gateway(page, [ok(slideReply(code)), ok()]);
    const learner = await midLesson(page);
    expect(await frames(page)).toBe(1);
    await expect(learner.caption).toContainText("Which side goes down?");
    await learner.chip("Left");
    await expect.poll(() => gw.tutorCalls(), { timeout: 30_000 }).toBe(2);
    await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
    expect(problems()).toEqual([]);
  });

  test.fail(
    `a slide that ${name} is mended by one repair call (wb-ui: tapFailures in app/failure.ts drops transport.complete)`,
    async ({ page }) => {
      const gw = await gateway(page, [ok(slideReply(code))]);
      await midLesson(page);
      await expect.poll(() => gw.roles.filter((role) => role === "fast").length).toBe(1);
    },
  );
}
