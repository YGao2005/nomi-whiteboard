import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";
import { Learner, browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const reply = [
  "say: Draw your design here.",
  "```js",
  'slide("Your design", 1);',
  'thing("frame", 1, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 2; g.strokeRect(40, 40, 1200, 640); });',
  "```",
  '<ask format="type">What did you draw?</ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

interface Lesson {
  page: Page;
  learner: Learner;
  prompts: string[];
}

const open = async (page: Page, text = reply): Promise<Lesson> => {
  const prompts: string[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", (route) => {
    const call = JSON.parse(route.request().postData() ?? "{}") as { messages: { content: string }[] };
    const last = call.messages.at(-1)?.content ?? "";
    if (last.startsWith("KIND: ")) prompts.push(last);
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: frame(text),
    });
  });
  const learner = new Learner(page);
  await learner.start("lesson.html?voice=none&topic=url%20shortener&gw=https://gateway.invalid/demo");
  await learner.waitQuestion();
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "turn");
  return { page, learner, prompts };
};

const shapes = (page: Page) => page.locator(".nomi-sketch-layer");

const tool = async (page: Page, name: string): Promise<void> => {
  await page.getByRole("button", { name, exact: true }).click();
};

const drag = async (page: Page, from: [number, number], to: [number, number]): Promise<void> => {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let n = 1; n <= 8; n++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * n) / 8, from[1] + ((to[1] - from[1]) * n) / 8);
  }
  await page.mouse.up();
};

const nextPrompt = async ({ learner, prompts }: Lesson, said: string): Promise<string> => {
  const before = prompts.length;
  await learner.type(said);
  await expect.poll(() => prompts.length).toBeGreaterThan(before);
  return prompts.at(-1) ?? "";
};

const label = async (page: Page, at: [number, number], text: string): Promise<void> => {
  await page.mouse.dblclick(at[0], at[1]);
  await expect(page.locator(".nomi-sketch-editor")).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect(page.locator(".nomi-sketch-editor")).toHaveCount(0);
};

test("every tool on the toolbar works: no Coming soon, no image, no frame", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-tip*='Coming soon']")).toHaveCount(0);
  await expect(page.locator(".nomi-toolbar .nomi-tool:disabled")).toHaveCount(0);
  for (const name of [
    "Lock",
    "Hand",
    "Selection",
    "Rectangle",
    "Diamond",
    "Ellipse",
    "Arrow",
    "Line",
    "Draw",
    "Text",
    "Eraser",
  ]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeEnabled();
  }
  for (const name of ["Image", "Frame"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "More tools" }).click();
  await expect(page.getByRole("button", { name: "Sticky note" })).toBeVisible();
});

test("two labelled boxes and an arrow from one to the other, drawn with the mouse", async ({ page }) => {
  await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await expect(page.getByRole("button", { name: "Selection", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await label(page, [460, 340], "app");
  await tool(page, "Rectangle");
  await drag(page, [760, 300], [920, 380]);
  await label(page, [840, 340], "cache");
  await tool(page, "Arrow");
  await drag(page, [500, 340], [800, 340]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "3");
  await expect(page.locator('.nomi-sketch-outlines g[data-kind="rect"]')).toHaveCount(2);
  await expect(page.locator(".nomi-sketch-label")).toHaveText(["app", "cache"]);
  const ends = await page
    .locator('.nomi-sketch-outlines g[data-kind="arrow"] polyline')
    .getAttribute("points");
  const [start, end] = (ends ?? "").split(" ").map((pair) => pair.split(",").map(Number));
  const boxes = await page
    .locator('.nomi-sketch-outlines g[data-kind="rect"] rect')
    .evaluateAll((nodes) =>
      nodes.map((node) => ({ x: Number(node.getAttribute("x")), w: Number(node.getAttribute("width")) })),
    );
  expect(start?.[0]).toBeCloseTo((boxes[0]?.x ?? 0) + (boxes[0]?.w ?? 0) + 6, 0);
  expect(end?.[0]).toBeCloseTo((boxes[1]?.x ?? 0) - 6, 0);
});

test("a box moves with the mouse and its bound arrow follows", async ({ page }) => {
  await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await tool(page, "Ellipse");
  await drag(page, [760, 300], [920, 380]);
  await tool(page, "Arrow");
  await drag(page, [500, 340], [800, 340]);
  const box = page.locator('.nomi-sketch-outlines g[data-kind="rect"] rect');
  const arrow = page.locator('.nomi-sketch-outlines g[data-kind="arrow"] polyline');
  const top = Number(await box.getAttribute("y"));
  const before = await arrow.getAttribute("points");
  await page.keyboard.press("Escape");
  await drag(page, [420, 320], [420, 520]);
  await expect.poll(async () => Number(await box.getAttribute("y")) - top).toBeGreaterThan(100);
  expect(await arrow.getAttribute("points")).not.toEqual(before);
});

test("a selected shape goes with the Delete button or the Delete key", async ({ page }) => {
  await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await tool(page, "Line");
  await drag(page, [700, 300], [900, 420]);
  await page.mouse.click(460, 300);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await page.mouse.click(800, 360);
  await page.keyboard.press("Delete");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
});

test("undo takes the last shape away and redo brings it back, from the view bar with the mouse and with the keys", async ({
  page,
}) => {
  await open(page);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await expect(undo).toBeDisabled();
  await tool(page, "Diamond");
  await drag(page, [400, 300], [560, 420]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
});

test("the text tool places a label where you click; Enter or Esc keeps it, and an empty one is dropped", async ({
  page,
}) => {
  await open(page);
  await tool(page, "Text");
  await page.mouse.click(420, 320);
  await expect(page.locator(".nomi-sketch-editor")).toBeFocused();
  await page.keyboard.type("users");
  await page.keyboard.press("Enter");
  await tool(page, "Text");
  await page.mouse.click(820, 320);
  await page.keyboard.type("database");
  await page.keyboard.press("Escape");
  await tool(page, "Text");
  await page.mouse.click(620, 480);
  await page.keyboard.press("Escape");
  await expect(shapes(page)).toHaveAttribute("data-shapes", "2");
  await expect(page.locator(".nomi-sketch-text")).toHaveText(["users", "database"]);
});

test("stroke colour, width and style from the properties panel reach the shape", async ({ page }) => {
  await open(page);
  await tool(page, "Ellipse");
  await page.getByRole("button", { name: "Red ink" }).click();
  await page.getByRole("button", { name: "Bold" }).click();
  await page.getByRole("button", { name: "Dashed line" }).click();
  await drag(page, [400, 300], [600, 420]);
  const outline = page.locator('.nomi-sketch-outlines g[data-kind="ellipse"] ellipse');
  await expect(outline).toHaveAttribute("stroke-width", "5");
  await expect(outline).toHaveAttribute("stroke-dasharray", /\d/);
  await expect(outline).toHaveAttribute("stroke", "var(--nomi-error)");
  await page.getByRole("button", { name: "Blue ink" }).click();
  await expect(outline).toHaveAttribute("stroke", "var(--nomi-link)");
});

test("a sticky note with a click opens for typing and keeps its words", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "More tools" }).click();
  await page.getByRole("button", { name: "Sticky note" }).click();
  await page.mouse.click(500, 320);
  await expect(page.locator(".nomi-sketch-editor")).toBeFocused();
  await page.keyboard.type("short links");
  await page.keyboard.press("Enter");
  await expect(page.locator('.nomi-sketch-outlines g[data-kind="note"]')).toHaveCount(1);
  await expect(page.locator(".nomi-sketch-label")).toHaveText(["short links"]);
});

test("the tool keys pick tools, and Lock keeps a tool after one use", async ({ page }) => {
  await open(page);
  await page.locator(".viewport").focus();
  await page.keyboard.press("r");
  await expect(page.getByRole("button", { name: "Rectangle", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("q");
  await expect(page.getByRole("button", { name: "Lock", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await drag(page, [380, 300], [500, 380]);
  await drag(page, [700, 300], [820, 380]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "2");
  await expect(page.getByRole("button", { name: "Rectangle", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("v");
  await expect(page.getByRole("button", { name: "Selection", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

const runtimeInk = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const frame = document.querySelector<HTMLIFrameElement>(".world iframe")?.contentWindow as unknown as {
      board: { test: { paths: () => Promise<{ ink: { id: string }[] }> } };
    };
    const { ink } = await frame.board.test.paths();
    return ink.map((stroke) => stroke.id);
  });

const scribble = async (page: Page, x: number, y: number): Promise<void> => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let n = 1; n <= 12; n++) await page.mouse.move(x + n * 14, y + (n % 2 === 0 ? 0 : 24));
  await page.mouse.up();
};

test("a pen stroke is undone and redone on the slide itself", async ({ page }) => {
  await open(page);
  await tool(page, "Draw");
  await scribble(page, 420, 300);
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => runtimeInk(page)).toEqual([]);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toBeDisabled();
});

test("the eraser takes away the person's shapes and pen strokes it touches, and Nomi's slide stays", async ({
  page,
}) => {
  await open(page);
  await tool(page, "Rectangle");
  await drag(page, [380, 300], [540, 380]);
  await tool(page, "Text");
  await page.mouse.click(760, 330);
  await page.keyboard.type("keep me");
  await page.keyboard.press("Enter");
  await tool(page, "Draw");
  await scribble(page, 420, 450);
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
  const nomi = (await page.locator(".world iframe").count()) + (await page.locator(".slot-frame").count());
  await tool(page, "Eraser");
  await expect(page.locator(".viewport")).toHaveAttribute("data-drag", "erase");
  await drag(page, [460, 290], [460, 470]);
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
  await expect.poll(() => runtimeInk(page)).toEqual([]);
  await expect(page.locator(".nomi-sketch-text")).toHaveText(["keep me"]);
  await expect(page.getByRole("button", { name: "Eraser", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect((await page.locator(".world iframe").count()) + (await page.locator(".slot-frame").count())).toBe(
    nomi,
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "3");
  await expect.poll(() => runtimeInk(page)).toEqual(["L1"]);
});

const gears = [
  "say: Here are two gears.",
  "```js",
  'slide("Gears", 2);',
  'thing("front gear", 2, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 6; g.strokeRect(200, 260, 260, 160); });',
  'thing("back gear", 2, (g, t) => { g.strokeStyle = "#e07a1f"; g.lineWidth = 6; g.strokeRect(820, 260, 260, 160); });',
  "```",
  '<ask format="type">Which gear turns faster?</ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

const inkIn = (page: Page, box: { x: number; y: number; w: number; h: number }): Promise<number> =>
  page.evaluate(async (b) => {
    const frame = document.querySelector<HTMLIFrameElement>(".world iframe")?.contentWindow as unknown as {
      board: { pixels: () => Promise<{ data: Uint8ClampedArray; width: number; height: number }> };
    };
    const { data, width, height } = await frame.board.pixels();
    const scale = width / 1280;
    const top = (height - 720 * scale) / 2;
    let count = 0;
    for (let y = Math.round(top + b.y * scale); y < Math.round(top + (b.y + b.h) * scale); y++) {
      for (let x = Math.round(b.x * scale); x < Math.round((b.x + b.w) * scale); x++) {
        const at = (y * width + x) * 4;
        const [r, g, bl] = [data[at] ?? 255, data[at + 1] ?? 255, data[at + 2] ?? 255];
        if (Math.abs(r - bl) > 60 || r + g + bl < 400) count++;
      }
    }
    return count;
  }, box);

const centreOf = async (page: Page, slide: { x: number; y: number }): Promise<[number, number]> =>
  page.locator(".viewport").evaluate((el, at) => {
    const r = el.getBoundingClientRect();
    const zoom = Number(el.getAttribute("data-zoom"));
    return [
      r.left + Number(el.getAttribute("data-x")) + at.x * zoom,
      r.top + Number(el.getAttribute("data-y")) + at.y * zoom,
    ] as [number, number];
  }, slide);

test("Nomi's drawn thing is selected, dragged and deleted as a whole; undo and redo cover it; the tutor hears the slide changed", async ({
  page,
}) => {
  const lesson = await open(page, gears);
  const FRONT = { x: 200, y: 260, w: 260, h: 160 };
  const MOVED = { x: 200, y: 460, w: 260, h: 160 };
  await expect.poll(() => inkIn(page, FRONT), { timeout: 40_000 }).toBeGreaterThan(200);
  const start = await centreOf(page, { x: 330, y: 340 });
  await expect(async () => {
    await page.mouse.click(start[0], start[1]);
    await expect(shapes(page)).toHaveAttribute("data-selected", "thing:t1s1:front gear", { timeout: 500 });
  }).toPass();
  const end = await centreOf(page, { x: 330, y: 540 });
  await drag(page, start, end);
  await expect.poll(() => inkIn(page, MOVED), { timeout: 40_000 }).toBeGreaterThan(200);
  await expect.poll(() => inkIn(page, FRONT), { timeout: 40_000 }).toBeLessThan(50);
  const moved = await nextPrompt(lesson, "I moved the front gear");
  expect(moved).toContain("the person changed or deleted it");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => inkIn(page, FRONT), { timeout: 40_000 }).toBeGreaterThan(200);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => inkIn(page, MOVED), { timeout: 40_000 }).toBeGreaterThan(200);
  await page.mouse.click(end[0], end[1]);
  await page.keyboard.press("Delete");
  await expect.poll(() => inkIn(page, MOVED), { timeout: 40_000 }).toBeLessThan(50);
  const back = await centreOf(page, { x: 950, y: 340 });
  await expect(async () => {
    await page.mouse.click(back[0], back[1]);
    await expect(shapes(page)).toHaveAttribute("data-selected", "thing:t1s1:back gear", { timeout: 500 });
  }).toPass();
  await page.keyboard.press("Escape");
  await page.mouse.dblclick(back[0], back[1]);
  await expect(page.locator(".nomi-sketch-editor")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => inkIn(page, MOVED), { timeout: 40_000 }).toBeGreaterThan(200);
});

test("Zoom to selection fits the selected shape, not the whole slide", async ({ page }) => {
  await open(page);
  await tool(page, "Rectangle");
  await drag(page, [600, 360], [680, 400]);
  const before = Number(await page.locator(".viewport").getAttribute("data-zoom"));
  await page.getByRole("button", { name: "Board menu" }).click();
  await page.getByRole("menuitem", { name: "Zoom to selection" }).click();
  await expect
    .poll(async () => Number(await page.locator(".viewport").getAttribute("data-zoom")))
    .toBeGreaterThan(before * 1.4);
});
