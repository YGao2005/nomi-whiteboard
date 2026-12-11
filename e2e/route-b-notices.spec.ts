import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";

interface Room {
  shared: number;
  emit: (data: unknown) => void;
}

declare global {
  interface Window {
    __roomB: Room;
  }
}

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const open = async (page: Page): Promise<string[]> => {
  const chats: string[] = [];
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
        }),
      });
    }
    if (path === "/ai/chat") {
      chats.push(request.postData() ?? "");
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
    const room = { shared: 0, emit: () => undefined } as unknown as Room;
    window.__roomB = room;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: () => undefined,
        leave: () => Promise.resolve(),
        startScreenShare: () => {
          room.shared += 1;
          return Promise.resolve();
        },
        stopScreenShare: () => undefined,
        setLocalVideo: () => undefined,
        onLocalVideo: () => undefined,
        onMessage: (fn: Room["emit"]) => {
          room.emit = fn;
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
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&voice=tavus&topic=gears#code=test-code-0000000000`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
  return chats;
};

test.use({ viewport: { width: 1280, height: 800 } });

test("route B: the board is shared and the notices pill shows", async ({ page }) => {
  await open(page);
  await expect(page.locator(".nomi-notices-pill")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__roomB.shared)).toBe(1);
});

test("route B: what Tavus notices goes to the tutor as notes, not as the person's words", async ({
  page,
}) => {
  const chats = await open(page);
  await expect.poll(() => chats.length).toBeGreaterThan(0);
  expect(chats.every((body) => !body.includes("SEEN AND HEARD"))).toBe(true);
  await page.evaluate(() => {
    window.__roomB.emit({ message_type: "conversation", event_type: "system.pal_present" });
  });
  await expect(page.locator(".nomi-notices-pill")).toBeVisible();
  await page.evaluate(() => {
    window.__roomB.emit({
      message_type: "conversation",
      event_type: "conversation.perception_tool_call",
      conversation_id: "c1",
      properties: { name: "nomi_voice_cue", arguments: { cue: "an excited tone" } },
    });
  });
  const before = chats.length;
  await page.locator(".nomi-dock").getByRole("textbox").first().fill("the small one");
  await page.keyboard.press("Enter");
  await expect.poll(() => chats.length).toBeGreaterThan(before);
  const last = JSON.parse(chats.at(-1) ?? "{}") as { messages: { role: string; content: string }[] };
  const user = last.messages.find((m) => m.role === "user")?.content ?? "";
  expect(user).toContain("SEEN AND HEARD");
  expect(user).toContain("noticed: voice: an excited tone");
  expect(user).toContain("the small one");
});

test("route B: a raised hand becomes a turn for the tutor", async ({ page }) => {
  const chats = await open(page);
  await expect.poll(() => chats.length).toBeGreaterThan(0);
  await page.evaluate(() => {
    window.__roomB.emit({ message_type: "conversation", event_type: "system.pal_present" });
  });
  await expect(page.locator(".nomi-notices-pill")).toBeVisible();
  const before = chats.length;
  const raise = () =>
    page.evaluate(() => {
      window.__roomB.emit({
        message_type: "conversation",
        event_type: "conversation.perception_tool_call",
        conversation_id: "c1",
        properties: { name: "nomi_learner_cue", arguments: { cue: "raises a hand" } },
      });
    });
  await raise();
  await page.waitForTimeout(500);
  expect(chats.length).toBe(before);
  await raise();
  await expect(page.locator(".nomi-notices-chip")).toContainText("You raised your hand");
  await expect.poll(() => chats.length).toBeGreaterThan(before);
  const last = JSON.parse(chats.at(-1) ?? "{}") as { messages: { role: string; content: string }[] };
  expect(last.messages.find((m) => m.role === "user")?.content).toContain("The person raised their hand.");
});
