import { expect, test, type Page } from "@playwright/test";
import { frame } from "./support/sse";

interface Sent {
  event_type: string;
  properties?: Record<string, unknown>;
  at: number;
}

type Win = {
  __room: { sent: Sent[]; emit: (data: unknown) => void };
  __app: {
    call: { phase: string } | null;
    marks: () => { name: string; at: number; detail?: string }[];
    controller: { state: { questionOpen: boolean } };
  };
};

const GATEWAY = "https://gw.test/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

const DRAWER = [
  "```js",
  'slide("Two gears", 3);',
  'thing("big", 3, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.beginPath(); g.arc(430, 390, 120 * K.seg(t, 0, 1) + 1, 0, 7); g.stroke(); K.tag(g, "big gear", [430, 390]); });',
  "```",
  "```js",
  'thing("small", 2, (g, t) => { g.strokeStyle = "#e07a1f"; g.lineWidth = 4; g.beginPath(); g.arc(760, 390, 50 * K.seg(t, 0, 1) + 1, 0, 7); g.stroke(); K.tag(g, "small gear", [760, 390]); });',
  "```",
  "",
].join("\n");

const SENTENCES = [
  "Gears trade speed for force.",
  "The big gear turns once per pedal stroke.",
  "The small gear turns four times for that.",
  "Which gear turns faster?",
];

const event = (name: string, data: Record<string, unknown>) =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

const TALK = [
  event("say", { text: SENTENCES[0] }),
  event("draw", {
    frame: "new",
    idea: "a big gear drives a small gear, so the small one turns faster",
    terms: ["big gear", "small gear"],
  }),
  event("say", { text: SENTENCES[1] }),
  event("say", { text: SENTENCES[2] }),
  event("say", { text: SENTENCES[3] }),
  event("ask", { format: "choice", question: SENTENCES[3], options: ["The big gear", "The small gear"] }),
  event("done", {}),
  event("end", {}),
].join("");

type Calls = { path: string; body: string }[];

const prepare = async (
  page: Page,
  drawMs: number,
  talkStatus = 200,
  talks: string[] = [TALK],
): Promise<Calls> => {
  const calls: Calls = [];
  let talked = 0;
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
          max_seconds: 150,
        }),
      });
    }
    if (path === "/talk") {
      if (talkStatus !== 200) return route.fulfill({ status: talkStatus, headers: cors, body: "{}" });
      return route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "text/event-stream" },
        body: talks[Math.min(talked++, talks.length - 1)] ?? TALK,
      });
    }
    if (path === "/ai/chat") {
      const role = (JSON.parse(request.postData() ?? "{}") as { role?: string }).role;
      if (role === "drawer") await new Promise((resolve) => setTimeout(resolve, drawMs));
      const body =
        role === "drawer"
          ? frame(DRAWER)
          : frame('say: Voice only now.\n<done grade="null" finished="false"/>\n');
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/event-stream" }, body });
    }
    return route.fulfill({ status: 204, headers: cors });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) },
    });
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
    const room = { sent: [] as Sent[], emit: (() => undefined) as (data: unknown) => void };
    (window as unknown as Win).__room = room;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: (m: Omit<Sent, "at">) => {
          room.sent.push({ ...m, at: performance.now() });
        },
        leave: () => Promise.resolve(),
        onMessage: (fn: (d: unknown) => void) => {
          room.emit = fn;
        },
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
      });
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&talk=v2&voice=tavus&cap=140&video=0&topic=gears#code=test-code-0000000000`,
  );
  return calls;
};

const emit = (
  page: Page,
  name: string,
  properties: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) =>
  page.evaluate(
    ([e, p, x]) => {
      (window as unknown as Win).__room.emit({
        message_type: "conversation",
        event_type: e,
        conversation_id: "c1",
        properties: p,
        ...(x as object),
      });
    },
    [name, properties, extra] as const,
  );

const echoes = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Win).__room.sent
      .filter((m) => m.event_type === "conversation.echo")
      .map((m) => ({ text: String(m.properties?.["text"]), at: m.at })),
  );

const speakAll = async (page: Page, count: number, msPerWord = 120) => {
  for (let i = 0; i < count; i++) {
    await expect.poll(() => echoes(page).then((e) => e.length), { timeout: 30_000 }).toBeGreaterThan(i);
    const line = (await echoes(page))[i]?.text ?? "";
    await emit(page, "conversation.started_speaking", { role: "pal" }, { inference_id: `i${i.toString()}` });
    await new Promise((resolve) => setTimeout(resolve, line.split(/\s+/).length * msPerWord));
    await emit(
      page,
      "conversation.stopped_speaking",
      { role: "pal", duration: 2 },
      { inference_id: `i${i.toString()}` },
    );
  }
};

const marks = (page: Page) => page.evaluate(() => (window as unknown as Win).__app.marks());

const start = async (page: Page) => {
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__app.call?.phase)).toBe("live");
  await emit(page, "system.pal_present");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running");
};

test.use({ viewport: { width: 1280, height: 800 } });

test("route B v2: the talker's sentences go to the face at once, the drawer's parts follow, and the question opens", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const calls = await prepare(page, 2500);
  await start(page);
  await speakAll(page, 4);
  await expect(page.locator("#app")).toHaveAttribute("data-frames", "1", { timeout: 30_000 });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Win).__app.controller.state.questionOpen), {
      timeout: 30_000,
    })
    .toBe(true);
  const said = (await echoes(page)).map((e) => e.text);
  expect(said.slice(0, 4)).toEqual(SENTENCES);
  const talk = JSON.parse(calls.find((c) => c.path === "/talk")?.body ?? "{}") as {
    context: string;
    turns: { role: string; content: string }[];
  };
  expect(talk.context).toMatch(/^LESSON NOW\ntopic: gears/);
  expect(talk.turns.at(-1)?.role).toBe("user");
  const seen = await marks(page);
  const pen = seen.filter((m) => m.name === "pen:block");
  expect(pen.map((m) => m.detail)).toEqual(["0", "1"]);
  const firstEcho = (await echoes(page))[0]?.at ?? 0;
  const firstInk = (pen[0]?.at ?? 0) - firstEcho;
  console.log(JSON.stringify({ firstEchoToFirstInkMs: Math.round(firstInk) }));
  const drawer = JSON.parse(calls.find((c) => c.path === "/ai/chat")?.body ?? "{}") as {
    role: string;
    messages: { content: string }[];
  };
  expect(drawer.role).toBe("drawer");
  expect(drawer.messages[1]?.content).toContain("Label a thing for each term");
  expect(drawer.messages[1]?.content).toMatch(
    /BRIEF:\n<brief frame="new"[^\n]*\nshow: a big gear drives a small gear/,
  );
  expect(drawer.messages[1]?.content).toContain("LESSON NOW");
  expect(drawer.messages[0]?.content).toContain("Use a real picture");
  expect((await marks(page)).filter((m) => m.name === "pre:draw")).toHaveLength(1);
  expect(calls.filter((c) => c.path === "/ai/chat")).toHaveLength(2);
  expect(await page.locator("[data-skeleton] .nomi-skeleton-label").count()).toBe(0);
});

test("route B v2: when the talk call is refused, the default route B transport answers", async ({ page }) => {
  const calls = await prepare(page, 100, 503);
  await start(page);
  await expect.poll(() => calls.some((c) => c.path === "/talk")).toBe(true);
  await expect
    .poll(async () => (await marks(page)).some((m) => m.name === "talk2:fallback"), { timeout: 30_000 })
    .toBe(true);
  await expect
    .poll(() => calls.filter((c) => c.path === "/ai/chat").length, { timeout: 30_000 })
    .toBeGreaterThan(0);
});

test("route B v2: a learner turn that cuts the call does not cancel the drawer, the next call pushes its parts", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const second = [event("say", { text: "Good, let us go on." }), event("done", {}), event("end", {})].join(
    "",
  );
  const calls = await prepare(page, 6000, 200, [TALK, second]);
  await start(page);
  await speakAll(page, 1);
  await expect.poll(async () => (await marks(page)).some((m) => m.name === "drawer:start")).toBe(true);
  await emit(page, "conversation.user.started_speaking");
  await emit(page, "conversation.user.stopped_speaking");
  await emit(page, "conversation.utterance", { role: "user", speech: "hmm I think the big one" });
  await expect
    .poll(() => calls.filter((c) => c.path === "/talk").length, { timeout: 30_000 })
    .toBeGreaterThan(1);
  await expect
    .poll(async () => (await marks(page)).filter((m) => m.name === "pen:block").length, { timeout: 30_000 })
    .toBe(2);
  const seen = await marks(page);
  expect(seen.some((m) => m.name === "drawer:adopted")).toBe(true);
  expect(seen.some((m) => m.name === "drawer:failed")).toBe(false);
  expect(calls.filter((c) => c.path === "/ai/chat")).toHaveLength(1);
});
