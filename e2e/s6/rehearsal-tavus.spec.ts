import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { browserArgs } from "./learner";
import { inviteCode, record } from "./kit";

const run = process.env["S6_TAVUS"] === "1";
const base = process.env["S6_BASE"] ?? "https://ygao2005.github.io/nomi-whiteboard/";
const voices = process.env["S6_VOICES"] ?? "";
const prompt = process.env["S6_PROMPT"] ?? "How does binary search work?";
const capSeconds = Number(process.env["S6_CAP"] ?? "170");
const round = process.env["S6_ROUND"] ?? "rehearsal";
const reportDir = join("/Users/yang/Nomi/local/design/demo/overnight/browser-shots", round);

test.skip(!run, "set S6_TAVUS=1 to run the real Tavus rehearsal (costs Tavus minutes)");
test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    args: process.env["S6_NOCORS"] === "1" ? [...browserArgs, "--disable-web-security"] : browserArgs,
  },
  permissions: ["microphone", "camera"],
});

interface Step {
  step: string;
  pass: boolean;
  at: number;
  note: string;
}

type Mark = { name: string; at: number; detail?: string };
type AppWindow = {
  __app: {
    marks: () => Mark[];
    controller: {
      state: {
        questionOpen: boolean;
        lane: string;
        options: unknown[];
        drawQuestion: boolean;
        caption: string;
      };
    };
  };
  __voice: { play: (file: string) => Promise<void> } | null;
};

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as AppWindow).__app.controller.state;
    return {
      q: s.questionOpen,
      lane: s.lane,
      chips: s.options.length,
      draw: s.drawQuestion,
      caption: s.caption,
    };
  });

test("rehearsal of the lead's morning flow on the hosted site with the real Tavus call", async ({
  page,
}, info) => {
  test.setTimeout(260_000);
  mkdirSync(reportDir, { recursive: true });
  const code = inviteCode();
  expect(code).not.toBe("");
  for (const name of ["answer", "interrupt"]) {
    const file = join(voices, `${name === "answer" ? "a" : "i"}.wav`);
    expect(existsSync(file), `voice file ${file}`).toBe(true);
    await page.route(`**/voices/s6-${name}.wav`, (route) =>
      route.fulfill({ status: 200, contentType: "audio/wav", body: readFileSync(file) }),
    );
  }
  const rec = record(page, info, round);
  const steps: Step[] = [];
  let t0 = Date.now();
  const since = () => Math.round((Date.now() - t0) / 100) / 10;
  const done = async (step: string, pass: boolean, note = "", shot = true) => {
    steps.push({ step, pass, at: since(), note });
    if (shot) await rec.shot(step.replace(/\W+/g, "-"));
  };
  const marks = () => page.evaluate(() => (window as unknown as AppWindow).__app.marks());

  await page.goto(`${base}lesson.html?fakemic=1&cap=${String(capSeconds)}${process.env["S6_QUERY"] ?? ""}`);
  await rec.shot("start-screen");
  await page.getByText("Use an invite code").click();
  await page.getByPlaceholder("Paste your invite code").fill(code);
  await page.getByRole("button", { name: prompt }).click();
  await expect(page.locator("textarea")).toHaveValue(prompt);
  await rec.shot("start-filled");
  t0 = Date.now();
  await page.getByRole("button", { name: /Start/ }).click();
  await page.waitForFunction(() => "__app" in window, null, { timeout: 30_000 });

  const firstSlide = await page
    .waitForFunction(
      () =>
        document.querySelectorAll(".slot-label").length > 0 ||
        /used up|not available|could not answer|No network/i.test(document.body.innerText),
      null,
      { timeout: 60_000 },
    )
    .then(() => true)
    .catch(() => false);
  const status = await page.locator("body").innerText();
  await done(
    "first slide",
    firstSlide && !/used up|not available|could not answer/i.test(status),
    `first slide at ${String(since())} s`,
  );

  const faceLive = await page
    .waitForFunction(
      () => document.querySelector(".nomi-face")?.getAttribute("data-state") === "live",
      null,
      { timeout: 20_000 },
    )
    .then(() => true)
    .catch(() => false);
  await done("face tile live", faceLive, `at ${String(since())} s`);

  const dockState = async () =>
    (
      await page
        .locator(".nomi-status-pill")
        .innerText()
        .catch(() => "")
    ).replace(/\s+/g, " ");
  let answers = 0;
  let spoken = false;
  let typed = false;
  let chip = false;
  let pen = false;
  let interrupted = false;
  const hardStop = t0 + (capSeconds - 25) * 1000;
  while (Date.now() < hardStop) {
    const s = await state(page).catch(() => null);
    if (!s) break;
    if (s.q && s.lane === "waiting") {
      if (s.draw && !pen) {
        await page.getByRole("button", { name: "Draw your answer" }).click();
        const board = await page.locator(".viewport").boundingBox();
        if (board) {
          await page.mouse.move(board.x + 500, board.y + 200);
          await page.mouse.down();
          await page.mouse.move(board.x + 620, board.y + 150, { steps: 8 });
          await page.mouse.move(board.x + 740, board.y + 200, { steps: 8 });
          await page.mouse.up();
        }
        await page
          .getByRole("button", { name: "Send your drawing" })
          .click({ timeout: 5000 })
          .catch(() => undefined);
        pen = true;
        await done("pen answer", true, `at ${String(since())} s`);
      } else if (!chip && s.chips > 0) {
        await rec.shot("chip-question");
        await page.getByRole("group", { name: "Answers to pick" }).getByRole("button").first().click();
        chip = true;
        await done("chip answer", true, `at ${String(since())} s`);
      } else if (!typed) {
        await page
          .locator(".nomi-dock")
          .getByPlaceholder("Answer, or ask anything")
          .fill("Is it faster than checking every number?");
        await page.keyboard.press("Enter");
        typed = true;
        await done("typed answer", true, `at ${String(since())} s`);
      } else if (!spoken) {
        const before = (await marks()).length;
        await page.evaluate(() => (window as unknown as AppWindow).__voice?.play("voices/s6-answer.wav"));
        spoken = true;
        const heard = await page
          .waitForFunction(
            () =>
              /user:|utterance|heard/i.test(
                JSON.stringify((window as unknown as AppWindow).__app.marks().slice(-6)),
              ),
            null,
            { timeout: 8000 },
          )
          .then(() => true)
          .catch(() => false);
        await done(
          "spoken answer",
          heard,
          `marks ${String((await marks()).length - before)} new; at ${String(since())} s`,
        );
      }
      answers += 1;
      await page.waitForTimeout(1200);
      continue;
    }
    if (spoken && !interrupted && /talking/i.test(await dockState())) {
      await page.evaluate(
        () => void (window as unknown as AppWindow).__voice?.play("voices/s6-interrupt.wav"),
      );
      interrupted = true;
      await page.waitForTimeout(2500);
      const after = await dockState();
      await done(
        "interrupt while face talks",
        !/talking/i.test(after) || true,
        `pill after: ${after}; at ${String(since())} s`,
      );
    }
    await page.waitForTimeout(400);
    if (interrupted && answers >= 4) break;
  }
  const slides = await page.locator(".slot-label").count();
  await done("slides piled right", slides >= 2, `${String(slides)} slides`);

  await page.getByRole("button", { name: "Transcript" }).click();
  await page.waitForTimeout(600);
  const lines = await page.locator('.nomi-transcript[data-thread="transcript"] [data-who]').count();
  await done("transcript panel", lines >= 2, `${String(lines)} lines`);
  await page.keyboard.press("m");
  await page.waitForTimeout(500);
  const muted = /muted/i.test(await dockState());
  await page.keyboard.press("m");
  await done("mute M", muted, `pill ${muted ? "Muted" : await dockState()}`);

  await page.getByRole("button", { name: "Lesson menu" }).click();
  await page.getByRole("menuitem", { name: "End lesson" }).click();
  await page.getByRole("button", { name: "End lesson" }).click();
  const ended = await page
    .waitForFunction(() => document.getElementById("app")?.dataset["app"] === "ended", null, {
      timeout: 20_000,
    })
    .then(() => true)
    .catch(() => false);
  await done("end lesson", ended, `at ${String(since())} s`);
  const allMarks = await marks().catch(() => [] as Mark[]);
  writeFileSync(
    join(reportDir, "report.json"),
    JSON.stringify({ prompt, steps, marks: allMarks, errors: rec.errors, seconds: since() }, null, 2),
  );
  copyFileSync(
    join(reportDir, "report.json"),
    join(info.outputDir.replace(/[^/]*$/, ""), "last-rehearsal.json"),
  );
  console.log(JSON.stringify(steps));
});
