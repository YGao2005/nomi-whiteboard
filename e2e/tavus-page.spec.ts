import { expect, test, type Page } from "@playwright/test";

interface Room {
  sent: { event_type: string; properties?: Record<string, unknown> }[];
  emit: (data: unknown) => void;
  left: boolean;
  drop: () => void;
}

declare global {
  interface Window {
    __room: Room;
  }
}

const GATEWAY = "https://gw.test/demo";

const sse = (text: string) =>
  [
    'event: message_start\ndata: {"type":"message_start"}\n\n',
    ...text
      .split(/(?<=\s)/)
      .map(
        (piece) =>
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: piece } })}\n\n`,
      ),
    'event: message_stop\ndata: {"type":"message_stop"}\n\n',
  ].join("");

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const prepare = async (page: Page, startAs?: { status: number; body: object }) => {
  const ended: string[] = [];
  await page.route(`${GATEWAY}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (request.url().endsWith("/tavus/start") && startAs) {
      return route.fulfill({
        status: startAs.status,
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify(startAs.body),
      });
    }
    if (request.url().endsWith("/tavus/start")) {
      return route.fulfill({
        status: 200,
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "c1",
          conversation_url: "https://room.test/r",
          max_seconds: 150,
        }),
      });
    }
    if (request.url().endsWith("/tavus/end")) {
      ended.push(request.postData() ?? "");
      return route.fulfill({ status: 204, headers: cors });
    }
    const body = JSON.parse(request.postData() ?? "{}") as { messages: { content: string }[] };
    const last = body.messages[body.messages.length - 1]?.content ?? "";
    const reply = last.startsWith("Begin")
      ? "Welcome to the lesson. The colonists wanted a say in their own taxes. Can you guess why they were angry?"
      : last.includes("confused")
        ? "Think of it this way. They paid taxes but had no vote."
        : "Good answer. Taxes without a vote felt unfair. What did they do next?";
    return route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "text/event-stream" },
      body: sse(reply),
    });
  });
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (u: SpeechSynthesisUtterance) => {
          spoken.push(u.text);
          setTimeout(() => {
            u.onend?.(new Event("end") as SpeechSynthesisEvent);
          }, 30);
        },
        cancel: () => undefined,
      },
    });
    const room = {
      sent: [] as unknown[],
      emit: () => undefined,
      left: false,
      drop: () => undefined,
    } as unknown as Room;
    window.__room = room;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: (m: unknown) => {
          room.sent.push(m as Room["sent"][number]);
        },
        leave: () => {
          room.left = true;
          return Promise.resolve();
        },
        onMessage: (fn: (d: unknown) => void) => {
          room.emit = fn;
        },
        onTrack: (fn: (kind: "audio", track: MediaStreamTrack) => void) => {
          setTimeout(() => {
            const track = new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0];
            if (track) fn("audio", track);
          }, 50);
        },
        onError: () => undefined,
        onLeft: (fn: () => void) => {
          room.drop = fn;
        },
      });
  });
  await page.goto(`/tavus.html?gw=${encodeURIComponent(GATEWAY)}&cap=140&video=0#code=test-code-0000000000`);
  await page.getByRole("button", { name: "Open the transcript" }).click();
  return ended;
};

const emit = (
  page: Page,
  event: string,
  properties: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) =>
  page.evaluate(
    ([e, p, x]) => {
      window.__room.emit({
        message_type: "conversation",
        event_type: e,
        conversation_id: "c1",
        properties: p,
        ...(x as object),
      });
    },
    [event, properties, extra] as const,
  );

const echoes = (page: Page) =>
  page.evaluate(() =>
    window.__room.sent
      .filter((m) => m.event_type === "conversation.echo")
      .map((m) => String(m.properties?.["text"])),
  );
const interrupts = (page: Page) =>
  page.evaluate(() => window.__room.sent.filter((m) => m.event_type === "conversation.interrupt").length);
const lines = (page: Page) =>
  page.locator('[data-thread="transcript"] .nomi-transcript-line').allTextContents();

const speakLine = async (page: Page, index: number, inference: string) => {
  await expect.poll(() => echoes(page).then((e) => e.length)).toBeGreaterThan(index);
  await emit(page, "conversation.started_speaking", { role: "pal" }, { inference_id: inference });
  await emit(
    page,
    "conversation.stopped_speaking",
    { role: "pal", duration: 2 },
    { inference_id: inference },
  );
};

test("the call starts, the tutor's lines are echoed one after the other, and the transcript follows", async ({
  page,
}) => {
  await prepare(page);
  await page.click("#start");
  await expect(page.locator("#app")).toHaveAttribute("data-call", "live");
  await emit(page, "system.pal_present");
  await speakLine(page, 0, "a");
  await speakLine(page, 1, "b");
  await speakLine(page, 2, "c");
  expect(await echoes(page)).toEqual([
    "Welcome to the lesson.",
    "The colonists wanted a say in their own taxes.",
    "Can you guess why they were angry?",
  ]);
  await expect.poll(() => lines(page)).toHaveLength(3);
});

test("the learner speaks mid-line: Tavus is cut, the answer becomes a turn, the old lines are dropped", async ({
  page,
}) => {
  await prepare(page);
  await page.click("#start");
  await emit(page, "system.pal_present");
  await expect.poll(() => echoes(page).then((e) => e.length)).toBe(1);
  await emit(page, "conversation.started_speaking", { role: "pal" }, { inference_id: "a" });
  await emit(page, "conversation.started_speaking", { role: "user" });
  await emit(
    page,
    "conversation.stopped_speaking",
    { role: "pal", interrupted: true },
    { inference_id: "a" },
  );
  await emit(page, "conversation.utterance", {
    role: "user",
    speech: "I think they were angry about taxes.",
  });
  await expect.poll(() => echoes(page)).toEqual(["Welcome to the lesson.", "Good answer."]);
  await emit(page, "conversation.started_speaking", { role: "pal" }, { inference_id: "b" });
  await emit(page, "conversation.stopped_speaking", { role: "pal" }, { inference_id: "b" });
  await expect
    .poll(() => echoes(page))
    .toEqual(["Welcome to the lesson.", "Good answer.", "Taxes without a vote felt unfair."]);
  expect(await lines(page)).toContain("I think they were angry about taxes.");
  expect(await echoes(page)).not.toContain("Can you guess why they were angry?");
});

test("typing in the chat box holds the floor: Tavus is cut and the next line waits", async ({ page }) => {
  await prepare(page);
  await page.click("#start");
  await emit(page, "system.pal_present");
  await expect.poll(() => echoes(page).then((e) => e.length)).toBe(1);
  await emit(page, "conversation.started_speaking", { role: "pal" }, { inference_id: "a" });
  await page.locator(".nomi-side-panel-composer textarea").fill("one second");
  expect(await interrupts(page)).toBeGreaterThanOrEqual(1);
  await emit(
    page,
    "conversation.stopped_speaking",
    { role: "pal", interrupted: true },
    { inference_id: "a" },
  );
  await page.waitForTimeout(400);
  expect(await echoes(page)).toEqual(["Welcome to the lesson."]);
  await page.locator(".nomi-side-panel-composer textarea").press("Enter");
  await expect.poll(() => echoes(page)).toEqual(["Welcome to the lesson.", "Good answer."]);
});

test("a confused look from Raven becomes a simpler turn", async ({ page }) => {
  await prepare(page);
  await page.click("#start");
  await emit(page, "system.pal_present");
  await speakLine(page, 0, "a");
  await emit(page, "conversation.perception_tool_call", {
    name: "nomi_probe_confused",
    arguments: '{"cue":"frown"}',
  });
  await expect.poll(() => echoes(page).then((e) => e.includes("Think of it this way."))).toBe(true);
});

test("the end button ends the call at the gateway and leaves the room", async ({ page }) => {
  const ended = await prepare(page);
  await page.click("#start");
  await expect(page.locator("#app")).toHaveAttribute("data-call", "live");
  await page.click("#end");
  await expect(page.locator("#app")).toHaveAttribute("data-call", "ended");
  expect(ended).toHaveLength(1);
  expect(JSON.parse(ended[0] ?? "{}")).toEqual({ conversation_id: "c1" });
  expect(await page.evaluate(() => window.__room.left)).toBe(true);
});

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

test("minutes used up: a clear notice, and the lesson goes on with browser voice", async ({ page }) => {
  await prepare(page, { status: 429, body: { error: "rate_limited", limit: "tavus_cap" } });
  await page.click("#start");
  await expect(page.locator("#app")).toHaveAttribute("data-call", "error");
  await expect(page.locator('[role="alert"]')).toContainText("video minutes for this invite are used up");
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Welcome to the lesson.",
      "The colonists wanted a say in their own taxes.",
      "Can you guess why they were angry?",
    ]);
  expect(await echoes(page)).toEqual([]);
});

test("a Tavus outage on an invite: a clear notice with no key words, browser voice", async ({ page }) => {
  await prepare(page, { status: 502, body: { error: "tavus_error" } });
  await page.click("#start");
  await expect(page.locator('[role="alert"]')).toContainText("The video tutor isn't available right now.");
  await expect(page.locator('[role="alert"]')).toContainText("The lesson goes on with browser voice.");
  await expect(page.locator('[role="alert"]')).not.toContainText("key");
  await expect.poll(() => spoken(page).then((s) => s.length)).toBeGreaterThan(0);
});

test("the call drops mid-line: the line and the rest of the lesson continue with browser voice", async ({
  page,
}) => {
  const ended = await prepare(page);
  await page.click("#start");
  await emit(page, "system.pal_present");
  await expect.poll(() => echoes(page).then((e) => e.length)).toBe(1);
  await emit(page, "conversation.started_speaking", { role: "pal" }, { inference_id: "a" });
  await page.evaluate(() => {
    window.__room.drop();
  });
  await expect(page.locator('[role="alert"]')).toContainText("The call dropped");
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Welcome to the lesson.",
      "The colonists wanted a say in their own taxes.",
      "Can you guess why they were angry?",
    ]);
  expect(await echoes(page)).toEqual(["Welcome to the lesson."]);
  await expect.poll(() => ended.length).toBe(1);
});
