import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";
import { browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const QUESTION = "One pedal turn pulls 40 teeth. How many times does the back gear turn?";

const gears = [
  "say: Here are two gears and a chain.",
  "```js",
  "const BIG = { x: 420, y: 360, r: 160 }, SMALL = { x: 900, y: 360, r: 80 };",
  'slide("Two gears and a chain", 3);',
  'thing("front gear", 3, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.beginPath(); g.arc(BIG.x, BIG.y, BIG.r, 0, 7); g.stroke(); K.tag(g, "40 teeth", [BIG.x, BIG.y]); });',
  'thing("back gear", 3, (g, t) => { g.strokeStyle = "#e07a1f"; g.lineWidth = 4; g.beginPath(); g.arc(SMALL.x, SMALL.y, SMALL.r, 0, 7); g.stroke(); K.tag(g, "20 teeth", [SMALL.x, SMALL.y]); });',
  "```",
  "say: The chain joins them.",
  `<ask format="choice">${QUESTION}<option>1</option><option>2</option><option>4</option></ask>`,
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

const sideTurn = [
  "say: Your two circles are a nice way to see it.",
  "```js",
  'part(2, (g, t) => { K.tag(g, "one tooth pushes one tooth", [640, 200]); });',
  "```",
  "say: Count the teeth on your small circle.",
  '<ask format="choice">Which one turns faster?<option>big</option><option>small</option></ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

const bridge = [
  "say: That's the whole trick: teeth are steps, and steps match.",
  `say: Back to the bike. ${QUESTION}`,
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

const pick = (user: string): string => {
  if (user.includes("RESUME POINT")) return bridge;
  if (user.includes("SIDE: yes")) return sideTurn;
  return gears;
};

const mock = async (page: Page): Promise<string[]> => {
  const calls: string[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as { messages: { content: string }[] };
    const user = body.messages.at(-1)?.content ?? "";
    if (user.startsWith("KIND: ")) calls.push(user);
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: frame(user.startsWith("KIND: ") ? pick(user) : "{}"),
    });
  });
  return calls;
};

const state = (page: Page) =>
  page.evaluate(() => {
    const app = (window as unknown as { __app: { controller: { state: Record<string, unknown> } } }).__app;
    const s = app.controller.state;
    return {
      lane: s["lane"] as string,
      questionOpen: s["questionOpen"] as boolean,
      options: s["options"] as string[],
      side: s["side"] as { n: number; from: string | null } | null,
      xp: s["xp"] as number,
    };
  });

const type = async (page: Page, text: string): Promise<void> => {
  const box = page.locator(".nomi-dock").getByRole("textbox").first();
  await box.fill(text);
  await box.press("Enter");
};

const lessonWithQuestion = async (page: Page): Promise<string[]> => {
  const calls = await mock(page);
  await page.goto(
    `lesson.html?voice=none&mode=auto&topic=${encodeURIComponent("Teach me how bike gears work")}&gw=https://gateway.invalid/demo`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  await expect.poll(async () => (await state(page)).questionOpen, { timeout: 30_000 }).toBe(true);
  return calls;
};

const drawLoopOnSide = async (page: Page): Promise<void> => {
  const side = page.locator(".slot-frame.slot-side").first();
  await expect(side).toBeVisible();
  await expect(page.locator(".viewport")).toHaveAttribute("data-drag", "pen");
  const box = await side.boundingBox();
  if (!box) throw new Error("no side frame box");
  const cx = box.x + box.width * 0.4;
  const cy = box.y + box.height * 0.5;
  const r = Math.min(box.width, box.height) * 0.15;
  await page.mouse.move(cx + r, cy);
  await page.mouse.down();
  for (let n = 1; n <= 24; n++) {
    const angle = (n / 24) * 2 * Math.PI;
    await page.mouse.move(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
  }
  await page.mouse.up();
};

test("let me draw opens a blank side frame under the lesson frame, arms the pen, and says one line with no model call", async ({
  page,
}) => {
  const calls = await lessonWithQuestion(page);
  const asked = calls.length;
  const main = await page.locator(".slot-frame").first().boundingBox();
  await type(page, "Wait, I don't get why the teeth matter. Let me draw this.");
  await expect.poll(async () => (await state(page)).side?.n).toBe(1);
  const side = await page.locator(".slot-frame.slot-side").first().boundingBox();
  expect(side && main && side.y > main.y + main.height).toBe(true);
  expect(side && main && Math.abs(side.x - main.x) < 2).toBe(true);
  await expect(page.locator(".nomi-dock").getByRole("button", { name: "Back to the lesson" })).toBeVisible();
  expect((await state(page)).questionOpen).toBe(false);
  await drawLoopOnSide(page);
  await expect(page.locator(".nomi-ring-muted")).toHaveCount(0);
  await expect(page.locator(".nomi-dock")).not.toContainText("I can't tell what you circled");
  await page.waitForTimeout(400);
  expect(calls).toHaveLength(asked);
});

test("a tangent goes back to the lesson: the held question comes back with its options after one bridge line", async ({
  page,
}) => {
  const calls = await lessonWithQuestion(page);
  await type(page, "Let me draw this.");
  await expect.poll(async () => (await state(page)).side?.n).toBe(1);
  await drawLoopOnSide(page);
  await type(page, "So this one turns once, and then?");
  await expect.poll(() => calls.at(-1) ?? "").toContain("SIDE: yes, side sketch turn 1");
  await expect.poll(async () => (await state(page)).lane).toBe("ready");
  await page.locator(".nomi-dock").getByRole("button", { name: "Back to the lesson" }).click();
  await expect.poll(() => calls.at(-1) ?? "").toContain(`RESUME POINT: the question "${QUESTION}"`);
  await expect.poll(async () => (await state(page)).lane, { timeout: 30_000 }).toBe("waiting");
  const after = await state(page);
  expect(after.questionOpen).toBe(true);
  expect(after.side).toBeNull();
  expect(after.options).toEqual(["1", "2", "4"]);
  await expect(page.locator('.slot-frame[data-current="true"]')).not.toHaveClass(/slot-side/);
  await expect(page.locator(".nomi-cue")).toHaveCount(0);
  await expect
    .poll(async () => {
      const main = await page.locator(".slot-frame:not(.slot-side)").first().boundingBox();
      return main !== null && main.y > 0 && main.y < 400;
    })
    .toBe(true);
});

test("a side turn never gets the held answer: the tutor is told, the side ask opens no question, and no grade or XP is given", async ({
  page,
}) => {
  const calls = await lessonWithQuestion(page);
  const xp = (await state(page)).xp;
  await type(page, "Can I show you something?");
  await expect.poll(async () => (await state(page)).side?.n).toBe(1);
  await type(page, "2");
  await expect.poll(() => calls.at(-1) ?? "").toContain("SIDE: yes");
  const side = calls.at(-1) ?? "";
  expect(side).toContain(
    `HELD QUESTION: ${QUESTION} (the person answers it after the side sketch: never answer it)`,
  );
  expect(side).toContain("PERSON ASKED: 2");
  expect(side).not.toContain("PERSON ANSWERED");
  expect(side).not.toContain("GRADE");
  await expect.poll(async () => (await state(page)).lane).toBe("ready");
  const now = await state(page);
  expect(now.questionOpen).toBe(false);
  expect(now.xp).toBe(xp);
});
