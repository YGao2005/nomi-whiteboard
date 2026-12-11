import { expect, test, type Page } from "@playwright/test";
import type { Notices } from "../src/tavus/notices-ui";
import { frame } from "./support/sse";

interface Camera {
  cameras: boolean[];
  localVideo: (track: MediaStreamTrack | null) => void;
  emit: (data: unknown) => void;
}

declare global {
  interface Window {
    __camera: Camera;
  }
}

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const open = async (page: Page): Promise<void> => {
  await page.route(`${GATEWAY}/**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = request.url().replace(GATEWAY, "");
    if (path === "/tavus/start") {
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
    if (path === "/ai/chat") {
      return route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "text/event-stream" },
        body: frame('say: Voice only now.\n<done grade="null" finished="false"/>\n'),
      });
    }
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
    const camera = { cameras: [], localVideo: () => undefined, emit: () => undefined } as unknown as Camera;
    window.__camera = camera;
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
          camera.cameras.push(on);
        },
        onLocalVideo: (fn: Camera["localVideo"]) => {
          camera.localVideo = fn;
        },
        onMessage: (fn: Camera["emit"]) => {
          camera.emit = fn;
        },
        onTrack: (fn: (kind: "audio", track: MediaStreamTrack) => void) => {
          setTimeout(() => {
            const track = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
            if (track) fn("audio", track);
          }, 50);
        },
        onError: () => undefined,
        onLeft: () => undefined,
      });
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&topic=gears#code=test-code-0000000000`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
};

const send = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 40;
    canvas.height = 40;
    canvas.getContext("2d")?.fillRect(0, 0, 40, 40);
    const [track] = canvas.captureStream().getVideoTracks();
    window.__camera.localVideo(track ?? null);
  });

const pill = (page: Page) => page.locator(".nomi-notices-pill");
const glyph = (page: Page, kind: string) => page.locator(`.nomi-notices-glyph[data-notice="${kind}"]`);

test.use({ viewport: { width: 1280, height: 800 } });

test("notices: the pill shows with voice, board and face on once the call is live", async ({ page }) => {
  await open(page);
  await expect(pill(page)).toBeVisible();
  for (const kind of ["voice", "board", "face"])
    await expect(glyph(page, kind)).toHaveAttribute("data-on", "true");
  await expect(page.locator(".nomi-notices-label")).toBeVisible();
  await expect(pill(page)).toHaveAttribute("aria-label", "What Nomi notices. Voice on, board on, face on");
  const [face, notices] = await Promise.all([
    page.locator(".nomi-face").boundingBox(),
    pill(page).boundingBox(),
  ]);
  expect(notices?.y).toBeGreaterThanOrEqual((face?.y ?? 0) + (face?.height ?? 0));
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.locator(".nomi-notices-label")).toBeHidden();
  await expect(pill(page)).toBeVisible();
});

test("notices: the panel opens from the pill and closes on Esc or a click outside", async ({ page }) => {
  await open(page);
  const panel = page.getByRole("dialog", { name: "What Nomi notices" });
  await expect(panel).toBeHidden();
  await pill(page).click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Pace and pauses. Needed for the call");
  await expect(panel).toContainText("Nomi never talks about how you look.");
  await expect(panel.getByRole("switch", { name: "Your voice" })).toHaveAttribute("aria-disabled", "true");
  await expect(panel.getByRole("switch", { name: "Your face" })).toHaveAttribute("aria-checked", "true");
  const [face, box] = await Promise.all([page.locator(".nomi-face").boundingBox(), panel.boundingBox()]);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(face?.x ?? 0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await pill(page).click();
  await expect(panel).toBeVisible();
  await page.mouse.click(300, 600);
  await expect(panel).toBeHidden();
});

test("notices: the face switch turns the camera off and strikes the face icon; the voice switch stays on", async ({
  page,
}) => {
  await open(page);
  await pill(page).click();
  const panel = page.getByRole("dialog", { name: "What Nomi notices" });
  await panel.getByRole("switch", { name: "Your voice" }).click({ force: true });
  await expect(glyph(page, "voice")).toHaveAttribute("data-on", "true");
  await panel.getByRole("switch", { name: "Your face" }).click();
  await expect.poll(() => page.evaluate(() => window.__camera.cameras)).toEqual([false]);
  await expect(glyph(page, "face")).toHaveAttribute("data-on", "false");
  await expect(glyph(page, "board")).toHaveAttribute("data-on", "true");
  await expect(panel.getByRole("switch", { name: "Your face" })).toHaveAttribute("aria-checked", "false");
  await expect(pill(page)).toHaveAttribute("aria-label", /face off/);
  await panel.getByRole("switch", { name: "Your face" }).click();
  await expect.poll(() => page.evaluate(() => window.__camera.cameras)).toEqual([false, true]);
});

test("notices: a noticed chip says what Nomi saw for 3 seconds, then leaves", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    (window as unknown as { __app: { notices: Notices | null } }).__app.notices?.noticed(
      "Saw you circle “antibodies”",
    );
  });
  const chip = page.locator(".nomi-notices-chip");
  await expect(chip).toHaveAttribute("role", "status");
  await expect(chip).toHaveAttribute("aria-live", "polite");
  await expect(chip).toContainText("Saw you circle “antibodies”");
  await page.waitForTimeout(1500);
  await expect(chip).toContainText("Saw you circle");
  await expect(chip).toBeEmpty({ timeout: 4000 });
});

test("notices: the self-view shows with a local video track and hides when the face is off", async ({
  page,
}) => {
  await open(page);
  const self = page.locator(".nomi-face .nomi-self");
  await expect(self).toBeHidden();
  await send(page);
  await expect(self).toBeVisible();
  await expect(self).toHaveCSS("width", "40px");
  await pill(page).click();
  await page.getByRole("switch", { name: "Your face" }).click();
  await expect(self).toBeHidden();
  await page.getByRole("switch", { name: "Your face" }).click();
  await expect(self).toBeVisible();
});

test("notices: the pill goes away when the call ends", async ({ page }) => {
  await open(page);
  await expect(pill(page)).toBeVisible();
  await page.locator("[data-stop-face]").click();
  await expect(pill(page)).toHaveCount(0);
});
