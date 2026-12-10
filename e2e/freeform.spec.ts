import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";
import { browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const ASK = "Help me design a URL shortener";

const grow = [
  "say: Sure, I'll sketch it out, and you can draw on it too.",
  "```js",
  "const APP = { x: 520, y: 300, w: 240, h: 120 };",
  'thing("app", 2, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.strokeRect(APP.x, APP.y, APP.w, APP.h); K.tag(g, "app server", [APP.x + APP.w / 2, APP.y + APP.h / 2]); });',
  "```",
  "say: The app server turns long links into short ones.",
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

const teach = [
  "say: OK, step by step.",
  "```js",
  'slide("Base 62", 2);',
  'thing("digits", 2, (g, t) => { K.tag(g, "0-9 a-z A-Z", [640, 360]); });',
  "```",
  "say: Base 62 has sixty-two digits.",
  '<ask format="choice">What is 62 in base 62?<option>10</option><option>62</option></ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

interface Call {
  user: string;
}

const prompts = async (page: Page, pick: (user: string) => string): Promise<Call[]> => {
  const calls: Call[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as { messages: { content: string }[] };
    const user = body.messages.at(-1)?.content ?? "";
    if (!user.startsWith("KIND: ")) {
      return route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream" },
        body: frame("{}"),
      });
    }
    calls.push({ user });
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: frame(pick(user)),
    });
  });
  return calls;
};

const start = async (page: Page, topic: string): Promise<void> => {
  await page.goto(
    `lesson.html?voice=none&mode=auto&topic=${encodeURIComponent(topic)}&gw=https://gateway.invalid/demo`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
};

const ui = (page: Page) =>
  page.evaluate(() => {
    const app = (window as unknown as { __app: { controller: { state: Record<string, unknown> } } }).__app;
    const s = app.controller.state;
    return {
      lane: s["lane"] as string,
      stage: s["stage"] as string,
      questionOpen: s["questionOpen"] as boolean,
      composerPrompt: s["composerPrompt"] as string,
      frames: (s["frames"] as { id: string; under: string | null }[]).map((f) => f.id),
      transcript: (s["transcript"] as { who: string; text: string }[]).map((l) => `${l.who}: ${l.text}`),
    };
  });

const type = async (page: Page, text: string): Promise<void> => {
  const box = page.locator(".nomi-dock").getByRole("textbox").first();
  await box.fill(text);
  await box.press("Enter");
};

const penOn = async (page: Page): Promise<void> => {
  if ((await page.locator(".viewport").getAttribute("data-drag")) !== "pen") await page.keyboard.press("p");
};

const loop = async (page: Page, cx: number, cy: number, r: number): Promise<void> => {
  await penOn(page);
  await page.mouse.move(cx + r, cy);
  await page.mouse.down();
  for (let n = 1; n <= 24; n++) {
    const angle = (n / 24) * 2 * Math.PI;
    await page.mouse.move(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r * 0.6);
  }
  await page.mouse.up();
};

const boardCentre = async (page: Page): Promise<{ x: number; y: number }> => {
  const frameBox = await page.locator(".slot-frame").first().boundingBox();
  if (!frameBox) throw new Error("no frame");
  return { x: frameBox.x + frameBox.width * 0.25, y: frameBox.y + frameBox.height * 0.7 };
};

test("a free board opens on a blank page that the person draws on before Nomi, and Nomi grows that page", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: Call[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as { messages: { content: string }[] };
    const user = body.messages.at(-1)?.content ?? "";
    if (user.startsWith("KIND: ")) {
      calls.push({ user });
      if (calls.length === 1) await held;
    }
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: frame(user.startsWith("KIND: ") ? grow : "{}"),
    });
  });
  await start(page, ASK);
  await expect(page.locator(".slot-label")).toHaveCount(1);
  await expect(page.locator(".slot-label").first()).toContainText(ASK);
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]?.user).toContain("SESSION: free");
  expect(calls[0]?.user).toContain(
    "SLIDES: grow the open page; end when the request is done, with no question unless you must ask one.",
  );
  expect(calls[0]?.user).toContain(`PERSON ASKED: ${ASK}`);
  expect(calls[0]?.user).toContain(`PREVIOUS SLIDE: page1 "${ASK}" (can go on: yes)`);
  const at = await boardCentre(page);
  await loop(page, at.x, at.y, 40);
  await expect(page.locator(".nomi-ring-muted")).toHaveCount(0);
  await expect(page.locator(".nomi-dock")).not.toContainText("I can't tell what you circled");
  release();
  await expect.poll(async () => (await ui(page)).lane).toBe("ready");
  await expect(page.locator(".slot-label")).toHaveCount(1);
  expect((await ui(page)).questionOpen).toBe(false);
  await type(page, "what if I put a cache here");
  await expect.poll(() => calls.length).toBe(2);
  const second = calls[1]?.user ?? "";
  expect(second).toContain("PERSON ASKED: what if I put a cache here");
  expect(second).toContain(`PREVIOUS SLIDE: page1 "${ASK}" (can go on: yes)`);
  expect(second).toContain("<ink>");
  expect((await ui(page)).composerPrompt).toBe("Ask Nomi, or tell it what to draw");
});

test("teach me this properly turns a free board into a lesson, and let's just sketch turns it back with no model call", async ({
  page,
}) => {
  const calls = await prompts(page, (user) => (user.includes("SESSION: lesson") ? teach : grow));
  await start(page, ASK);
  await expect.poll(async () => (await ui(page)).lane).toBe("ready");
  await type(page, "teach me base 62 properly");
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]?.user).toContain("KIND: teach");
  expect(calls[1]?.user).toContain("SESSION: lesson");
  expect(calls[1]?.user).toContain("CONCEPT: base 62");
  await expect.poll(async () => (await ui(page)).questionOpen).toBe(true);
  await type(page, "let's just sketch");
  await expect.poll(async () => (await ui(page)).stage).toBe("free");
  const after = await ui(page);
  expect(after.questionOpen).toBe(false);
  await expect
    .poll(async () => (await ui(page)).transcript.join("\n"))
    .toContain("Sure, no more questions. Tell me what to draw.");
  await page.waitForTimeout(500);
  expect(calls).toHaveLength(2);
});

test("a start that asks to be taught begins a lesson, not a free board", async ({ page }) => {
  const calls = await prompts(page, () => teach);
  await start(page, "Teach me supply and demand");
  await expect.poll(() => calls.length).toBeGreaterThan(0);
  expect(calls[0]?.user).toContain("SESSION: lesson");
  expect(calls[0]?.user).not.toContain("PREVIOUS SLIDE: page1");
});
