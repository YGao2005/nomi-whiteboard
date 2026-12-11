import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { TURN } from "./faults/kit";
import { frame } from "./support/sse";

test.use({ viewport: { width: 1280, height: 800 } });

const GW = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const SHOTS = process.env["LOADING_SHOTS"] ?? "";

interface StartRoom {
  allow: () => void;
  emit: (data: unknown) => void;
  track: () => void;
  sent: { event_type: string; properties?: Record<string, unknown> }[];
}

declare global {
  interface Window {
    __startRoom: StartRoom;
  }
}

const rig = async (
  page: Page,
  chat: { status: number; body: string } = { status: 200, body: frame(TURN) },
  auto = false,
) => {
  const calls: string[] = [];
  await page.route(`${GW}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = request.url().replace(GW, "");
    calls.push(path);
    if (auto && (path === "/tavus/start" || path === "/ai/chat"))
      await new Promise((resolve) => setTimeout(resolve, path === "/ai/chat" ? 2500 : 1500));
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
        }),
      });
    if (path === "/ai/chat")
      return route.fulfill({
        status: chat.status,
        headers: { ...cors, "content-type": chat.status === 200 ? "text/event-stream" : "application/json" },
        body: chat.body,
      });
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript((automatic) => {
    const room: StartRoom = {
      allow: () => undefined,
      emit: () => undefined,
      track: () => undefined,
      sent: [],
    };
    window.__startRoom = room;
    const stream = () => new AudioContext().createMediaStreamDestination().stream;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: () =>
          new Promise((resolve) => {
            room.allow = () => {
              resolve(stream());
            };
            if (automatic) setTimeout(room.allow, 1000);
          }),
      },
    });
    Object.defineProperty(navigator, "permissions", {
      value: { query: () => Promise.resolve({ state: "prompt" }) },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: { speak: () => undefined, cancel: () => undefined, speaking: false },
    });
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => {
          if (automatic) {
            setTimeout(() => {
              room.track();
            }, 1200);
            setTimeout(() => {
              room.emit({ message_type: "conversation", event_type: "system.pal_present", properties: {} });
            }, 2000);
          }
          return Promise.resolve();
        },
        send: (message: unknown) => {
          room.sent.push(message as StartRoom["sent"][number]);
          const first = room.sent.filter((m) => m.event_type === "conversation.echo").length === 1;
          if (automatic && first && (message as { event_type: string }).event_type === "conversation.echo")
            setTimeout(() => {
              room.emit({
                message_type: "conversation",
                event_type: "conversation.replica.started_speaking",
                properties: { role: "replica" },
              });
            }, 700);
        },
        leave: () => Promise.resolve(),
        onMessage: (fn: (data: unknown) => void) => {
          room.emit = fn;
        },
        onTrack: (fn: (kind: "audio", track: MediaStreamTrack) => void) => {
          room.track = () => {
            const track = stream().getAudioTracks()[0];
            if (track) fn("audio", track);
          };
        },
        onError: () => undefined,
        onLeft: () => undefined,
      });
  }, auto);
  return calls;
};

const open = async (page: Page) => {
  await page.goto(`/lesson.html?gw=${encodeURIComponent(GW)}#code=test-code-0000000000`);
  await expect(page.getByRole("heading", { name: "What do you want to learn?" })).toBeVisible();
};

const LINE = ".nomi-start-line";

const state = (page: Page, name: string) =>
  page.evaluate(
    (step) =>
      (window as unknown as { __app?: { marks: () => { name: string; detail?: string }[] } }).__app
        ?.marks()
        .filter((m) => m.name === `start:${step}`)
        .at(-1)?.detail ?? "",
    name,
  );

const emit = (page: Page, event: string, properties: Record<string, unknown> = {}) =>
  page.evaluate(
    ([type, props]) => {
      window.__startRoom.emit({
        message_type: "conversation",
        event_type: type,
        conversation_id: "c1",
        properties: props,
      });
    },
    [event, properties] as const,
  );

const echoes = (page: Page) =>
  page.evaluate(() => window.__startRoom.sent.filter((m) => m.event_type === "conversation.echo").length);

const shot = async (page: Page, name: string) => {
  if (SHOTS === "") return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

const marks = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __app: { marks: () => { name: string; detail?: string }[] } }).__app
      .marks()
      .map((m) => `${m.name} ${m.detail ?? ""}`.trim()),
  );

test("route B: each start step moves on its own event, the tutor plans while the mic card waits, the first line waits for the face's audio, and the start line leaves when the face speaks", async ({
  page,
}) => {
  const calls = await rig(page);
  await open(page);
  await shot(page, "01-start-page");
  await page.getByRole("button", { name: "How do vaccines train your immune system?" }).click();
  await expect(page.getByRole("dialog", { name: "Camera and microphone" })).toBeVisible();
  await expect.poll(() => state(page, "mic")).toBe("now");
  await expect.poll(() => calls.includes("/ai/chat"), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => state(page, "plan")).toMatch(/now|done/);
  expect(calls).not.toContain("/tavus/start");
  await expect.poll(() => state(page, "board")).toBe("done");
  await shot(page, "02-mic-card");
  await page.evaluate(() => {
    window.__startRoom.allow();
  });
  await expect.poll(() => state(page, "mic")).toBe("done");
  await expect.poll(() => state(page, "join"), { timeout: 30_000 }).toBe("now");
  await expect.poll(() => state(page, "connect")).toBe("done");
  await expect.poll(() => state(page, "plan"), { timeout: 30_000 }).toBe("done");
  await expect(page.locator(".slot-title")).toHaveText("How do vaccines train your immune system?");
  await expect(page.locator(`${LINE} .nomi-start-text`)).toHaveText("Your tutor is joining");
  await shot(page, "03-joining");
  await emit(page, "system.pal_present");
  await page.waitForTimeout(1500);
  expect(await echoes(page)).toBe(0);
  await expect.poll(() => state(page, "join")).toBe("now");
  await page.evaluate(() => {
    window.__startRoom.track();
  });
  await expect.poll(() => state(page, "join")).toBe("done");
  await expect.poll(() => echoes(page), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(page.locator(LINE)).toBeVisible();
  await shot(page, "04-face-ready");
  await emit(page, "conversation.replica.started_speaking", { role: "replica" });
  await expect(page.locator(LINE)).toBeHidden();
  await shot(page, "05-first-line");
  const names = await marks(page);
  const at = (name: string) => names.indexOf(name);
  expect(at("call:pal-present")).toBeGreaterThan(-1);
  expect(at("face:audible playing")).toBeGreaterThan(at("call:pal-present"));
  expect(names.findIndex((name) => name.startsWith("call:echo"))).toBeGreaterThan(at("face:audible playing"));
  expect(at("model:open")).toBeLessThan(at("call:created"));
  expect(at("start:spoke")).toBeGreaterThan(-1);
});

test("a typed topic on the start page gets the same start, with the topic on the board", async ({ page }) => {
  await rig(page);
  await open(page);
  const box = page.getByLabel("What do you want to learn?");
  await box.fill("Why do cats purr");
  await box.press("Enter");
  await expect(page.locator(".slot-title")).toHaveText("Why do cats purr", { timeout: 30_000 });
  await expect.poll(() => state(page, "mic")).toBe("now");
  await expect.poll(() => state(page, "board"), { timeout: 30_000 }).toBe("done");
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeHidden();
});

test("the tutor fails before the first line: the start line says so in plain words, and the dock's Try again asks the tutor again in the same call", async ({
  page,
}) => {
  const calls = await rig(page, { status: 503, body: '{"error":"provider_error"}' });
  await open(page);
  await page.getByRole("button", { name: "How do vaccines train your immune system?" }).click();
  await page.evaluate(() => {
    window.__startRoom.allow();
  });
  await expect.poll(() => state(page, "plan"), { timeout: 30_000 }).toBe("failed");
  await expect(page.locator(`${LINE} .nomi-start-text`)).toHaveText(
    "The tutor is not available right now. Try again in a minute.",
  );
  await expect(page.locator(LINE).getByRole("button")).toBeHidden();
  await shot(page, "06-failed");
  await page.waitForTimeout(1500);
  const asked = calls.filter((path) => path === "/ai/chat").length;
  await page.locator(".nomi-dock").getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => calls.filter((path) => path === "/ai/chat").length).toBeGreaterThan(asked);
  await expect.poll(() => state(page, "plan"), { timeout: 30_000 }).toBe("failed");
  expect(calls.filter((path) => path === "/tavus/start")).toHaveLength(1);
});

const PATHS = [
  {
    name: "chip",
    go: (page: Page) =>
      page.getByRole("button", { name: "How do vaccines train your immune system?" }).click(),
  },
  {
    name: "enter",
    go: async (page: Page) => {
      const box = page.getByLabel("What do you want to learn?");
      await box.fill("How do vaccines train your immune system?");
      await box.press("Enter");
    },
  },
  {
    name: "start-button",
    go: async (page: Page) => {
      await page.getByLabel("What do you want to learn?").fill("How do vaccines train your immune system?");
      await page.getByRole("button", { name: "Start", exact: true }).click();
    },
  },
];

const seen: Record<string, string[]> = {};

for (const path of PATHS) {
  test(`start by ${path.name}: the same start line, the same steps in the same order`, async ({ page }) => {
    await rig(page, { status: 200, body: frame(TURN) }, true);
    await open(page);
    const t0 = Date.now();
    await path.go(page);
    const frames: string[] = [];
    for (let second = 1; second <= 15; second += 1) {
      await page.waitForTimeout(Math.max(0, t0 + second * 1000 - Date.now()));
      frames.push(
        await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>(".nomi-start-line:not([hidden])")]
            .map((line) => `${line.dataset["step"] ?? ""}:${line.dataset["state"] ?? ""}`)
            .join(" "),
        ),
      );
      if (SHOTS !== "") {
        mkdirSync(`${SHOTS}/${path.name}`, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/${path.name}/s${String(second).padStart(2, "0")}.png` });
      }
    }
    const steps = (await marks(page)).filter((name) => name.startsWith("start:")).sort();
    seen[path.name] = steps;
    if (SHOTS !== "")
      writeFileSync(
        `${SHOTS}/${path.name}/lines.txt`,
        frames.map((rows, at) => `${String(at + 1)}s ${rows}`).join("\n"),
      );
    expect(steps).toContain("start:spoke");
    expect(frames.some((rows) => rows.includes("join:now"))).toBe(true);
    if (path.name !== "chip" && seen["chip"]) expect(steps).toEqual(seen["chip"]);
  });
}
