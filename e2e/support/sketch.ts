import { expect, type Page } from "@playwright/test";
import { frame } from "./sse";
import { Learner } from "../s6/learner";

export const reply = [
  "say: Draw your design here.",
  "```js",
  'slide("Your design", 1);',
  'thing("frame", 1, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 2; g.strokeRect(40, 40, 1200, 640); });',
  "```",
  '<ask format="type">What did you draw?</ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

export interface Lesson {
  page: Page;
  learner: Learner;
  prompts: string[];
}

export const open = async (page: Page, text = reply): Promise<Lesson> => {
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

export const shapes = (page: Page) => page.locator(".nomi-sketch-layer");

export const tool = async (page: Page, name: string): Promise<void> => {
  await page.getByRole("button", { name, exact: true }).click();
};

export const drag = async (page: Page, from: [number, number], to: [number, number]): Promise<void> => {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let n = 1; n <= 8; n++) {
    await page.mouse.move(from[0] + ((to[0] - from[0]) * n) / 8, from[1] + ((to[1] - from[1]) * n) / 8);
  }
  await page.mouse.up();
};

export const nextPrompt = async ({ learner, prompts }: Lesson, said: string): Promise<string> => {
  const before = prompts.length;
  await learner.type(said);
  await expect.poll(() => prompts.length).toBeGreaterThan(before);
  return prompts.at(-1) ?? "";
};

export const label = async (page: Page, at: [number, number], text: string): Promise<void> => {
  await page.mouse.dblclick(at[0], at[1]);
  await expect(page.locator(".nomi-sketch-editor")).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await expect(page.locator(".nomi-sketch-editor")).toHaveCount(0);
};

export const runtimeInk = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const frame = document.querySelector<HTMLIFrameElement>(".world iframe")?.contentWindow as unknown as {
      board: { test: { paths: () => Promise<{ ink: { id: string }[] }> } };
    };
    const { ink } = await frame.board.test.paths();
    return ink.map((stroke) => stroke.id);
  });

export const scribble = async (page: Page, x: number, y: number): Promise<void> => {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let n = 1; n <= 12; n++) await page.mouse.move(x + n * 14, y + (n % 2 === 0 ? 0 : 24));
  await page.mouse.up();
};
