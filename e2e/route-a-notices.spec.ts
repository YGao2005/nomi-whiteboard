import { expect, test, type Page } from "@playwright/test";

interface PerceptionRoom {
  shared: number;
  unshared: number;
  cameras: boolean[];
  emit: (data: unknown) => void;
}

interface AppHandle {
  __app: { call: { phase: string } | null; canvas: { onPen?: (down: boolean) => void } };
}

declare global {
  interface Window {
    __perceptionRoom: PerceptionRoom;
  }
}

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const open = async (page: Page): Promise<void> => {
  await page.route(`${GATEWAY}/**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (request.url().endsWith("/tavus/start")) {
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "c1",
          conversation_url: "https://room.test/r",
          max_seconds: 120,
          call_token: "tok-1",
          channel: "nomi-tavus-test",
        }),
      });
    }
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
    const room: PerceptionRoom = { shared: 0, unshared: 0, cameras: [], emit: () => undefined };
    window.__perceptionRoom = room;
    (window as unknown as { __talkerFeed: unknown }).__talkerFeed = {
      subscribe: () => () => undefined,
      close: () => undefined,
    };
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: () => undefined,
        leave: () => Promise.resolve(),
        setLocalVideo: (on: boolean) => {
          room.cameras.push(on);
        },
        onLocalVideo: () => undefined,
        onMessage: (fn: PerceptionRoom["emit"]) => {
          room.emit = fn;
        },
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
        startScreenShare: () => {
          room.shared += 1;
          return Promise.resolve();
        },
        stopScreenShare: () => {
          room.unshared += 1;
        },
      });
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&topic=gears#code=test-code-0000000000`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as AppHandle).__app.call?.phase))
    .toBe("live");
  await expect(page.locator(".nomi-notices-pill")).toBeVisible();
};

const perceive = (page: Page, name: string, cue: string) =>
  page.evaluate(
    ([tool, text]) => {
      window.__perceptionRoom.emit({
        message_type: "conversation",
        event_type: "conversation.perception_tool_call",
        conversation_id: "c1",
        properties: { name: tool, arguments: JSON.stringify({ cue: text, change: text }) },
      });
    },
    [name, cue],
  );

const chip = (page: Page) => page.locator(".nomi-notices-chip");
const recent = (page: Page) => page.locator(".nomi-notices-recent");
const toggle = async (page: Page, name: string) => {
  const panel = page.getByRole("dialog", { name: "What Nomi notices" });
  if (await panel.isHidden()) await page.locator(".nomi-notices-pill").click();
  await panel.getByRole("switch", { name }).click();
};

test.use({ viewport: { width: 1280, height: 800 } });

test("the board switch stops the screen share and starts it again", async ({ page }) => {
  await open(page);
  await expect.poll(() => page.evaluate(() => window.__perceptionRoom.shared)).toBe(1);
  await toggle(page, "The board");
  await expect.poll(() => page.evaluate(() => window.__perceptionRoom.unshared)).toBe(1);
  await expect(page.locator('.nomi-notices-glyph[data-notice="board"]')).toHaveAttribute("data-on", "false");
  await toggle(page, "The board");
  await expect.poll(() => page.evaluate(() => window.__perceptionRoom.shared)).toBe(2);
  expect(await page.evaluate(() => window.__perceptionRoom.unshared)).toBe(1);
  await page.locator("[data-stop-face]").click();
  await expect.poll(() => page.evaluate(() => window.__perceptionRoom.unshared)).toBe(2);
});

test("a raised hand shows the fixed chip and a Just now line, never Raven's words", async ({ page }) => {
  await open(page);
  await perceive(page, "nomi_learner_cue", "learner has a hand up and looks puzzled");
  await page.waitForTimeout(300);
  await expect(chip(page)).toBeEmpty();
  await perceive(page, "nomi_learner_cue", "learner has a hand up and looks puzzled");
  await expect(chip(page)).toContainText("You raised your hand");
  await expect(chip(page)).not.toContainText("puzzled");
  await page.locator(".nomi-notices-pill").click();
  await expect(recent(page)).toContainText("You raised your hand");
  await expect(recent(page)).not.toContainText("puzzled");
});

test("a mark on the board shows the fixed board phrase", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { canvas } = (window as unknown as AppHandle).__app;
    canvas.onPen?.(true);
    canvas.onPen?.(false);
  });
  await perceive(page, "nomi_board_cue", "circled the second gear");
  await expect(chip(page)).toContainText("Saw your mark on the board");
  await expect(chip(page)).not.toContainText("gear");
});

test("a camera notice while the face switch is off is ignored", async ({ page }) => {
  await open(page);
  await toggle(page, "Your face");
  await expect.poll(() => page.evaluate(() => window.__perceptionRoom.cameras)).toEqual([false]);
  await perceive(page, "nomi_learner_cue", "learner raises a hand");
  await page.waitForTimeout(500);
  await expect(chip(page)).toBeEmpty();
  await toggle(page, "Your face");
  await perceive(page, "nomi_learner_cue", "learner raises a hand");
  await perceive(page, "nomi_learner_cue", "learner raises a hand");
  await expect(chip(page)).toContainText("You raised your hand");
});

test("voice and other camera notices show nothing", async ({ page }) => {
  await open(page);
  await perceive(page, "nomi_voice_cue", "speaking quickly and sounding excited");
  await perceive(page, "nomi_learner_cue", "learner is smiling");
  await page.waitForTimeout(500);
  await expect(chip(page)).toBeEmpty();
  await page.locator(".nomi-notices-pill").click();
  await expect(recent(page)).toBeHidden();
});
