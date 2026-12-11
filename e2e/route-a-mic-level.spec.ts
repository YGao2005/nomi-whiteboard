import { expect, test, type Page } from "@playwright/test";

interface Room {
  cameras: boolean[];
  local: (track: MediaStreamTrack | null) => void;
}

declare global {
  interface Window {
    __levelRoom: Room;
    __voice: { play: (file: string) => Promise<void> };
  }
}

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

test.use({
  video: "off",
  viewport: { width: 1280, height: 800 },
  permissions: ["microphone", "camera"],
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
    ],
  },
});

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
    const room: Room = { cameras: [], local: () => undefined };
    window.__levelRoom = room;
    (window as unknown as { __talkerFeed: unknown }).__talkerFeed = {
      subscribe: () => () => undefined,
      close: () => undefined,
    };
    const camera = async () =>
      (await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0] ?? null;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: async () => {
          room.local(await camera());
        },
        send: () => undefined,
        leave: () => Promise.resolve(),
        setLocalVideo: (on: boolean) => {
          room.cameras.push(on);
          if (on)
            void camera().then((track) => {
              room.local(track);
            });
          else room.local(null);
        },
        onLocalVideo: (fn: Room["local"]) => {
          room.local = fn;
        },
        onMessage: () => undefined,
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
        startScreenShare: () => Promise.resolve(),
        stopScreenShare: () => undefined,
      });
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&fakemic=1&topic=gears#code=test-code-0000000000`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator(".nomi-notices-pill")).toBeVisible();
};

const heights = (page: Page) =>
  page
    .locator(".nomi-wave-bar")
    .evaluateAll((bars) => bars.map((bar) => parseFloat(getComputedStyle(bar).height)));

const STATUSES = ["thinking", "drawing", "talking", "listening", "waiting", "yourTurn"];

test("the mic bars follow the sent track in every lesson status, rest at silence, and give way to the mic-off icon", async ({
  page,
}) => {
  await open(page);
  const mic = page.locator(".nomi-dock-mic");
  const setDock = (state: object) =>
    page.evaluate((next) => {
      (window as unknown as { __app: { shell: { setDock: (s: object) => void } } }).__app.shell.setDock(next);
    }, state);
  await setDock({ running: true });
  for (const status of STATUSES) {
    await setDock({ status });
    await expect(mic).toHaveAttribute("data-state", "live");
    await expect(page.locator(".nomi-wave-bar")).toHaveCount(4);
    await expect.poll(async () => Math.max(...(await heights(page)))).toBeLessThanOrEqual(3.5);
    void page.evaluate(() => window.__voice.play("voices/answer.wav"));
    await expect.poll(async () => Math.max(...(await heights(page)))).toBeGreaterThan(6);
    await expect.poll(async () => Math.max(...(await heights(page)))).toBeLessThanOrEqual(3.5);
  }
  await mic.click();
  await expect(mic).toHaveAttribute("data-state", "muted");
  await expect(page.locator(".nomi-wave")).toHaveCount(0);
  await mic.click();
  await expect(page.locator(".nomi-wave-bar")).toHaveCount(4);
});

test("the self-view shows the camera track that arrived while joining, and again after off and on", async ({
  page,
}) => {
  await open(page);
  const self = page.locator(".nomi-self");
  const live = () =>
    page.locator(".nomi-self video").evaluate((video) => {
      const stream = (video as HTMLVideoElement).srcObject as MediaStream | null;
      return stream?.getVideoTracks().some((track) => track.readyState === "live") ?? false;
    });
  await expect(self).toBeVisible();
  await expect.poll(live).toBe(true);
  const face = await page.locator(".nomi-face-tile").boundingBox();
  const box = await self.boundingBox();
  expect(face && box && box.x >= face.x && box.y + box.height <= face.y + face.height).toBe(true);
  await page.locator(".nomi-notices-pill").click();
  const toggle = page
    .getByRole("dialog", { name: "What Nomi notices" })
    .getByRole("switch", { name: "Your face" });
  await toggle.click();
  await expect(self).toBeHidden();
  await toggle.click();
  await expect(self).toBeVisible();
  await expect.poll(live).toBe(true);
});
