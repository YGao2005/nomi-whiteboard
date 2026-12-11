import { expect, test, type Page } from "@playwright/test";

interface ShareRoom {
  shared: { kinds: string[]; stream: MediaStream }[];
  unshared: number;
  emit: (data: unknown) => void;
}

declare global {
  interface Window {
    __share: ShareRoom;
  }
}

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const prepare = async (page: Page, query = "") => {
  await page.route(`${GATEWAY}/**`, async (route) => {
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
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (u: SpeechSynthesisUtterance) => {
          setTimeout(() => {
            u.onend?.(new Event("end") as SpeechSynthesisEvent);
          }, 30);
        },
        cancel: () => undefined,
        speaking: false,
      },
    });
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
    const room: ShareRoom = { shared: [], unshared: 0, emit: () => undefined };
    window.__share = room;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: () => undefined,
        leave: () => Promise.resolve(),
        onMessage: (fn: (d: unknown) => void) => {
          room.emit = fn;
        },
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
        startScreenShare: (stream: MediaStream) => {
          room.shared.push({ kinds: stream.getTracks().map((track) => track.kind), stream });
          return Promise.resolve();
        },
        stopScreenShare: () => {
          room.unshared += 1;
        },
      });
    (window as unknown as { __talkerFeed: unknown }).__talkerFeed = {
      subscribe: () => () => undefined,
      close: () => undefined,
    };
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&video=0&topic=gears${query}#code=test-code-0000000000`,
  );
};

const start = async (page: Page) => {
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __app: { call?: { phase: string } } }).__app.call?.phase),
    )
    .toBe("live");
  await page.evaluate(() => {
    window.__share.emit({
      message_type: "conversation",
      event_type: "system.pal_present",
      conversation_id: "c1",
      properties: {},
    });
  });
};

const marks = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __app: { marks: () => { name: string }[] } }).__app
      .marks()
      .map((mark) => mark.name),
  );

test.use({ viewport: { width: 1280, height: 800 } });

test("route A shares the board as a screen share after the join, and stops it when the call ends", async ({
  page,
}) => {
  await prepare(page);
  await start(page);
  await expect.poll(() => page.evaluate(() => window.__share.shared.length)).toBe(1);
  expect(await page.evaluate(() => window.__share.shared[0]?.kinds)).toEqual(["video"]);
  expect(await page.evaluate(() => window.__share.unshared)).toBe(0);
  await page.locator("[data-stop-face]").click();
  await expect.poll(() => page.evaluate(() => window.__share.unshared)).toBe(1);
  await expect
    .poll(() =>
      page.evaluate(() => window.__share.shared[0]?.stream.getTracks().map((track) => track.readyState)),
    )
    .toEqual(["ended"]);
});

test("?board=0 shares nothing", async ({ page }) => {
  await prepare(page, "&board=0");
  await start(page);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__share.shared.length)).toBe(0);
  expect(await marks(page)).not.toContain("board-share");
});
