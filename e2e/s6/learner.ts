import { expect, type Locator, type Page } from "@playwright/test";

export const browserArgs = [
  "--enable-unsafe-swiftshader",
  "--use-angle=swiftshader",
  "--hide-scrollbars",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];

export interface LessonState {
  questionOpen: boolean;
  lane: string;
  status: string;
  caption: string;
  options: unknown[];
}

type AppWindow = { __app?: { controller: { state: LessonState; answer: (text: string) => void } } };

export class Learner {
  constructor(readonly page: Page) {}

  get box(): Locator {
    return this.page.locator(".nomi-dock").getByPlaceholder("Answer, or ask anything");
  }

  get caption(): Locator {
    return this.page.locator(".nomi-dock-caption");
  }

  async start(url: string): Promise<void> {
    await this.page.goto(url);
    await expect(this.page.getByRole("region", { name: "Start a lesson" })).toBeVisible();
    await this.page.getByRole("button", { name: "Start lesson" }).click();
    await expect(this.page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  }

  state(): Promise<LessonState> {
    return this.page.evaluate(() => {
      const app = (window as unknown as AppWindow).__app;
      if (!app) throw new Error("no __app");
      const s = app.controller.state;
      return {
        questionOpen: s.questionOpen,
        lane: s.lane,
        status: s.status,
        caption: s.caption,
        options: s.options,
      };
    });
  }

  async waitQuestion(timeout = 90_000): Promise<void> {
    await expect.poll(async () => (await this.state()).questionOpen, { timeout }).toBe(true);
  }

  async type(text: string): Promise<void> {
    await this.box.fill(text);
    await this.box.press("Enter");
  }

  async hint(): Promise<void> {
    await this.page.getByRole("button", { name: "Get a hint" }).click();
  }

  async chip(label: string | RegExp): Promise<void> {
    await this.page
      .getByRole("group", { name: "Answers to pick" })
      .getByRole("button", { name: label })
      .first()
      .click();
  }

  async pen(): Promise<void> {
    await this.page.getByRole("button", { name: "Draw your answer" }).click();
    const board = this.page.locator(".viewport");
    const at = await board.boundingBox();
    if (!at) throw new Error("no board box");
    const cx = at.x + at.width / 2;
    const cy = at.y + at.height / 3;
    await this.page.mouse.move(cx - 80, cy);
    await this.page.mouse.down();
    await this.page.mouse.move(cx, cy - 60, { steps: 8 });
    await this.page.mouse.move(cx + 80, cy, { steps: 8 });
    await this.page.mouse.up();
    await this.page.getByRole("button", { name: "Send your drawing" }).click({ timeout: 5000 });
  }

  async transcript(): Promise<void> {
    await this.page.getByRole("button", { name: "Transcript" }).click();
    await expect(this.page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  }

  async mute(): Promise<void> {
    await this.page.keyboard.press("m");
  }

  async view(): Promise<{ x: number; y: number; zoom: number }> {
    const d = await this.page
      .locator(".viewport")
      .evaluate((el) => Object.fromEntries(Object.entries((el as HTMLElement).dataset)));
    return { x: Number(d["x"]), y: Number(d["y"]), zoom: Number(d["zoom"]) };
  }

  async wheelPan(dx: number, dy: number): Promise<void> {
    await this.page.mouse.move(900, 300);
    await this.page.mouse.wheel(dx, dy);
  }

  async pinchZoom(deltaY: number): Promise<void> {
    await this.page.mouse.move(640, 300);
    await this.page.keyboard.down("Control");
    await this.page.mouse.wheel(0, deltaY);
    await this.page.keyboard.up("Control");
  }

  async endLesson(): Promise<void> {
    await this.page.getByRole("button", { name: "Lesson menu" }).click();
    await this.page.getByRole("menuitem", { name: "End lesson" }).click();
    await this.page.getByRole("button", { name: "End lesson" }).click();
    await expect(this.page.locator("#app")).toHaveAttribute("data-app", "ended", { timeout: 15_000 });
  }
}
