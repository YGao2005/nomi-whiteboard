import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";

interface Room {
  sent: { event_type: string; properties?: Record<string, unknown> }[];
  emit: (data: unknown) => void;
  left: boolean;
  drop: () => void;
}

interface Feed {
  emit: (event: Record<string, unknown>) => void;
  closed: boolean;
}

declare global {
  interface Window {
    __room: Room;
    __feed: Feed;
    __beacons: { url: string; body: string }[];
  }
}

const GATEWAY = "https://gw.test/demo";
const BEGIN = "[lesson] Begin the lesson. Greet the person in one short line first.";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const DRAWER = [
  "```js",
  "const A = { x: 300, y: 260, w: 260, h: 260 };",
  'slide("Two gears", 3);',
  'thing("big", 3, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.beginPath(); g.arc(A.x + 130, A.y + 130, 120 * K.seg(t, 0, 1) + 1, 0, 7); g.stroke(); K.tag(g, "big gear", [A.x + 130, A.y + 130]); });',
  "```",
  "```js",
  'thing("small", 2, (g, t) => { g.strokeStyle = "#e07a1f"; g.lineWidth = 4; g.beginPath(); g.arc(760, 390, 50 * K.seg(t, 0, 1) + 1, 0, 7); g.stroke(); K.tag(g, "small gear", [760, 390]); });',
  "```",
  "",
].join("\n");

const BRIEF = [
  '<brief frame="new" title="Two gears">',
  "show: a big gear drives a small gear.",
  "- big | big gear | 40 teeth",
  "- small | small gear | 10 teeth",
  "end: both gears drawn.",
  "</brief>",
].join("\n");

const TURN = [
  { kind: "say", text: "say: Gears trade speed for force." },
  { kind: "brief", text: BRIEF },
  { kind: "say", text: "say: The big gear turns once per pedal stroke." },
  { kind: "say", text: "say: The small gear turns four times for that." },
  {
    kind: "ask",
    text: '<ask format="choice">Which gear turns faster?<option>The big gear</option><option>The small gear</option></ask>',
  },
  { kind: "done", text: '<done grade="null" finished="false"/>' },
];

type Calls = { path: string; body: string }[];

const prepare = async (page: Page, query = "", beat = 204, realtime = false, drawMs = 0): Promise<Calls> => {
  const calls: Calls = [];
  await page.route(`${GATEWAY}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const path = request.url().replace(GATEWAY, "");
    calls.push({ path, body: request.postData() ?? "" });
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
          ...(realtime ? { realtime_url: "https://ref.supabase.test", realtime_key: "anon-key" } : {}),
          channel: "nomi-tavus-test",
        }),
      });
    }
    if (path === "/ai/chat") {
      const role = (JSON.parse(request.postData() ?? "{}") as { role?: string }).role;
      if (role === "drawer" && drawMs > 0) await new Promise((resolve) => setTimeout(resolve, drawMs));
      const body =
        role === "drawer"
          ? frame(DRAWER)
          : frame('say: Voice only now.\n<done grade="null" finished="false"/>\n');
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body });
    }
    if (path === "/tavus/beat") return route.fulfill({ status: beat, headers: cors });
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
    window.__beacons = [];
    const micDenied = location.search.includes("mic=denied");
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: () =>
          micDenied
            ? Promise.reject(new DOMException("denied", "NotAllowedError"))
            : Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }),
      },
    });
    if (!location.search.includes("realbeacon"))
      Object.defineProperty(navigator, "sendBeacon", {
        value: (url: string, body: Blob) => {
          void body.text().then((text) => window.__beacons.push({ url, body: text }));
          return true;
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
        onLeft: () => undefined,
      });
    const listeners = new Set<(e: unknown) => void>();
    const feed = {
      closed: false,
      emit: (event: unknown) => {
        for (const fn of listeners) fn(event);
      },
      subscribe: (fn: (e: unknown) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      close: () => {
        feed.closed = true;
      },
    };
    window.__feed = feed;
    if (!location.search.includes("realtime=1")) {
      (window as unknown as { __talkerFeed: unknown }).__talkerFeed = feed;
    }
    const sockets: { url: string; sent: string[]; push: (frame: unknown) => void }[] = [];
    (window as unknown as { __sockets: typeof sockets }).__sockets = sockets;
    class FakeSocket {
      onopen: (() => void) | null = null;
      onmessage: ((m: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(url: string) {
        const entry = {
          url,
          sent: [] as string[],
          push: (frame: unknown) => this.onmessage?.({ data: JSON.stringify(frame) }),
        };
        sockets.push(entry);
        this.send = (data: string) => entry.sent.push(data);
        setTimeout(() => this.onopen?.(), 10);
      }
      send: (data: string) => void;
      close() {
        this.onclose?.();
      }
    }
    (window as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&video=0&topic=gears${query}#code=test-code-0000000000`,
  );
  return calls;
};

const emit = (page: Page, event: string, properties: Record<string, unknown> = {}) =>
  page.evaluate(
    ([e, p]) => {
      window.__room.emit({
        message_type: "conversation",
        event_type: e,
        conversation_id: "c1",
        properties: p,
      });
    },
    [event, properties] as const,
  );

const feed = (page: Page, event: Record<string, unknown>) =>
  page.evaluate((e) => {
    window.__feed.emit(e);
  }, event);

const sent = (page: Page, type: string) =>
  page.evaluate(
    (t) => window.__room.sent.filter((m) => m.event_type === t).map((m) => m.properties ?? {}),
    type,
  );

const live = async (page: Page) => {
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
  await emit(page, "system.pal_present");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
  await emit(page, "conversation.replica.started_speaking");
  await emit(page, "conversation.replica.stopped_speaking");
  await expect(page.locator(".nomi-app-cover")).toBeHidden();
};

type RouteApp = {
  call: { phase: string; endedBy: string | null } | null;
  controller: { debugState: () => Record<string, unknown> };
};
const asked = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __app: { controller: { state: { questionOpen: boolean } } } }).__app.controller
        .state.questionOpen,
  );

const phase = (page: Page) =>
  page.evaluate(() => (window as unknown as { __app: RouteApp }).__app.call?.phase);
const endedBy = (page: Page) =>
  page.evaluate(() => (window as unknown as { __app: RouteApp }).__app.call?.endedBy);

test.use({ viewport: { width: 1280, height: 800 } });

test("route A: the cue starts the talker, the drawer draws the brief, and the question opens", async ({
  page,
}) => {
  const calls = await prepare(page);
  await live(page);
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => p["text"]))
    .toEqual([BEGIN]);
  const [context] = await sent(page, "conversation.overwrite_llm_context");
  expect(String(context?.["context"])).toMatch(/^LESSON NOW\ntopic: gears/);
  await expect(page.locator("[data-stop-face]")).toBeVisible();
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN) await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect.poll(() => calls.filter((c) => c.path === "/ai/chat").length).toBe(1);
  const drawer = JSON.parse(calls.find((c) => c.path === "/ai/chat")?.body ?? "{}") as {
    role: string;
    messages: { content: string }[];
  };
  expect(drawer.role).toBe("drawer");
  expect(drawer.messages[0]?.content).toContain("You are the pen of Nomi");
  expect(drawer.messages[0]?.content).not.toContain("{{api}}");
  expect(drawer.messages[0]?.content).toContain("declare function slide(");
  expect(drawer.messages[0]?.content).not.toContain("{{board}}");
  expect(drawer.messages[0]?.content).toContain("The board is 1280 × 720");
  expect(drawer.messages[0]?.content).toContain("You will place 2 things");
  expect(drawer.messages[0]?.content).toContain("Leave generous space between things");
  expect(drawer.messages[1]?.content).toMatch(/^BRIEF:\n<brief frame="new" title="Two gears">/);
  await expect(page.locator("#app")).toHaveAttribute("data-frames", "1", { timeout: 30_000 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("[data-face-seconds]")).toContainText("Face");
  const marks = await page.evaluate(() => window.__app.marks().map((m) => m.name));
  expect(marks).toEqual(expect.arrayContaining(["talker:bound", "drawer:first-block", "drawer:done"]));
});

test("route A: the learner speaks to the face, and the core opens a turn for the talker's reply", async ({
  page,
}) => {
  await prepare(page);
  await live(page);
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN.filter((s) => s.kind !== "brief"))
    await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
  await feed(page, { event: "turn", seq: "s2", at: 4, user: "the small one", cue: false });
  await feed(page, {
    event: "seg",
    seq: "s2",
    at: 5,
    kind: "say",
    text: "say: Yes, the small gear spins faster.",
  });
  await feed(page, {
    event: "seg",
    seq: "s2",
    at: 5,
    kind: "done",
    text: '<done grade="right" finished="false"/>',
  });
  await feed(page, { event: "end", seq: "s2", at: 6 });
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __app: RouteApp }).__app.controller.debugState()["transcript"],
      ),
    )
    .toEqual(expect.arrayContaining(["you: the small one", "nomi: Yes, the small gear spins faster."]));
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => p["text"]))
    .toEqual([BEGIN, expect.stringMatching(/^\[lesson\] Ask the next question/)]);
});

test("minutes: Stop face ends the call through the gateway", async ({ page }) => {
  const calls = await prepare(page);
  await live(page);
  await page.locator("[data-stop-face]").click();
  await expect.poll(() => phase(page)).toBe("ended");
  expect(await endedBy(page)).toBe("stop");
  expect(calls.map((c) => c.path)).toContain("/tavus/end");
});

test("minutes: End lesson ends the call through the gateway", async ({ page }) => {
  const calls = await prepare(page);
  await live(page);
  await page.getByRole("button", { name: "Lesson menu" }).click();
  await page.getByRole("menuitem", { name: "End lesson" }).click();
  await page.getByRole("button", { name: "End lesson" }).click();
  await expect.poll(() => phase(page)).toBe("ended");
  expect(calls.map((c) => c.path)).toContain("/tavus/end");
  expect(await page.evaluate(() => window.__room.left)).toBe(true);
});

test("minutes: closing or reloading the tab sends the end by beacon with the call token", async ({
  page,
}) => {
  await prepare(page);
  await live(page);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect
    .poll(() => page.evaluate(() => window.__beacons))
    .toEqual([
      { url: `${GATEWAY}/tavus/end`, body: JSON.stringify({ conversation_id: "c1", call_token: "tok-1" }) },
    ]);
  expect(await endedBy(page)).toBe("pagehide");
});

test("minutes: a reload ends the call by beacon before the page goes", async ({ page }) => {
  const calls = await prepare(page, "&realbeacon=1");
  await live(page);
  await page.reload();
  await expect
    .poll(() => calls.filter((c) => c.path === "/tavus/end").map((c) => c.body))
    .toEqual([JSON.stringify({ conversation_id: "c1", call_token: "tok-1" })]);
});

test("minutes: a tab hidden past the limit ends the call", async ({ page }) => {
  await prepare(page, "&hidden=2");
  await live(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => phase(page), { timeout: 10_000 }).toBe("ended");
  expect(await endedBy(page)).toBe("hidden");
});

test("minutes: no voice from the learner or the face past the limit ends the call", async ({ page }) => {
  await prepare(page, "&idle=3");
  await live(page);
  await emit(page, "conversation.user.started_speaking");
  await page.waitForTimeout(3500);
  expect(await phase(page)).toBe("live");
  await emit(page, "conversation.user.stopped_speaking");
  await expect.poll(() => phase(page), { timeout: 10_000 }).toBe("ended");
  expect(await endedBy(page)).toBe("idle");
});

test("minutes: the hard cap ends the call", async ({ page }) => {
  await prepare(page, "&cap=4");
  await live(page);
  await expect.poll(() => phase(page), { timeout: 10_000 }).toBe("ended");
  expect(await endedBy(page)).toBe("cap");
});

test("minutes: when the gateway no longer knows the call, the page ends it", async ({ page }) => {
  await prepare(page, "", 404);
  await live(page);
  await expect.poll(() => phase(page), { timeout: 15_000 }).toBe("ended");
  expect(await endedBy(page)).toBe("gone");
});

test("route A on a deployed gateway: the page joins the Realtime channel and draws from its broadcasts", async ({
  page,
}) => {
  const calls = await prepare(page, "&realtime=1", 204, true);
  await live(page);
  const sockets = () =>
    page.evaluate(() =>
      (window as unknown as { __sockets: { url: string; sent: string[] }[] }).__sockets
        .filter((s) => s.url.includes("/realtime/"))
        .map((s) => ({ url: s.url, sent: s.sent })),
    );
  await expect.poll(async () => (await sockets()).length).toBe(1);
  const [socket] = await sockets();
  expect(socket?.url).toBe("wss://ref.supabase.test/realtime/v1/websocket?apikey=anon-key&vsn=1.0.0");
  await expect.poll(async () => (await sockets())[0]?.sent.length ?? 0).toBeGreaterThan(0);
  const join = JSON.parse((await sockets())[0]?.sent[0] ?? "{}") as { topic: string; event: string };
  expect([join.topic, join.event]).toEqual(["realtime:nomi-tavus-test", "phx_join"]);
  const broadcast = (event: string, payload: Record<string, unknown>) =>
    page.evaluate(
      ([e, p]) => {
        (window as unknown as { __sockets: { url: string; push: (f: unknown) => void }[] }).__sockets
          .find((s) => s.url.includes("/realtime/"))
          ?.push({
            topic: "realtime:nomi-tavus-test",
            event: "broadcast",
            payload: { type: "broadcast", event: e, payload: p },
            ref: null,
          });
      },
      [event, payload] as const,
    );
  await broadcast("turn", { seq: "r1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN) await broadcast("seg", { seq: "r1", at: 2, ...seg });
  await broadcast("end", { seq: "r1", at: 3 });
  await expect.poll(() => calls.filter((c) => c.path === "/ai/chat").length).toBe(1);
  await expect(page.locator("#app")).toHaveAttribute("data-frames", "1", { timeout: 30_000 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
});

test("route A: a drawing that lands after the talker's turn is carried with its question into the next core turn", async ({
  page,
}) => {
  await prepare(page, "", 204, false, 6000);
  await live(page);
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN) await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect
    .poll(() => page.evaluate(() => window.__app.marks().map((m) => m.name)))
    .toContain("talker:carry");
  await expect(page.locator("#app")).toHaveAttribute("data-frames", "1", { timeout: 30_000 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
  expect((await sent(page, "conversation.respond")).map((p) => p["text"])).toEqual([BEGIN]);
});

test("no mic: the page says to type, never that it listens, and a typed answer still reaches the face", async ({
  page,
}) => {
  await prepare(page, "&mic=denied");
  await live(page);
  await expect(page.locator(".nomi-app-limit")).toHaveText(
    "Nomi cannot hear you. Type your answer in the box.",
  );
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN.filter((s) => s.kind !== "brief"))
    await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator(".nomi-dock")).not.toContainText("Listening");
  await page.locator(".nomi-dock").getByRole("textbox").first().fill("the small one");
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => p["text"]))
    .toEqual([BEGIN, '[lesson] The person answered in the box: "the small one". Give feedback on it.']);
  const marks = await page.evaluate(() =>
    (window.__app.marks() as { name: string; detail?: string }[])
      .filter((m) => m.name === "mic")
      .map((m) => m.detail),
  );
  expect(marks).toEqual(["blocked"]);
});

test("a face call that cannot start leaves no empty face box", async ({ page }) => {
  await prepare(page);
  await page.route(`${GATEWAY}/tavus/start`, (route) =>
    route.fulfill({
      status: 429,
      headers: cors,
      contentType: "application/json",
      body: '{"error":"rate_limited","limit":"tavus_cap"}',
    }),
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 30_000 });
  await expect(page.locator(".nomi-face")).toHaveCount(0);
  await expect(page.locator("[data-stop-face]")).toBeHidden();
});

test("route A walk: the talker walks the ready things, and each part's pen starts about 1 s before its line", async ({
  page,
}) => {
  const calls = await prepare(page);
  await live(page);
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of [TURN[0], TURN[1], TURN[2], { kind: "walk", text: "<walk/>" }])
    await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => String(p["text"])).at(-1) ?? "")
    .toContain("[board] Ready to draw, in order:");
  const board = (await sent(page, "conversation.respond")).map((p) => String(p["text"])).at(-1) ?? "";
  expect(board).toContain('- big | tags: "big gear"');
  expect(board).toContain('- small | tags: "small gear"');
  expect(calls.filter((c) => c.path === "/ai/chat").length).toBe(1);
  await emit(page, "conversation.replica.started_speaking");
  await feed(page, { event: "turn", seq: "w1", at: 4, user: board, cue: true });
  const walk = [
    { kind: "say", text: "say[big]: The big gear has forty teeth and turns once per pedal." },
    { kind: "say", text: "say[small]: The small gear has ten teeth." },
    TURN[4],
    TURN[5],
  ];
  for (const seg of walk) await feed(page, { event: "seg", seq: "w1", at: 5, ...seg });
  await feed(page, { event: "end", seq: "w1", at: 6 });
  await expect(page.locator("#app")).toHaveAttribute("data-frames", "1", { timeout: 30_000 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
  const marks = await page.evaluate(() =>
    (window.__app.marks() as { name: string; at: number; detail?: string }[]).filter((m) =>
      ["walk:anchor", "walk:pen"].includes(m.name),
    ),
  );
  const anchor = marks.find((m) => m.name === "walk:anchor")?.at ?? 0;
  const pens = marks.filter((m) => m.name === "walk:pen").map((m) => m.at - anchor);
  expect(pens.length).toBe(2);
  expect(pens[0]).toBeLessThan(500);
  expect(Math.abs((pens[1] ?? 0) - (11 * 400 - 1000))).toBeLessThan(700);
});

test("voice off silences the face: it interrupts, mutes the face's audio, keeps the captions, and voice on brings it back", async ({
  page,
}) => {
  await prepare(page);
  await live(page);
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN.filter((s) => s.kind !== "brief"))
    await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect.poll(() => asked(page), { timeout: 30_000 }).toBe(true);
  const muted = () => page.locator(".nomi-face audio").evaluate((a) => (a as HTMLAudioElement).muted);
  expect(await muted()).toBe(false);
  await page.getByRole("button", { name: "Lesson menu" }).click();
  await page.getByRole("menuitem", { name: "Stop speaking" }).click();
  await expect.poll(muted).toBe(true);
  expect((await sent(page, "conversation.interrupt")).length).toBe(1);
  await page.locator(".nomi-dock").getByRole("textbox").first().fill("the small one");
  await page.keyboard.press("Enter");
  await feed(page, { event: "turn", seq: "s2", at: 4, user: "[lesson] The person answered.", cue: true });
  await feed(page, {
    event: "seg",
    seq: "s2",
    at: 5,
    kind: "say",
    text: "say: Yes, the small gear spins faster.",
  });
  await feed(page, {
    event: "seg",
    seq: "s2",
    at: 5,
    kind: "done",
    text: '<done grade="right" finished="false"/>',
  });
  await feed(page, { event: "end", seq: "s2", at: 6 });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as { __app: { controller: { debugState: () => Record<string, unknown> } } }
          ).__app.controller.debugState()["transcript"],
      ),
    )
    .toEqual(expect.arrayContaining(["nomi: Yes, the small gear spins faster."]));
  expect(await muted()).toBe(true);
  await page.getByRole("button", { name: "Lesson menu" }).click();
  await page.getByRole("menuitem", { name: "Speak aloud" }).click();
  await expect.poll(muted).toBe(false);
});

test("the first turn waits until the face is joined and its audio plays, and the start line says so until the face speaks", async ({
  page,
}) => {
  await prepare(page);
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator(".nomi-start-line")).toHaveText("Your tutor is joining", { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.__app.call?.phase)).toBe("live");
  await page.waitForTimeout(1500);
  expect((await sent(page, "conversation.respond")).length).toBe(0);
  await emit(page, "system.pal_present");
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window.__app.marks() as { name: string; detail?: string }[]).some(
          (m) => m.name === "start:join" && m.detail === "done",
        ),
      ),
    )
    .toBe(true);
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => p["text"]))
    .toEqual([BEGIN]);
  const marks = await page.evaluate(() =>
    (window.__app.marks() as { name: string; detail?: string }[]).map((m) =>
      `${m.name} ${m.detail ?? ""}`.trim(),
    ),
  );
  expect(marks.indexOf("face:audible playing")).toBeGreaterThan(-1);
  expect(marks.indexOf("face:audible playing")).toBeLessThan(
    marks.findIndex((m) => m.startsWith("talker:cue")),
  );
  await expect(page.locator(".nomi-start-line")).toBeVisible();
  await emit(page, "conversation.replica.started_speaking");
  await expect(page.locator(".nomi-start-line")).toBeHidden();
});

test("captions follow the face: a line is captioned and kept only as the face speaks its words", async ({
  page,
}) => {
  await prepare(page);
  await live(page);
  const state = () =>
    page.evaluate(() => {
      const ui = (
        window as unknown as {
          __app: {
            controller: {
              state: { caption: string | null; said: number };
              debugState: () => Record<string, unknown>;
            };
          };
        }
      ).__app.controller;
      return {
        caption: ui.state.caption,
        said: ui.state.said,
        transcript: ui.debugState()["transcript"] as string[],
      };
    });
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN.filter((s) => s.kind !== "brief"))
    await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect.poll(async () => (await state()).caption).toBe("Gears trade speed for force.");
  expect((await state()).said).toBe(0);
  await emit(page, "conversation.replica.started_speaking");
  const stream = (speech: string) =>
    emit(page, "conversation.utterance.streaming", { role: "replica", speech, final: false });
  await stream("Gears trade");
  await expect.poll(async () => (await state()).said).toBeGreaterThan(0);
  expect((await state()).caption).toBe("Gears trade speed for force.");
  await stream("Gears trade speed for force. The big");
  await expect.poll(async () => (await state()).caption).toBe("The big gear turns once per pedal stroke.");
  expect((await state()).transcript).not.toContain("nomi: The small gear turns four times for that.");
  await stream(
    "Gears trade speed for force. The big gear turns once per pedal stroke. The small gear turns four times for that.",
  );
  await emit(page, "conversation.replica.stopped_speaking");
  await expect.poll(() => asked(page), { timeout: 15_000 }).toBe(true);
  expect((await state()).transcript).toEqual(
    expect.arrayContaining([
      "nomi: Gears trade speed for force.",
      "nomi: The small gear turns four times for that.",
    ]),
  );
});

test("route A: a line the server names say[thing] shows without the prefix in the transcript", async ({
  page,
}) => {
  await prepare(page);
  await live(page);
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  await feed(page, {
    event: "seg",
    seq: "s1",
    at: 2,
    kind: "say",
    text: "say[perception]: Raven sees the camera.",
  });
  await feed(page, {
    event: "seg",
    seq: "s1",
    at: 2,
    kind: "done",
    text: '<done grade="null" finished="false"/>',
  });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __app: RouteApp }).__app.controller.debugState()["transcript"],
      ),
    )
    .toEqual(expect.arrayContaining(["nomi: Raven sees the camera."]));
});

test("route A: no cue goes to the face while the learner speaks, and it goes after they stop", async ({
  page,
}) => {
  await prepare(page);
  await live(page);
  await emit(page, "conversation.user.started_speaking");
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  await feed(page, { event: "seg", seq: "s1", at: 2, kind: "say", text: "say: Hello." });
  await feed(page, {
    event: "seg",
    seq: "s1",
    at: 2,
    kind: "done",
    text: '<done grade="null" finished="false"/>',
  });
  await feed(page, { event: "end", seq: "s1", at: 3 });
  await page.waitForTimeout(2500);
  expect((await sent(page, "conversation.respond")).length).toBe(1);
  await emit(page, "conversation.user.stopped_speaking");
  await expect.poll(async () => (await sent(page, "conversation.respond")).length).toBe(2);
});

test("route A: a drawing still being drawn when the learner cuts in is not aborted and is carried to the next turn", async ({
  page,
}) => {
  await prepare(page, "", 204, false, 2500);
  await live(page);
  await feed(page, { event: "turn", seq: "s1", at: 1, user: BEGIN, cue: true });
  for (const seg of TURN.slice(0, 2)) await feed(page, { event: "seg", seq: "s1", at: 2, ...seg });
  await expect
    .poll(() => page.evaluate(() => window.__app.marks().some((m) => m.name === "drawer:start")))
    .toBe(true);
  await feed(page, { event: "turn", seq: "s2", at: 4, user: "wait", cue: false });
  await feed(page, { event: "seg", seq: "s2", at: 5, kind: "say", text: "say: Sure." });
  await feed(page, { event: "end", seq: "s2", at: 6 });
  await expect
    .poll(() => page.evaluate(() => window.__app.marks().some((m) => m.name === "drawer:done")))
    .toBe(true);
  await page.locator(".nomi-dock").getByRole("textbox").first().fill("go on");
  await page.keyboard.press("Enter");
  await feed(page, { event: "turn", seq: "s3", at: 7, user: "go on", cue: false });
  await feed(page, { event: "seg", seq: "s3", at: 8, kind: "say", text: "say: Look at the gears." });
  await feed(page, { event: "end", seq: "s3", at: 9 });
  await expect(page.locator("#app")).toHaveAttribute("data-frames", "1", { timeout: 30_000 });
  const names = await page.evaluate(() => window.__app.marks().map((m) => m.name));
  expect(names).toContain("drawer:orphan");
  expect(names).not.toContain("drawer:failed");
});
