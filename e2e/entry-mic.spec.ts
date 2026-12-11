import { expect, test, type Page } from "@playwright/test";
import { TURN } from "./faults/kit";
import { frame } from "./support/sse";

test.use({ viewport: { width: 1280, height: 800 } });

const GW = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

type Mic = "allow" | "wait" | "NotAllowedError" | "NotFoundError";

interface Rig {
  asked: number;
  allow: () => void;
  next: Mic;
  camera: boolean;
  joined: { audio: string; video: boolean }[];
}

declare global {
  interface Window {
    __mic: Rig;
  }
}

const rig = async (
  page: Page,
  first: Mic,
  permission: PermissionState = "prompt",
  cameraPermission: PermissionState = permission,
) => {
  const calls: { path: string; at: number; body: string }[] = [];
  await page.route(`${GW}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = request.url().replace(GW, "");
    calls.push({ path, at: Date.now(), body: request.postData() ?? "" });
    if (path === "/status")
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: "application/json",
        body: '{"ai":true,"tavus":true,"lessons_left":3}',
      });
    if (path === "/tavus/start")
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "c1",
          conversation_url: "https://room.test/r",
          max_seconds: 150,
          call_token: "t1",
          channel: "ch1",
        }),
      });
    if (path === "/ai/chat")
      return route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "text/event-stream" },
        body: frame(TURN),
      });
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript(
    ([mode, state, cameraState]) => {
      const mic: Rig = { asked: 0, allow: () => undefined, next: mode as Mic, camera: true, joined: [] };
      window.__mic = mic;
      const track = () => {
        const context = new AudioContext();
        return context.createMediaStreamDestination().stream;
      };
      Object.defineProperty(navigator, "mediaDevices", {
        value: {
          getUserMedia: (constraints: MediaStreamConstraints) => {
            if (constraints.video && !mic.camera)
              return Promise.reject(new DOMException("no", "NotFoundError"));
            mic.asked += 1;
            const now = mic.next;
            if (now === "allow") return Promise.resolve(track());
            if (now === "wait")
              return new Promise((resolve) => {
                mic.allow = () => {
                  resolve(track());
                };
              });
            return Promise.reject(new DOMException("no", now));
          },
        },
      });
      Object.defineProperty(navigator, "permissions", {
        value: {
          query: (asked: { name: string }) =>
            Promise.resolve({ state: asked.name === "camera" ? cameraState : state }),
        },
      });
      (window as unknown as { __tavusDaily: unknown }).__tavusDaily = (options: {
        audioSource: unknown;
        video: boolean;
      }) => {
        mic.joined.push({
          audio: options.audioSource instanceof MediaStreamTrack ? "track" : String(options.audioSource),
          video: options.video,
        });
        return Promise.resolve({
          join: () => Promise.resolve(),
          send: () => undefined,
          leave: () => Promise.resolve(),
          onMessage: () => undefined,
          onTrack: (fn: (kind: "audio", track: MediaStreamTrack) => void) => {
            setTimeout(() => {
              const track = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
              if (track) fn("audio", track);
            }, 50);
          },
          onError: () => undefined,
          onLeft: () => undefined,
        });
      };
    },
    [first, permission, cameraPermission],
  );
  return calls;
};

const open = async (page: Page, query = "") => {
  await page.goto(`/lesson.html?gw=${encodeURIComponent(GW)}${query}#code=test-code-0000000000`);
  await expect(page.getByRole("heading", { name: "What do you want to learn?" })).toBeVisible();
};

const card = (page: Page) => page.getByRole("dialog", { name: "Camera and microphone" });

test("a chip asks for the microphone at once, shows why, sends the topic before Allow, and holds the slide until the call joins", async ({
  page,
}) => {
  const calls = await rig(page, "wait");
  await open(page);
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(card(page)).toContainText("Click Allow at the top of the window");
  await expect(card(page)).toContainText("your camera so it can see what you draw and how it's going");
  await expect(card(page)).toContainText("No camera? That's fine.");
  await expect(card(page)).toContainText("Please don't share private details.");
  expect(await page.evaluate(() => window.__mic.asked)).toBe(1);
  await expect.poll(() => calls.some((call) => call.path === "/ai/chat"), { timeout: 30_000 }).toBe(true);
  expect(calls.some((call) => call.path === "/tavus/start")).toBe(false);
  await expect(page.locator(".slot-title")).toContainText("bicycle");
  await page.waitForTimeout(2000);
  await expect(page.locator(".slot-label")).toHaveCount(0);
  await page.evaluate(() => {
    window.__mic.allow();
  });
  await expect(card(page)).toBeHidden();
  await expect(page.locator(".slot-label")).toHaveCount(1, { timeout: 30_000 });
  await expect
    .poll(() => page.evaluate(() => window.__mic.joined), { timeout: 30_000 })
    .toEqual([{ audio: "track", video: true }]);
});

test("a blocked microphone shows the fix steps, and Try again goes on once it is allowed", async ({
  page,
}) => {
  await rig(page, "NotAllowedError");
  await open(page);
  await page.getByRole("button", { name: "What does the DNA double helix look like in 3D?" }).click();
  await expect(card(page)).toContainText("Nomi can't hear you yet");
  await expect(card(page)).toContainText("Your browser blocked the microphone. To turn it on:");
  await expect(card(page)).toContainText("Turn on Microphone and Camera.");
  await expect(card(page).getByRole("button")).toHaveText(["Try again"]);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(card(page)).toContainText("Nomi can't hear you yet");
  await page.evaluate(() => {
    window.__mic.next = "allow";
  });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(card(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__mic.joined.length), { timeout: 30_000 }).toBe(1);
});

test("no microphone: plug one in, then Try again", async ({ page }) => {
  const calls = await rig(page, "NotFoundError");
  await open(page);
  await page.getByRole("button", { name: "How do the planets orbit the Sun? Show it in 3D" }).click();
  await expect(card(page)).toContainText("No microphone found");
  await expect(card(page)).toContainText("Plug in a headset or a microphone, then click Try again.");
  await page.waitForTimeout(1000);
  expect(calls.some((call) => call.path === "/tavus/start")).toBe(false);
});

test("a second visit with the microphone allowed shows no card", async ({ page }) => {
  await rig(page, "allow", "granted");
  await open(page);
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect.poll(() => page.evaluate(() => window.__mic.joined.length), { timeout: 30_000 }).toBe(1);
  await expect(page.locator("[data-mic-layer]")).toHaveCount(0);
});

test("route A from the link: the chip's mic track starts the talker call after Allow, camera on", async ({
  page,
}) => {
  const calls = await rig(page, "wait");
  await open(page, "&route=a");
  await page
    .getByRole("button", { name: "Draw how a Tavus video avatar sees, hears and answers you on a call" })
    .click();
  await expect(card(page)).toContainText("Click Allow at the top of the window");
  await page.waitForTimeout(1000);
  expect(calls.some((call) => call.path === "/tavus/start")).toBe(false);
  await page.evaluate(() => {
    window.__mic.allow();
  });
  await expect(card(page)).toBeHidden();
  await expect
    .poll(() => calls.find((call) => call.path === "/tavus/start")?.body, { timeout: 30_000 })
    .toContain('"route":"a"');
  await expect
    .poll(() => page.evaluate(() => window.__mic.joined), { timeout: 30_000 })
    .toEqual([{ audio: "track", video: true }]);
  expect(await page.evaluate(() => window.__mic.asked)).toBe(1);
});

test("no camera, or a camera that is not allowed: the lesson goes on with the mic only, with no card about it", async ({
  page,
}) => {
  await rig(page, "allow", "granted");
  await page.addInitScript(() => {
    window.__mic.camera = false;
  });
  await open(page);
  await page.getByRole("button", { name: "How do the planets orbit the Sun? Show it in 3D" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__mic.joined), { timeout: 30_000 })
    .toEqual([{ audio: "track", video: false }]);
  await expect(page.locator("[data-mic-layer]")).toHaveCount(0);
});

test("the mic allowed before but the camera not asked yet: the card still shows for the camera prompt", async ({
  page,
}) => {
  await rig(page, "wait", "granted", "prompt");
  await open(page);
  await page.getByRole("button", { name: "How do the planets orbit the Sun? Show it in 3D" }).click();
  await expect(card(page)).toContainText("Click Allow at the top of the window");
});

test("a long wait at the browser prompt: one tutor call, no failed lane, and the slide after Allow", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const calls = await rig(page, "wait");
  await open(page);
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(card(page)).toBeVisible();
  await page.waitForTimeout(45_000);
  const lane = () =>
    page.evaluate(
      () =>
        (window as unknown as { __app: { controller: { state: { lane: string } } } }).__app.controller.state
          .lane,
    );
  expect(await lane()).not.toMatch(/failed|stuck/);
  await page.evaluate(() => {
    window.__mic.allow();
  });
  await expect(page.locator(".slot-label")).toHaveCount(1, { timeout: 30_000 });
  expect(calls.filter((call) => call.path === "/ai/chat" && call.body.includes('"tutor"')).length).toBe(1);
  expect(await lane()).not.toMatch(/failed|stuck/);
  await expect(page.locator(".nomi-app-toast")).toBeHidden();
});
