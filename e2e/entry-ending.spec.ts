import { expect, test, type Page } from "@playwright/test";
import { open, rig } from "./support/entry";

test.use({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });

const LESSON = [
  "say: A vaccine shows your body a harmless piece of a germ.",
  "```js",
  'slide("Practice run", 3, (g, t) => { K.tag(g, "vaccine", [300, 360]); });',
  'thing("germ", 2, (g, t) => { g.strokeStyle = "#d1453b"; g.lineWidth = 5; g.beginPath(); g.arc(1000, 360, 80, 0, 7); g.stroke(); });',
  "```",
  "say: Your body learns its shape.",
  '<ask format="choice">After the practice run, what is your body ready to do?<option>Spot the real germ fast</option><option>Make more germs</option></ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

const ITEMS = JSON.stringify({
  items: [
    {
      kind: "choice",
      q: "What does a vaccine carry into your body?",
      options: ["A harmless piece of a germ", "Medicine that kills germs", "Extra blood cells"],
      right: 0,
      ok: "Right. Your body learns the germ's shape from it.",
      no: "Not quite. It carries a harmless piece of the germ.",
      topic: "What a vaccine carries",
    },
    {
      kind: "type",
      q: "In your own words: why is your body faster the second time?",
      answer: "it remembers the germ's shape",
      ok: "Yes. Your body keeps cells that remember the shape.",
      topic: "Why the second time is faster",
    },
    {
      kind: "circle",
      q: "Circle the part of the board where the real germ is.",
      thing: "germ",
      ok: "That's it.",
      no: "Not quite. Look for the red germ.",
      topic: "Where the germ is",
    },
  ],
});

const reply = (role: string, system: string) => {
  if (role !== "fast") return LESSON;
  if (system.includes("3-question check")) return ITEMS;
  if (system.includes("one short typed answer"))
    return '{"ok":true,"line":"Yes. Your body keeps cells that remember the shape."}';
  return "";
};

const card = (page: Page) => page.locator(".nomi-dock-intro");
const marks = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __app: { marks: () => { name: string; detail?: string }[] } }).__app.marks(),
  );

const reachLesson = async (page: Page, query = "") => {
  await page.addInitScript(() => {
    localStorage.setItem("nomi.tour", "skip");
    localStorage.setItem("nomi.tour.tip", "shown");
  });
  const calls = await rig(page, "allow", "granted", "granted", reply);
  await open(page, query);
  await page.getByRole("button", { name: "How do vaccines train your immune system?" }).click();
  await expect(page.locator(".slot-label")).toHaveCount(1, { timeout: 30_000 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __app: { canvas: { shownThings: { name: string }[] } } }).__app.canvas
              .shownThings.length,
        ),
      { timeout: 40_000 },
    )
    .toBeGreaterThan(0);
  return calls;
};

test("End: the call ends first, then 3 quick questions, then where you are, then save the board", async ({
  page,
}) => {
  const calls = await reachLesson(page);
  await page.evaluate(() => (window as unknown as { __app: { end: () => Promise<void> } }).__app.end());
  await expect(card(page)).toContainText("Before you go: 1 of 3", { timeout: 15_000 });
  const ended = await marks(page);
  expect(ended.some((mark) => mark.name === "call:ended")).toBe(true);
  await expect(page.locator(".nomi-face")).toHaveCount(0);

  await expect(card(page)).toContainText("What does a vaccine carry into your body?");
  await page.getByRole("button", { name: "Medicine that kills germs" }).click();
  await expect(card(page)).toContainText("Not quite. It carries a harmless piece of the germ.");
  await page.getByRole("button", { name: "Next question" }).click();

  await expect(card(page)).toContainText("Before you go: 2 of 3");
  await expect(card(page)).toContainText("Type your answer below.");
  const box = page.getByLabel("Message to Nomi").getByRole("textbox");
  await box.fill("it remembers what the germ looks like");
  await box.press("Enter");
  await expect(card(page)).toContainText("Yes. Your body keeps cells that remember the shape.");
  await page.getByRole("button", { name: "Next question" }).click();

  await expect(card(page)).toContainText("Before you go: 3 of 3");
  await expect(card(page)).toContainText("Draw a loop around it with your mouse or finger.");
  await page.evaluate(() => {
    const loop: [number, number][] = [];
    for (let k = 0; k <= 24; k++) {
      const t = (k / 24) * Math.PI * 2;
      loop.push([1000 + 130 * Math.cos(t), 360 + 130 * Math.sin(t)]);
    }
    const app = (
      window as unknown as {
        __app: { canvas: { onStroke: (slide: string, stroke: unknown) => void } };
      }
    ).__app;
    app.canvas.onStroke("slide-1", { id: "L9", before: 0, pts: loop });
  });
  await expect(card(page)).toContainText("That's it.");
  await page.getByRole("button", { name: "See where you are" }).click();

  await expect(card(page)).toContainText("Here's where you are");
  await expect(card(page)).toContainText("From 3 quick questions. Nothing is scored.");
  await expect(page.locator(".end-row")).toHaveText([
    "What a vaccine carriesOne more look",
    "Why the second time is fasterSolid",
    "Where the germ isSolid",
  ]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save the board as a picture" }).click();
  expect((await download).suggestedFilename()).toMatch(/vaccines.*\.png$/);
  await expect(card(page)).toContainText("Saved. The picture is in your Downloads.");
  const checks = calls.filter(
    (call) => call.body.includes("3-question check") || call.body.includes("one short typed answer"),
  );
  expect(checks.map((call) => (JSON.parse(call.body) as { role: string }).role)).toEqual(["fast", "fast"]);
});

test("Skip the check goes straight to where you are, with the rest not checked", async ({ page }) => {
  await reachLesson(page);
  await page.evaluate(() => (window as unknown as { __app: { end: () => Promise<void> } }).__app.end());
  await expect(card(page)).toContainText("Before you go: 1 of 3", { timeout: 15_000 });
  await page.getByRole("button", { name: "Skip the check" }).click();
  await expect(page.locator(".end-row .end-tag")).toHaveText(["Not checked", "Not checked", "Not checked"]);
});

test("the cap: a 1 minute left pill, then 'Our time is up' and the same check", async ({ page }) => {
  await reachLesson(page, "&cap=25");
  await expect(page.locator("[data-minute]")).toContainText("1 minute left");
  await expect(card(page)).toContainText("Our time is up. Before you go: 1 of 3", { timeout: 40_000 });
  await expect(page.locator("[data-minute]")).toHaveCount(0);
});
