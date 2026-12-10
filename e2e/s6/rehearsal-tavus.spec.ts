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
  const code = inviteCode(process.env["S6_INVITE"] ?? "browser-e2e");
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
  const askBodies: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/ai/chat")) askBodies.push(request.postData() ?? "");
  });
  let t0 = Date.now();
  const since = () => Math.round((Date.now() - t0) / 100) / 10;
  const done = async (step: string, pass: boolean, note = "", shot = true) => {
    steps.push({ step, pass, at: since(), note });
    if (shot) await rec.shot(step.replace(/\W+/g, "-"));
  };
  const marks = () => page.evaluate(() => (window as unknown as AppWindow).__app.marks());

  await page.addInitScript(() => {
    const seen: Record<string, number | null> = { title: null, slide: null, tipFirst: null, tipGone: null };
    let tipSeen = false;
    Object.assign(window, { __s6: seen });
    setInterval(() => {
      const now = performance.now();
      if (seen["title"] === null && document.querySelector(".slot-title")) seen["title"] = now;
      if (seen["slide"] === null && document.querySelector(".slot-label")) seen["slide"] = now;
      const tip = document.querySelector(".nomi-coach-tip");
      if (tip) {
        tipSeen = true;
        seen["tipFirst"] ??= now;
      }
      if (tipSeen && !tip && seen["tipGone"] === null) seen["tipGone"] = now;
    }, 100);
  });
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
  let spoken = false;
  let typed = false;
  let chip = false;
  let pen = false;
  let interrupted = false as boolean;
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
          .fill("I think the price goes up when more people want it");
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
      await page.waitForTimeout(1200);
      continue;
    }
    if (spoken && !interrupted && /talking/i.test(await dockState())) {
      await page.evaluate(
        () => void (window as unknown as AppWindow).__voice?.play("voices/s6-interrupt.wav"),
      );
      interrupted = true;
      const interruptAt = await page.evaluate(() => performance.now());
      const replied = await page
        .waitForFunction(
          (at) =>
            (window as unknown as AppWindow).__app
              .marks()
              .some((m) => m.name === "call:echo" && m.at > at + 1500),
          interruptAt,
          { timeout: 14_000 },
        )
        .then(() => true)
        .catch(() => false);
      await done("tutor replies after the interruption", replied, `at ${String(since())} s`);
      const barged = (await marks()).some((m) => m.name === "call:interrupt");
      await done("interrupt while face talks", barged, `at ${String(since())} s`);
    }
    await page.waitForTimeout(400);
    if (interrupted) break;
  }
  const composer = page.locator(".nomi-dock").getByPlaceholder("Answer, or ask anything");
  await page.keyboard.press("p");
  const typedP = await composer.inputValue();
  await done("P does not type into the box", typedP === "", `box holds "${typedP}"`, false);
  if (typedP !== "") await composer.fill("");
  await page.mouse.click(300, 160);
  if (typedP !== "") await page.keyboard.press("p");
  const frame = await page.locator(".viewport iframe").first().boundingBox();
  let target = "none";
  if (frame) {
    const shotPng = (await page.screenshot({ clip: frame })).toString("base64");
    const blobs = await page.evaluate(async (b64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return [];
      ctx.drawImage(bitmap, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const ink = new Uint8Array(width * height);
      for (let i = 0; i < width * height; i++) {
        const r = data[i * 4] ?? 255;
        const g = data[i * 4 + 1] ?? 255;
        const bl = data[i * 4 + 2] ?? 255;
        ink[i] = Math.min(r, g, bl) < 170 ? 1 : 0;
      }
      const grown = new Uint8Array(width * height);
      const gx = 10;
      const gy = 4;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!ink[y * width + x]) continue;
          for (let yy = Math.max(0, y - gy); yy <= Math.min(height - 1, y + gy); yy++) {
            for (let xx = Math.max(0, x - gx); xx <= Math.min(width - 1, x + gx); xx++)
              grown[yy * width + xx] = 1;
          }
        }
      }
      const seenPx = new Uint8Array(width * height);
      const out: { x: number; y: number; w: number; h: number }[] = [];
      for (let start = 0; start < width * height; start++) {
        if (!grown[start] || seenPx[start]) continue;
        const stack = [start];
        seenPx[start] = 1;
        let x0 = width;
        let y0 = height;
        let x1 = 0;
        let y1 = 0;
        while (stack.length > 0) {
          const at = stack.pop() ?? 0;
          const x = at % width;
          const y = Math.floor(at / width);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
          for (const next of [at - 1, at + 1, at - width, at + width]) {
            if (next >= 0 && next < width * height && grown[next] && !seenPx[next]) {
              seenPx[next] = 1;
              stack.push(next);
            }
          }
        }
        out.push({ x: x0 + gx, y: y0 + gy, w: x1 - x0 - 2 * gx, h: y1 - y0 - 2 * gy });
      }
      return out;
    }, shotPng);
    const candidates = blobs
      .filter((q) => q.w >= 20 && q.w <= 170 && q.h >= 10 && q.h <= 40 && q.y > frame.height * 0.22)
      .sort((p1, p2) => p1.y - p2.y || p1.x - p2.x);
    const pick = candidates[Math.floor(candidates.length / 2)];
    if (pick) {
      target = `blob ${String(Math.round(pick.w))}x${String(Math.round(pick.h))} at ${String(Math.round(pick.x))},${String(Math.round(pick.y))} of ${String(candidates.length)}`;
      const cx = frame.x + pick.x + pick.w / 2;
      const cy = frame.y + pick.y + pick.h / 2;
      const rx = pick.w / 2 + 14;
      const ry = pick.h / 2 + 12;
      await page.mouse.move(cx + rx, cy);
      await page.mouse.down();
      for (let a = 0; a <= 380; a += 20) {
        const r = (a * Math.PI) / 180;
        await page.mouse.move(cx + rx * Math.cos(r), cy + ry * Math.sin(r));
      }
      await page.mouse.up();
    }
  }
  await rec.shot("circle-drawn");
  const hint = await page
    .locator(".nomi-dock")
    .innerText()
    .catch(() => "");
  const cantTell = /can't tell what you circled/i.test(hint);
  const before = await page.evaluate(() => performance.now());
  const askFrom = askBodies.length;
  await composer.fill("what is this?");
  await page.keyboard.press("Enter");
  const circleReply = await page
    .waitForFunction(
      (at) =>
        (window as unknown as AppWindow).__app.marks().some((m) => m.name === "call:echo" && m.at > at + 800),
      before,
      { timeout: 18_000 },
    )
    .then(() => true)
    .catch(() => false);
  const sent = askBodies
    .slice(askFrom)
    .map((raw) => {
      try {
        const messages = (JSON.parse(raw) as { messages: { role: string; content: unknown }[] }).messages;
        return messages
          .filter((m) => m.role === "user")
          .map((m) => String(m.content))
          .join("\n");
      } catch {
        return raw;
      }
    })
    .join("\n");
  const focused = /FOCUSED:\s*([^\n]*)/.exec(sent)?.[1] ?? "no request";
  const did = /PERSON DID SINCE YOUR LAST TURN:[^\n]*/.exec(sent)?.[0] ?? "";
  const replyMark = (await marks()).find((m) => m.name === "call:echo" && m.at > before + 800);
  await done(
    "circle-to-ask answered",
    circleReply && !cantTell && focused !== "none" && focused !== "no request" && target !== "none",
    `target ${target}; dock "can't tell": ${String(cantTell)}; ${focused}; ${did}; reply: ${replyMark?.detail ?? "none"} at ${String(since())} s`,
  );
  const failed = (await marks()).filter((m) => m.name === "model-failed").length;
  await done("0 provider errors", failed === 0, `${String(failed)} model-failed marks`, false);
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
  const seen = await page.evaluate(() => (window as unknown as { __s6: unknown }).__s6).catch(() => null);
  writeFileSync(
    join(reportDir, "report.json"),
    JSON.stringify({ prompt, steps, seen, marks: allMarks, errors: rec.errors, seconds: since() }, null, 2),
  );
  copyFileSync(
    join(reportDir, "report.json"),
    join(info.outputDir.replace(/[^/]*$/, ""), "last-rehearsal.json"),
  );
  console.log(JSON.stringify(steps));
});
