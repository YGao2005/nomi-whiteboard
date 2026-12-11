import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";
import { Learner, browserArgs } from "./s6/learner";
import { SLOT_W } from "../src/canvas/slots";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const SLOT = SLOT_W;
const LEFT = { x: 198, y: 258, w: 264, h: 164 };
const RIGHT = { x: 818, y: 258, w: 264, h: 164 };

const reply = [
  "say: Here are two boxes.",
  "```js",
  "const A = { x: 200, y: 260, w: 260, h: 160 }, B = { x: 820, y: 260, w: 260, h: 160 };",
  'slide("Two boxes", 3);',
  'thing("left box", 3, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.strokeRect(A.x, A.y, A.w, A.h); K.tag(g, "eight apples", [A.x + A.w / 2, A.y + A.h / 2]); });',
  'thing("right box", 3, (g, t) => { g.strokeStyle = "#e07a1f"; g.lineWidth = 4; g.strokeRect(B.x, B.y, B.w, B.h); K.tag(g, "twelve apples", [B.x + B.w / 2, B.y + B.h / 2]); });',
  "```",
  "say: Look at both.",
  '<ask format="type">Which box has more?</ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Camera {
  x: number;
  y: number;
  zoom: number;
  left: number;
  top: number;
}

const framed = reply
  .replace(
    "const A = { x: 200, y: 260, w: 260, h: 160 }, B = { x: 820, y: 260, w: 260, h: 160 };",
    "const A = { x: 300, y: 390, w: 390, h: 240 }, B = { x: 1230, y: 390, w: 390, h: 240 };",
  )
  .replace('slide("Two boxes", 3);', 'slide("Two boxes", 3, { w: 1920, h: 1080 });')
  .replaceAll("g.lineWidth = 4;", "g.lineWidth = 6;");

const open = async (page: Page, text = reply): Promise<string[]> => {
  const bodies: string[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", (route) => {
    const body = route.request().postData() ?? "";
    const call = JSON.parse(body) as { messages: { content: string }[] };
    if (call.messages.at(-1)?.content.startsWith("KIND: ")) bodies.push(body);
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: frame(text),
    });
  });
  const learner = new Learner(page);
  await learner.start("lesson.html?voice=none&topic=prices&gw=https://gateway.invalid/demo");
  await learner.waitQuestion();
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "turn");
  return bodies;
};

const camera = (page: Page): Promise<Camera> =>
  page.locator(".viewport").evaluate((el) => ({
    x: Number(el.getAttribute("data-x")),
    y: Number(el.getAttribute("data-y")),
    zoom: Number(el.getAttribute("data-zoom")),
    left: el.getBoundingClientRect().left,
    top: el.getBoundingClientRect().top,
  }));

const zoomTo = async (page: Page, zoom: number): Promise<void> => {
  await page.mouse.move(640, 400);
  const now = (await camera(page)).zoom;
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -Math.log(zoom / now) * 100);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await camera(page)).zoom).toBeCloseTo(zoom, 1);
};

const bringToCentre = async (page: Page, world: Box): Promise<void> => {
  const view = await camera(page);
  const at = {
    x: (world.x + world.w / 2) * view.zoom + view.x + view.left,
    y: (world.y + world.h / 2) * view.zoom + view.y + view.top,
  };
  await page.mouse.wheel(at.x - 640, at.y - 330);
  await expect
    .poll(async () => {
      const next = await camera(page);
      return Math.round(Math.hypot(next.x - (view.x + 640 - at.x), next.y - (view.y + 330 - at.y)));
    })
    .toBeLessThan(2);
};

const penOn = async (page: Page): Promise<void> => {
  if ((await page.locator(".viewport").getAttribute("data-drag")) !== "pen") await page.keyboard.press("p");
};

const loopAround = async (page: Page, world: Box, margin: number): Promise<void> => {
  const view = await camera(page);
  const cx = (world.x + world.w / 2) * view.zoom + view.x + view.left;
  const cy = (world.y + world.h / 2) * view.zoom + view.y + view.top;
  const rx = (world.w / 2 + margin) * view.zoom;
  const ry = (world.h / 2 + margin) * view.zoom;
  await penOn(page);
  await page.mouse.move(cx + rx, cy);
  await page.mouse.down();
  for (let n = 1; n <= 24; n++) {
    const angle = (n / 24) * 2 * Math.PI;
    await page.mouse.move(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry);
  }
  await page.mouse.up();
};

const ringAt = async (page: Page, muted: boolean): Promise<Box> => {
  const ring = page.locator(muted ? ".nomi-ring-muted" : ".nomi-ring:not(.nomi-ring-muted)");
  await expect(ring).toBeVisible();
  return ring.evaluate((el) => {
    const style = (el as HTMLElement).style;
    return {
      x: parseFloat(style.left),
      y: parseFloat(style.top),
      w: parseFloat(style.width),
      h: parseFloat(style.height),
    };
  });
};

const askedAbout = async (page: Page, bodies: string[], expected: Box, slot: number): Promise<void> => {
  const ring = await ringAt(page, false);
  expect(ring.x).toBeCloseTo(slot + expected.x, 0);
  expect(ring.y).toBeCloseTo(expected.y, 0);
  expect(ring.w).toBeCloseTo(expected.w, 0);
  expect(ring.h).toBeCloseTo(expected.h, 0);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const circled = page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]').last();
  await expect(circled).toHaveAttribute("data-kind", "circle");
  await expect(circled.locator(".nomi-transcript-chip")).toHaveText("the left box");
  await expect(circled).toContainText("What is it?");
  await expect.poll(() => bodies.length).toBe(2);
  const prompt = (JSON.parse(bodies[1] ?? "{}") as { messages: { content: string }[] }).messages.at(
    -1,
  )?.content;
  expect(prompt).toContain("PERSON ANSWERED: I circled the left box. What is it?");
  expect(prompt).toContain("PERSON DID SINCE YOUR LAST TURN: added s1");
  expect(prompt).not.toContain("outside the view");
  expect(prompt).toMatch(/FOCUSED:\n/);
  expect(prompt).toMatch(/\bs1\b[^\n]*pen/);
};

test("a loop around a box at 50% zoom rings that box, names it, and reaches the tutor with the ink in view", async ({
  page,
}) => {
  const bodies = await open(page);
  await zoomTo(page, 0.5);
  await bringToCentre(page, LEFT);
  await loopAround(page, LEFT, 20);
  await askedAbout(page, bodies, LEFT, 0);
});

test("a loop around a box at 150% zoom rings that box, names it, and reaches the tutor with the ink in view", async ({
  page,
}) => {
  const bodies = await open(page);
  await zoomTo(page, 1.5);
  await bringToCentre(page, LEFT);
  await loopAround(page, LEFT, 20);
  await askedAbout(page, bodies, LEFT, 0);
});

test("a loop on a 1920 x 1080 slide rings the box where it shows and names it", async ({ page }) => {
  const bodies = await open(page, framed);
  await loopAround(page, LEFT, 20);
  await askedAbout(page, bodies, LEFT, 0);
});

test("a loop after a pan rings the box where it now is", async ({ page }) => {
  const bodies = await open(page);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(-230, 120);
  await expect.poll(async () => (await camera(page)).x).toBeGreaterThan(300);
  await loopAround(page, LEFT, 20);
  await askedAbout(page, bodies, LEFT, 0);
});

test("a loop on the second slide uses that slide's own place", async ({ page }) => {
  const bodies = await open(page);
  await loopAround(page, LEFT, 20);
  await expect(page.locator(".slot-label")).toHaveCount(2);
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "turn");
  const second = { x: SLOT + LEFT.x, y: LEFT.y, w: LEFT.w, h: LEFT.h };
  await bringToCentre(page, second);
  await loopAround(page, second, 20);
  await expect.poll(() => bodies.length).toBe(3);
  const ring = await ringAt(page, false);
  expect(ring.x).toBeCloseTo(SLOT + LEFT.x, 0);
  const prompt = (JSON.parse(bodies[2] ?? "{}") as { messages: { content: string }[] }).messages.at(
    -1,
  )?.content;
  expect(prompt).toContain("PERSON DID SINCE YOUR LAST TURN: added s");
  expect(prompt).not.toContain("outside the view");
});

const askedUnsure = async (page: Page, bodies: string[]): Promise<string> => {
  await page.getByRole("button", { name: "Transcript" }).click();
  await expect(
    page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]').last(),
  ).toContainText("I circled this. What is it?");
  await expect.poll(() => bodies.length).toBe(2);
  await expect(page.locator(".nomi-dock")).not.toContainText("can't tell");
  const prompt =
    (JSON.parse(bodies[1] ?? "{}") as { messages: { content: string }[] }).messages.at(-1)?.content ?? "";
  expect(prompt).toContain("PERSON ANSWERED: I circled this. What is it?");
  expect(prompt).toMatch(/\nCIRCLED: the ring \[[-\d,]+\] \(slide units\) /);
  expect(prompt).toMatch(/\bs1\b[^\n]*pen/);
  return prompt;
};

test("a loop around two equal boxes is a tie: one question, and the tutor gets both boxes to choose from", async ({
  page,
}) => {
  const bodies = await open(page);
  const both = { x: LEFT.x, y: LEFT.y, w: RIGHT.x + RIGHT.w - LEFT.x, h: LEFT.h };
  await loopAround(page, both, 20);
  await ringAt(page, true);
  const prompt = await askedUnsure(page, bodies);
  expect(prompt).toContain("is not clearly on one thing. Near it, best first: ");
  expect(prompt).toContain("left box [198,258,462,422]");
  expect(prompt).toContain("right box [818,258,1082,422]");
  expect(prompt).toContain("Name the likely one, or ask in one short line what they mean");
});

test("a loop around nothing still asks: a muted ring, no can't-tell chip, and the tutor gets the ring", async ({
  page,
}) => {
  const bodies = await open(page);
  const empty = { x: 540, y: 520, w: 200, h: 100 };
  await loopAround(page, empty, 10);
  const ring = await ringAt(page, true);
  expect(ring.w).toBeGreaterThan(empty.w);
  const prompt = await askedUnsure(page, bodies);
  expect(prompt).toMatch(
    /CIRCLED: the ring \[\d+,\d+,\d+,\d+\] \(slide units\) has none of your things inside it\. Nearest first: left box /,
  );
});
