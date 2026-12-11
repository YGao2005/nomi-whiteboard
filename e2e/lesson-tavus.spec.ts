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
    __spoken: string[];
  }
}

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const prepare = async (page: Page, start: { status: number; body: object } = { status: 200, body: {} }) => {
  const calls: string[] = [];
  await page.route(`${GATEWAY}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push(request.url().replace(GATEWAY, ""));
    if (request.url().endsWith("/tavus/start")) {
      return route.fulfill({
        status: start.status,
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify(
          start.status === 200
            ? { conversation_id: "c1", conversation_url: "https://room.test/r", max_seconds: 150 }
            : start.body,
        ),
      });
    }
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
    const spoken: string[] = [];
    window.__spoken = spoken;
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (u: SpeechSynthesisUtterance) => {
          spoken.push(u.text);
          setTimeout(() => {
            u.onend?.(new Event("end") as SpeechSynthesisEvent);
          }, 30);
        },
        cancel: () => undefined,
        speaking: false,
      },
    });
    const room = { sent: [], emit: () => undefined, left: false, drop: () => undefined } as unknown as Room;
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
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&replay=caching&voice=tavus&cap=140&video=0#code=test-code-0000000000`,
  );
  return calls;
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

test.use({ viewport: { width: 1280, height: 800 } });

test("the lesson starts when the face is present, Nomi's lines go to the face, the mic shows it listens on the learner's turn", async ({
  page,
}) => {
  await prepare(page);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "starting");
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
  await emit(page, "system.pal_present");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
  await speakLine(page, 0, "a");
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 30_000 });
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "live");
  expect((await echoes(page))[0]).toContain("Guess first");
});

test("the learner speaks: the utterance becomes a turn, M mutes the mic, and the call ends with the lesson", async ({
  page,
}) => {
  const calls = await prepare(page);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
  await emit(page, "system.pal_present");
  await speakLine(page, 0, "a");
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 30_000 });
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "muted");
  const marks = await page.evaluate(() => window.__app.marks().map((m) => m.name));
  expect(marks).toContain("call:mic-off");
  await page.keyboard.press("m");
  await expect(page.locator(".nomi-dock-mic")).toHaveAttribute("data-state", "live");
  await emit(page, "conversation.started_speaking", { role: "user" });
  await emit(page, "conversation.utterance", {
    role: "user",
    speech: "I would put it in front of the database",
  });
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator('[data-thread="transcript"] [data-who="person"]')).toContainText(
    "in front of the database",
    { timeout: 15_000 },
  );
  await page.getByRole("button", { name: "End lesson" }).click();
  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "ended", { timeout: 15_000 });
  expect(await page.evaluate(() => window.__room.left)).toBe(true);
  expect(calls).toContain("/tavus/end");
});

test("when the video tutor is off, the lesson goes on with voice only and says so", async ({ page }) => {
  await prepare(page, { status: 403, body: { error: "demo_off" } });
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 30_000 });
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.__spoken.length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__room.sent.length)).toBe(0);
  await expect(page.locator(".nomi-app-toast")).toContainText("isn't available right now");
  await expect(page.locator(".nomi-app-toast")).toContainText("voice only");
});

test("a call that drops mid-lesson falls back to voice only", async ({ page }) => {
  await prepare(page);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
  await emit(page, "system.pal_present");
  await speakLine(page, 0, "a");
  await page.evaluate(() => {
    window.__room.drop();
  });
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("ended");
  await page.locator(".nomi-dock").getByPlaceholder("Type your answer…").fill("In front of the database");
  await page.keyboard.press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.__spoken.length), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(page.locator(".nomi-app-toast")).toContainText("voice only");
});
