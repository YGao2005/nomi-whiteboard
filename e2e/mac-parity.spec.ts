import { expect, test, type Page } from "@playwright/test";
import { BOARD_SIZE, SLOT_W } from "../src/canvas/slots";
import thresholds from "./mac-reference/lesson/thresholds.json" with { type: "json" };
import {
  compare,
  hasReference,
  keepWeb,
  inset,
  referenceSlides,
  report,
  type Compared,
  type Rect,
} from "./support/parity";

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
test.setTimeout(600_000);

const URL = "/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1";
const SLIDE_INSET = 8;
const PROTOTYPE_PENDING = new Set([
  "lesson-first-slide",
  "dock-typing",
  "status-pill-drawing",
  "lesson-two-slides",
  "tools-tray-open",
  "dock-question-with-chips",
]);

const waitFonts = (page: Page) => page.evaluate(() => document.fonts.ready.then(() => true));

const lessonState = (page: Page) =>
  page.evaluate(() => {
    const ctl = (
      window as unknown as { __app: { controller: { state: { questionOpen: boolean; lane: string } } } }
    ).__app.controller;
    return { open: ctl.state.questionOpen, lane: ctl.state.lane };
  });

const answer = (page: Page, text: string) =>
  page.evaluate((value) => {
    (window as unknown as { __app: { controller: { answer: (t: string) => void } } }).__app.controller.answer(
      value,
    );
  }, text);

const settled = async (page: Page) => {
  let last = "";
  let still = 0;
  for (let tries = 0; tries < 60 && still < 4; tries++) {
    const now = await page.evaluate(() => {
      const data = document.querySelector<HTMLElement>(".viewport")?.dataset;
      return `${data?.["x"] ?? ""} ${data?.["y"] ?? ""} ${data?.["zoom"] ?? ""}`;
    });
    still = now === last ? still + 1 : 0;
    last = now;
    await page.waitForTimeout(250);
  }
};

const firstQuestion = async (page: Page) => {
  await page.goto(URL);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await page.waitForFunction(
    () =>
      (window as unknown as { __app: { controller: { state: { lane: string } } } }).__app.controller.state
        .lane === "waiting",
    undefined,
    { timeout: 60_000 },
  );
  await settled(page);
};

const slideBoxes = async (page: Page): Promise<Rect[]> =>
  page.evaluate(
    ([pitch, width, height]) => {
      const view = document.querySelector<HTMLElement>(".viewport");
      if (!view) return [];
      const x = Number(view.dataset["x"]);
      const y = Number(view.dataset["y"]);
      const zoom = Number(view.dataset["zoom"]);
      const count = document.querySelectorAll(".slot-label").length;
      return Array.from({ length: count }, (_, index): [number, number, number, number] => [
        x + index * (pitch ?? 0) * zoom,
        y,
        (width ?? 0) * zoom,
        (height ?? 0) * zoom,
      ]);
    },
    [SLOT_W, BOARD_SIZE.w, BOARD_SIZE.h],
  );

const untilSlides = async (page: Page, count: number) => {
  const answers = ["It expires the entry", "It expires the entry", "It expires the entry"];
  const deadline = Date.now() + 120_000;
  for (let round = 0; Date.now() < deadline; round++) {
    if ((await page.locator(".slot-label").count()) >= count) break;
    const now = await lessonState(page);
    if (now.open && now.lane === "waiting") await answer(page, answers[round % answers.length] ?? "");
    await page.waitForTimeout(700);
  }
  await settled(page);
};

interface Scene {
  name: string;
  drive: (page: Page) => Promise<boolean>;
}

const scenes: Scene[] = [
  {
    name: "lesson-first-slide",
    drive: async (page) => {
      await firstQuestion(page);
      return true;
    },
  },
  {
    name: "dock-typing",
    drive: async (page) => {
      await firstQuestion(page);
      await page.locator(".nomi-dock").getByPlaceholder("Type your answer…").fill("In front of the database");
      return true;
    },
  },
  {
    name: "status-pill-drawing",
    drive: async (page) => {
      await firstQuestion(page);
      await answer(page, "It expires the entry");
      await expect.poll(async () => (await lessonState(page)).lane, { timeout: 30_000 }).toBe("writing");
      return true;
    },
  },
  {
    name: "lesson-two-slides",
    drive: async (page) => {
      await firstQuestion(page);
      await untilSlides(page, 2);
      return true;
    },
  },
  {
    name: "tools-tray-open",
    drive: async (page) => {
      await firstQuestion(page);
      const more = page.getByRole("button", { name: "More tools" });
      if ((await more.count()) === 0) return false;
      await untilSlides(page, 2);
      await more.click();
      await page.waitForTimeout(400);
      return true;
    },
  },
  {
    name: "dock-question-with-chips",
    drive: async (page) => {
      await page.goto("/lesson.html?replay=choices&voice=none&topic=caching&autostart=1");
      await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
      await expect(page.locator(".nomi-option")).toHaveCount(3);
      await settled(page);
      return true;
    },
  },
  {
    name: "status-pill-thinking",
    drive: async (page) => {
      await page.addInitScript(() => {
        sessionStorage.setItem("nomi.invite", "mock-invite");
      });
      await page.route("**/demo/ai/chat", () => new Promise<void>(() => undefined));
      await page.goto("/lesson.html?voice=none&topic=caching&gw=https://gateway.invalid/demo&autostart=1");
      await expect(page.locator(".nomi-dock-working")).toContainText("thinking", { timeout: 60_000 });
      await settled(page);
      return true;
    },
  },
  {
    name: "lesson-ended",
    drive: async (page) => {
      await firstQuestion(page);
      await page.getByRole("button", { name: "End lesson" }).click();
      await page.getByRole("button", { name: "End", exact: true }).click();
      await expect(page.locator("#app")).toHaveAttribute("data-app", "ended", { timeout: 15_000 });
      await page.waitForTimeout(800);
      return true;
    },
  },
];

test("the lesson page stays within its mismatch limit against the Mac reference pictures", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.removeItem("nomi.lesson.tips");
  });
  const rows: Compared[] = [];
  const missing: string[] = [];
  const unreferenced: string[] = [];
  const only = process.env["PARITY_ONLY"]?.split(",");
  for (const scene of scenes.filter((scene) => !only || only.includes(scene.name))) {
    const built = await scene.drive(page);
    if (!built) {
      missing.push(scene.name);
      continue;
    }
    await waitFonts(page);
    if (!hasReference(scene.name)) {
      keepWeb(scene.name, await page.screenshot());
      unreferenced.push(scene.name);
      continue;
    }
    const masks: Rect[] = [
      ...referenceSlides(scene.name).map((rect) => inset(rect, SLIDE_INSET)),
      ...(await slideBoxes(page)).map((rect) => inset(rect, SLIDE_INSET)),
    ];
    rows.push(compare(scene.name, await page.screenshot(), masks));
  }
  report(rows, missing, unreferenced);
  for (const row of rows) {
    const limit = (thresholds as Record<string, number>)[row.state];
    if (limit === undefined) continue;
    if (PROTOTYPE_PENDING.has(row.state)) {
      test.info().annotations.push({
        type: "expected-fail",
        description: `${row.state} ${row.mismatch.toFixed(2)}% against the Mac picture (limit ${limit.toString()}%); the reference waits for a retake from the prototype`,
      });
      continue;
    }
    expect(row.mismatch, `${row.state} mismatch against the Mac picture`).toBeLessThanOrEqual(limit);
  }
});
