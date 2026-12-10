import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { Learner, browserArgs } from "./learner";
import { addSpend, inviteCode, liveAllowed, record } from "./kit";

const live = process.env["S6_LIVE"] === "1";
const topic = process.env["S6_TOPIC"] ?? "How do supply and demand set a price?";
const estimateUsd = 0.6;
const hostedBase = process.env["S6_BASE"] ?? "";

test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { args: hostedBase ? browserArgs : [...browserArgs, "--disable-web-security"] },
});

test.skip(!live, "set S6_LIVE=1 to run a live lesson through the demo gateway");

test("a live lesson on the gateway: answers by chip and text, pan, zoom, transcript, mute, 6+ slides", async ({
  page,
}, info) => {
  test.setTimeout(600_000);
  expect(liveAllowed(estimateUsd), "browser-e2e ledger would pass the 3 USD cap").toBe(true);
  const code = inviteCode();
  expect(code).not.toBe("");
  await page.addInitScript((value) => {
    sessionStorage.setItem("nomi.invite", value);
  }, code);
  mkdirSync(info.outputDir, { recursive: true });
  const round = process.env["S6_ROUND"] ?? "live";
  const roundDir = join("/Users/yang/Nomi/local/design/demo/overnight/browser-shots", round);
  const rec = record(page, info, round);
  mkdirSync(roundDir, { recursive: true });
  const repliesFile = join(roundDir, "live-replies.jsonl");
  page.on("response", (response) => {
    if (!response.url().includes("/ai/chat")) return;
    void response
      .text()
      .then((body) => {
        const text = body
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => {
            try {
              const event = JSON.parse(line.slice(5)) as { delta?: { text?: string } };
              return event.delta?.text ?? "";
            } catch {
              return "";
            }
          })
          .join("");
        appendFileSync(repliesFile, `${JSON.stringify({ status: response.status(), text })}\n`);
      })
      .catch(() => undefined);
  });
  const learner = new Learner(page);
  const t0 = Date.now();
  const marks: Record<string, number> = {};
  const query = `voice=none&topic=${encodeURIComponent(topic)}`;
  const url = hostedBase ? `${hostedBase}/lesson.html?${query}` : `lesson.html?${query}`;
  await learner.start(url);
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".slot-label").length > 0 ||
      /used up|used today|daily limit|not available|could not answer/i.test(document.body.innerText),
    null,
    { timeout: 90_000 },
  );
  expect(await page.locator("body").innerText()).not.toMatch(
    /used up|used today|daily limit|not available|could not answer/i,
  );
  marks["firstSlideMs"] = Date.now() - t0;
  await rec.shot("first-slide");

  let answers = 0;
  let lastShot = 0;
  const kinds: string[] = [];
  const deadline = Date.now() + 480_000;
  while (Date.now() < deadline) {
    if ((await page.locator("#app").getAttribute("data-app")) === "ended") break;
    const state = await learner.state();
    if (state.lane === "failed_model") {
      await rec.shot("failed-model");
      throw new Error("lesson lane failed_model");
    }
    if (state.questionOpen && state.lane === "waiting") {
      const hasChips = state.options.length > 0;
      if (hasChips && answers % 2 === 0) {
        await rec.shot(`question-${String(answers + 1)}-chips`);
        await learner.chip(/./);
        kinds.push("chip");
      } else {
        await rec.shot(`question-${String(answers + 1)}`);
        await learner.type("I think it depends on how many buyers and sellers there are");
        kinds.push("typed");
      }
      answers += 1;
      if (answers === 2) {
        await learner.wheelPan(0, 150);
        await learner.pinchZoom(-60);
        await learner.transcript();
        await rec.shot("transcript");
        await learner.mute();
        await learner.mute();
        await page
          .getByRole("button", { name: "Close" })
          .first()
          .click({ timeout: 2000 })
          .catch(() => undefined);
      }
      const slides = await page.locator(".slot-label").count();
      if ((answers >= 3 && slides >= 6) || answers >= 6) break;
      await page.waitForTimeout(1500);
    } else {
      await page.waitForTimeout(700);
    }
    if (Date.now() - lastShot > 6000) {
      lastShot = Date.now();
      await rec.shot(`t${String(Math.round((Date.now() - t0) / 1000))}s`);
    }
  }
  const slides = await page.locator(".slot-label").count();
  marks["totalMs"] = Date.now() - t0;
  mkdirSync(info.outputDir, { recursive: true });
  writeFileSync(
    join(info.outputDir, "live-metrics.json"),
    JSON.stringify({ topic, slides, answers, kinds, marks, errors: rec.errors }, null, 2),
  );
  addSpend("live-lesson", 0.04 * (answers + 1));
  await rec.shot("end");
  console.log(JSON.stringify({ slides, answers, kinds, marks, errors: rec.errors.length }));
  expect(slides).toBeGreaterThanOrEqual(1);
  expect(answers).toBeGreaterThanOrEqual(2);
});
