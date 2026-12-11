import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";

interface Room {
  sent: { event_type: string; properties?: Record<string, unknown> }[];
  emit: (data: unknown) => void;
}

interface Feed {
  emit: (event: Record<string, unknown>) => void;
}

type Calls = { path: string; body: string }[];

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const GROW = [
  "```js",
  "const CACHE = { x: 400, y: 300, w: 200, h: 120 };",
  'thing("cache", 2, (g, t) => { K.tag(g, "cache", [CACHE.x + CACHE.w / 2, CACHE.y + CACHE.h / 2]); });',
  "```",
  "",
].join("\n");

const SIDE = [
  "```js",
  'slide("Side sketch: teeth", 2);',
  'thing("tooth", 2, (g, t) => { K.tag(g, "one tooth pushes one tooth", [640, 360]); });',
  "```",
  "",
].join("\n");

const GEARS = [
  "```js",
  'slide("Two gears", 2);',
  'thing("big", 2, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.beginPath(); g.arc(420, 380, 140, 0, 7); g.stroke(); K.tag(g, "big gear", [420, 380]); });',
  "```",
  "",
].join("\n");

const QUESTION = "Which gear turns faster?";

const drawerFor = (body: string): string =>
  body.includes("Side sketch") ? SIDE : body.includes("Two gears") ? GEARS : GROW;

const prepare = async (page: Page, query: string): Promise<Calls> => {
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
          channel: "nomi-tavus-test",
        }),
      });
    }
    if (path === "/ai/chat") {
      const role = (JSON.parse(request.postData() ?? "{}") as { role?: string }).role;
      const body = frame(
        role === "drawer" ? drawerFor(request.postData() ?? "") : '<done grade="null" finished="false"/>\n',
      );
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body });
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
    Object.defineProperty(navigator, "sendBeacon", { value: () => true });
    const room = { sent: [], emit: () => undefined } as unknown as Room;
    (window as unknown as { __room: Room }).__room = room;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: (m: unknown) => {
          room.sent.push(m as Room["sent"][number]);
        },
        leave: () => Promise.resolve(),
        onMessage: (fn: (d: unknown) => void) => {
          room.emit = fn;
        },
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
      });
    const listeners = new Set<(e: unknown) => void>();
    const feed = {
      emit: (event: unknown) => {
        for (const fn of listeners) fn(event);
      },
      subscribe: (fn: (e: unknown) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      close: () => undefined,
    };
    (window as unknown as { __feed: Feed; __talkerFeed: unknown }).__feed = feed;
    (window as unknown as { __talkerFeed: unknown }).__talkerFeed = feed;
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&video=0${query}#code=test-code-0000000000`,
  );
  return calls;
};

const emit = (page: Page, event: string) =>
  page.evaluate((e) => {
    (window as unknown as { __room: Room }).__room.emit({
      message_type: "conversation",
      event_type: e,
      conversation_id: "c1",
      properties: {},
    });
  }, event);

const sent = (page: Page, type: string) =>
  page.evaluate(
    (t) =>
      (window as unknown as { __room: Room }).__room.sent
        .filter((m) => m.event_type === t)
        .map((m) => m.properties ?? {}),
    type,
  );

const context = async (page: Page): Promise<string> =>
  String((await sent(page, "conversation.overwrite_llm_context")).at(-1)?.["context"] ?? "");

const turn = async (page: Page, seq: string, user: string, segs: { kind: string; text: string }[]) => {
  const send = (e: Record<string, unknown>) =>
    page.evaluate((x) => {
      (window as unknown as { __feed: Feed }).__feed.emit(x);
    }, e);
  await send({ event: "turn", seq, at: 1, user, cue: user.startsWith("[") });
  for (const seg of segs) await send({ event: "seg", seq, at: 2, ...seg });
  await send({ event: "end", seq, at: 3 });
};

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __app: { controller: { state: Record<string, unknown> } } }).__app
      .controller.state;
    return {
      lane: s["lane"] as string,
      stage: s["stage"] as string,
      questionOpen: s["questionOpen"] as boolean,
      options: s["options"] as string[],
      side: s["side"] as { n: number } | null,
      frames: (s["frames"] as unknown[]).length,
    };
  });

const live = async (page: Page) => {
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __app: { call: { phase: string } | null } }).__app.call?.phase,
      ),
    )
    .toBe("live");
  await emit(page, "system.pal_present");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
};

const drawBox = async (page: Page) => {
  if ((await page.locator(".viewport").getAttribute("data-drag")) !== "pen") await page.keyboard.press("p");
  const box = await page.locator(".slot-frame").first().boundingBox();
  if (!box) throw new Error("no page");
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  const corners = [at(0.3, 0.4), at(0.48, 0.4), at(0.48, 0.58), at(0.3, 0.58), at(0.3, 0.4)];
  const first = corners[0] ?? at(0.3, 0.4);
  await page.mouse.move(first[0], first[1]);
  await page.mouse.down();
  for (const [x, y] of corners.slice(1)) await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
};

const brief = (frameKind: string, title: string, lines: string[]) =>
  [`<brief frame="${frameKind}" title="${title}">`, ...lines, "</brief>"].join("\n");

test.use({ viewport: { width: 1280, height: 800 } });

test("route A free board: the talker gets mode free, the person draws a box, and the drawer extends it on the same page", async ({
  page,
}) => {
  const calls = await prepare(page, "&mode=sketch&topic=URL%20shortener");
  await live(page);
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => p["text"]))
    .toEqual(['[lesson] The person typed: "URL shortener". Answer it.']);
  expect(await context(page)).toContain("mode: free");
  await expect.poll(async () => (await state(page)).frames).toBe(1);
  await turn(page, "s1", '[lesson] The person typed: "URL shortener". Answer it.', [
    { kind: "say", text: "say: Sure, I'll sketch it out, and you can draw on it too." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).lane).toBe("ready");
  await drawBox(page);
  await turn(page, "s2", "what if I put a cache here", [
    { kind: "say", text: "say: Your box is a good place for a cache." },
    {
      kind: "brief",
      text: brief("open", "URL shortener", [
        "show: the person's box is the cache.",
        "on: L1",
        "- cache | cache | a tag inside L1",
        "end: the box says cache.",
      ]),
    },
    { kind: "say", text: "say: Popular links stay in fast memory." },
    { kind: "walk", text: "<walk/>" },
  ]);
  await expect.poll(() => calls.filter((c) => c.path === "/ai/chat").length, { timeout: 15_000 }).toBe(1);
  const drawer = JSON.parse(calls.find((c) => c.path === "/ai/chat")?.body ?? "{}") as {
    messages: { content: string }[];
  };
  expect(drawer.messages[0]?.content).toContain("Annotate, never modify");
  expect(drawer.messages[0]?.content).toContain("Never move, redraw, cover or erase the person's strokes");
  const user = drawer.messages[1]?.content ?? "";
  expect(user).toContain("on: L1");
  expect(user).toMatch(/PREVIOUS SLIDE: page1 "URL shortener" \(can go on: yes\)/);
  expect(user).toMatch(/<ink>\n[\s\S]*L1[\s\S]*<\/ink>/);
  expect(await context(page)).toMatch(/person ink:\n.*L1/);
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => String(p["text"])).at(-1) ?? "")
    .toContain("[board] Ready to draw, in order:");
  const board = (await sent(page, "conversation.respond")).map((p) => String(p["text"])).at(-1) ?? "";
  await emit(page, "conversation.replica.started_speaking");
  await turn(page, "w2", board, [
    { kind: "say", text: "say[cache]: Your box is now the cache." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).lane, { timeout: 30_000 }).toBe("ready");
  expect((await state(page)).frames).toBe(1);
  expect((await state(page)).questionOpen).toBe(false);
  const before = (await sent(page, "conversation.overwrite_llm_context")).length;
  await turn(page, "s3", "and where do clicks go", [
    { kind: "say", text: "say: Clicks check the cache first." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect
    .poll(async () => (await sent(page, "conversation.overwrite_llm_context")).length, { timeout: 15_000 })
    .toBeGreaterThan(before);
  expect(await context(page)).toMatch(/person ink:\n.*L1/);
});

test("route A free board waits: while the person's pen is down, the drawer does not start; it starts when the pen rests", async ({
  page,
}) => {
  const calls = await prepare(page, "&mode=sketch&topic=URL%20shortener");
  await live(page);
  await turn(page, "s1", '[lesson] The person typed: "URL shortener". Answer it.', [
    { kind: "say", text: "say: Sure, I'll sketch it out, and you can draw on it too." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).lane).toBe("ready");
  if ((await page.locator(".viewport").getAttribute("data-drag")) !== "pen") await page.keyboard.press("p");
  const box = await page.locator(".slot-frame").first().boundingBox();
  if (!box) throw new Error("no page");
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4, { steps: 6 });
  await turn(page, "s2", "add a database", [
    { kind: "say", text: "say: Sure, a database." },
    {
      kind: "brief",
      text: brief("open", "URL shortener", [
        "show: a database.",
        "- db | database | a box",
        "end: a database.",
      ]),
    },
    { kind: "walk", text: "<walk/>" },
  ]);
  await page.waitForTimeout(3000);
  expect(calls.filter((c) => c.path === "/ai/chat")).toHaveLength(0);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.55, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => calls.filter((c) => c.path === "/ai/chat").length, { timeout: 15_000 }).toBe(1);
});

test("route A tangent: let me draw opens a side frame, the talker is told the held question, and Back brings the question back", async ({
  page,
}) => {
  const calls = await prepare(page, "&topic=gears");
  await live(page);
  await turn(page, "s1", "[lesson] Begin the lesson.", [
    { kind: "say", text: "say: Gears trade speed for force." },
    {
      kind: "brief",
      text: brief("new", "Two gears", [
        "show: a big gear.",
        "- big | big gear | 40 teeth",
        "end: the gear drawn.",
      ]),
    },
    { kind: "say", text: "say: Bikes use them to climb." },
    {
      kind: "ask",
      text: `<ask format="choice">${QUESTION}<option>The big gear</option><option>The small gear</option></ask>`,
    },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).questionOpen, { timeout: 30_000 }).toBe(true);
  await turn(page, "s2", "wait, let me draw this", [
    { kind: "say", text: "say: Sure, go ahead. I'm watching." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).side?.n).toBe(1);
  await expect(page.locator(".slot-frame.slot-side")).toHaveCount(1);
  await expect(page.locator(".viewport")).toHaveAttribute("data-drag", "pen");
  await turn(page, "s3", "why do the teeth matter", [
    { kind: "say", text: "say: Good question. Each tooth is a step." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(() => context(page)).toContain("side sketch: yes, side sketch turn 1");
  expect(await context(page)).toContain(`held question: ${QUESTION}`);
  await expect.poll(async () => (await state(page)).lane, { timeout: 30_000 }).toBe("ready");
  expect((await state(page)).questionOpen).toBe(false);
  await page.locator(".nomi-dock").getByRole("button", { name: "Back to the lesson" }).click();
  await expect
    .poll(async () => (await sent(page, "conversation.respond")).map((p) => String(p["text"])).at(-1))
    .toMatch(/^\[lesson\] The person went back from the side sketch/);
  expect(await context(page)).toContain("resume point: the question");
  await turn(page, "s4", "[lesson] The person went back from the side sketch.", [
    { kind: "say", text: `say: Teeth are steps, and steps match. ${QUESTION}` },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).lane, { timeout: 30_000 }).toBe("waiting");
  const back = await state(page);
  expect(back.side).toBeNull();
  expect(back.options).toEqual(["The big gear", "The small gear"]);
  expect(calls.filter((c) => c.path === "/ai/chat")).toHaveLength(1);
});

test("route A tangent from the talker: a side tag opens the side line, the drawer draws a side frame, and the back tag closes it", async ({
  page,
}) => {
  await prepare(page, "&topic=gears");
  await live(page);
  await turn(page, "s1", "[lesson] Begin the lesson.", [
    { kind: "say", text: "say: Gears trade speed for force." },
    {
      kind: "brief",
      text: brief("new", "Two gears", [
        "show: a big gear.",
        "- big | big gear | 40 teeth",
        "end: the gear drawn.",
      ]),
    },
    { kind: "say", text: "say: Bikes use them to climb." },
    { kind: "ask", text: `<ask format="type">${QUESTION}</ask>` },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).questionOpen, { timeout: 30_000 }).toBe(true);
  await turn(page, "s2", "why do teeth matter", [
    { kind: "steer", text: "<side/>" },
    { kind: "say", text: "say: Good question. Let's sketch that on the side." },
    {
      kind: "brief",
      text: brief("new", "Side sketch: teeth", [
        "show: teeth as steps.",
        "- tooth | one tooth pushes one tooth | a tooth",
        "end: one tooth drawn.",
      ]),
    },
    { kind: "say", text: "say: Each tooth is a step." },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).side?.n, { timeout: 30_000 }).toBe(1);
  await expect(page.locator(".slot-frame.slot-side")).toHaveCount(1, { timeout: 30_000 });
  await expect.poll(async () => (await state(page)).lane, { timeout: 30_000 }).toBe("ready");
  await turn(page, "s3", "oh I see, so the small one turns more", [
    { kind: "say", text: "say: Exactly." },
    { kind: "say", text: `say: Back to the bike. ${QUESTION}` },
    { kind: "steer", text: "<back/>" },
    { kind: "done", text: '<done grade="null" finished="false"/>' },
  ]);
  await expect.poll(async () => (await state(page)).lane, { timeout: 30_000 }).toBe("waiting");
  expect((await state(page)).side).toBeNull();
});
