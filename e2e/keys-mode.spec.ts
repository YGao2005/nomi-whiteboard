import { expect, test, type Page, type Route } from "@playwright/test";
import { Learner, browserArgs } from "./s6/learner";
import { slideReply, TURN, watch, type AppWindow } from "./faults/kit";
import { CORS } from "./support/mock-api";
import { frame } from "./support/sse";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const KEY_A = "sk-ant-test-0000000000000000";
const KEY_T = "tavus-test-key-000000";
const SECOND = slideReply('slide("Fulcrum", 3, (g, t) => { K.tag(g, "fulcrum", [640, 360]); });');
const THIRD = slideReply('slide("Effort", 3, (g, t) => { K.tag(g, "effort", [640, 360]); });');
const REPAIR = ["```js", 'slide("Lever", 3, (g, t) => { K.tag(g, "pivot", [640, 360]); });', "```"].join(
  "\n",
);

type Reply = { text: string } | { status: number; body: unknown } | { drop: true };

const refuse = (status: number, message: string): Reply => ({
  status,
  body: { type: "error", error: { type: "api_error", message } },
});

interface Seen {
  host: string;
  url: string;
  method: string;
  text: string;
}

interface Rig {
  tutor: { model: string; key: string; thinking: unknown; stream: unknown }[];
  haiku: number;
  tavus: { method: string; path: string; body: unknown }[];
  seen: Seen[];
}

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    headers: { ...CORS, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

interface Setup {
  script?: Reply[];
  tavus?: (method: string, path: string) => { status: number; body: unknown } | null;
}

const rig = async (page: Page, setup: Setup = {}): Promise<Rig> => {
  const state: Rig = { tutor: [], haiku: 0, tavus: [], seen: [] };
  const queue = [...(setup.script ?? [{ text: TURN }])];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.hostname === "127.0.0.1") return;
    state.seen.push({
      host: url.host,
      url: request.url(),
      method: request.method(),
      text: `${JSON.stringify(request.headers())}${request.postData() ?? ""}`,
    });
  });
  await page.route("https://api.anthropic.com/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const sent = request.postDataJSON() as {
      model: string;
      max_tokens: number;
      stream?: boolean;
      thinking?: unknown;
    };
    const key = request.headers()["x-api-key"] ?? "";
    if (sent.max_tokens === 1) return json(route, 200, { content: [{ type: "text", text: "hi" }] });
    if (sent.model.includes("haiku")) {
      state.haiku += 1;
      return json(route, 200, { content: [{ type: "text", text: REPAIR }] });
    }
    state.tutor.push({ model: sent.model, key, thinking: sent.thinking, stream: sent.stream });
    const next = queue.shift() ?? { text: TURN };
    if ("drop" in next) return route.abort("internetdisconnected");
    if ("status" in next) return json(route, next.status, next.body);
    return route.fulfill({
      status: 200,
      headers: { ...CORS, "content-type": "text/event-stream" },
      body: frame(next.text),
    });
  });
  await page.route("https://tavusapi.com/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname.replace(/^\/v2/, "");
    const method = request.method();
    state.tavus.push({ method, path, body: request.postData() ? request.postDataJSON() : null });
    const forced = setup.tavus?.(method, path);
    if (forced) return json(route, forced.status, forced.body);
    if (method === "GET") return json(route, 200, { data: [] });
    if (path === "/tools") return json(route, 200, { tool_id: `t-${state.tavus.length.toString()}` });
    if (path === "/pals") return json(route, 200, { pal_id: "p-new" });
    if (path === "/conversations")
      return json(route, 200, { conversation_id: "c-1", conversation_url: "https://room.test/r" });
    return json(route, 200, {});
  });
  await page.addInitScript(() => {
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: () => undefined,
        leave: () => Promise.resolve(),
        onMessage: () => undefined,
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
      });
  });
  return state;
};

const begin = async (page: Page, query = "video=0"): Promise<Learner> => {
  await page.goto(`/lesson.html?${query}`);
  await page.getByRole("tab", { name: "Use your own keys" }).click();
  await page.getByLabel(/Anthropic API key/).fill(KEY_A);
  await page.getByLabel(/Tavus API key/).fill(KEY_T);
  await page.locator(".start-chip").first().click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  return new Learner(page);
};

const frames = (page: Page): Promise<number> =>
  page.evaluate(
    () => ((window as unknown as AppWindow).__app.controller.debugState()["frames"] as string[]).length,
  );

test("own keys: a whole lesson runs from the browser, with slides, answers, a face and an end", async ({
  page,
}) => {
  const problems = watch(page);
  const state = await rig(page, { script: [{ text: TURN }, { text: SECOND }, { text: THIRD }] });
  const learner = await begin(page);
  await learner.waitQuestion();
  await learner.chip("Left");
  await expect.poll(() => frames(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await learner.waitQuestion();
  await learner.type("the longer arm lifts more");
  await expect.poll(() => state.tutor.length, { timeout: 60_000 }).toBe(3);
  await expect.poll(() => frames(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
  await learner.transcript();
  await expect(page.locator('.nomi-transcript[data-thread="transcript"] [data-who="person"]')).toContainText([
    "Left",
    "the longer arm lifts more",
  ]);
  await learner.endLesson();

  expect(state.tutor.every((call) => call.model === "claude-sonnet-5-5" && call.key === KEY_A)).toBe(true);
  expect(state.tutor[0]?.thinking).toEqual({ type: "between_tools" });
  expect(state.tutor[0]?.stream).toBe(true);
  const created = state.tavus.filter((call) => call.method === "POST").map((call) => call.path);
  expect(created).toEqual(
    expect.arrayContaining([
      "/tools",
      "/pals",
      "/pals/p-new/tools",
      "/conversations",
      "/conversations/c-1/end",
    ]),
  );
  expect(created.filter((path) => path === "/tools")).toHaveLength(2);
  const conversation = state.tavus.find((call) => call.path === "/conversations");
  expect(conversation?.body).toMatchObject({ pal_id: "p-new", face_id: "r1ce7f5b22d4" });
  expect(problems()).toEqual([]);

  const hosts = [...new Set(state.seen.map((request) => request.host))].sort();
  expect(hosts).toEqual(["api.anthropic.com", "tavusapi.com"]);
  for (const request of state.seen) {
    const legal = request.host === "api.anthropic.com" ? KEY_A : KEY_T;
    const other = request.host === "api.anthropic.com" ? KEY_T : KEY_A;
    expect(request.text, `${request.method} ${request.url}`).toContain(legal);
    expect(request.text, `${request.method} ${request.url}`).not.toContain(other);
  }
});

test("own keys: a Tavus persona that already exists is reused, not made again", async ({ page }) => {
  const state = await rig(page, {
    tavus: (method, path) =>
      method === "GET" && path === "/pals"
        ? { status: 200, body: { data: [{ pal_id: "p-old", pal_name: "nomi-route-b" }] } }
        : null,
  });
  const learner = await begin(page);
  await learner.waitQuestion();
  const posts = state.tavus.filter((call) => call.method === "POST").map((call) => call.path);
  expect(posts).toEqual(["/conversations"]);
  expect(state.tavus.find((call) => call.path === "/conversations")?.body).toMatchObject({
    pal_id: "p-old",
  });
});

const PLAIN: { name: string; reply: Reply; toast: RegExp }[] = [
  {
    name: "bad key",
    reply: refuse(401, "invalid x-api-key"),
    toast: /Anthropic did not accept this key.*console\.anthropic\.com/,
  },
  {
    name: "no credit",
    reply: refuse(400, "Your credit balance is too low to access the Anthropic API."),
    toast: /no credit left.*Plans and Billing/,
  },
  {
    name: "usage limit",
    reply: refuse(
      400,
      "You have reached your specified API usage limits. You will regain access on 2027-01-01.",
    ),
    toast: /no credit left or has reached its usage limit.*Plans and Billing/,
  },
  {
    name: "rate limit",
    reply: refuse(429, "slow down"),
    toast: /too many requests.*Wait one minute/,
  },
  {
    name: "Anthropic busy",
    reply: refuse(529, "overloaded"),
    toast: /Anthropic is busy.*try again/,
  },
  {
    name: "network down",
    reply: { drop: true },
    toast: /cannot reach Anthropic.*internet connection/,
  },
];

for (const item of PLAIN) {
  test(`own keys: ${item.name} on the tutor says it in plain words and keeps the board`, async ({ page }) => {
    await rig(page, { script: [{ text: TURN }, item.reply, item.reply] });
    const learner = await begin(page);
    await learner.waitQuestion();
    await learner.chip("Left");
    await expect(page.locator(".nomi-app-toast")).toContainText(item.toast, { timeout: 60_000 });
    await expect(page.locator(".nomi-dock-notice").getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.locator(".viewport iframe")).toHaveCount(1);
  });
}

const TAVUS_FAULTS: { name: string; fault: Setup["tavus"]; toast: RegExp }[] = [
  {
    name: "Tavus minutes out",
    fault: (method, path) =>
      method === "POST" && path === "/conversations"
        ? { status: 400, body: { message: "You have run out of conversational credits." } }
        : null,
    toast: /no video minutes left.*voice only/,
  },
  {
    name: "bad Tavus key",
    fault: (method, path) =>
      method === "GET" && path === "/tools"
        ? { status: 401, body: { message: "Invalid access token" } }
        : null,
    toast: /Tavus did not accept this key.*voice only/,
  },
  {
    name: "Tavus already in a call",
    fault: (method, path) =>
      method === "POST" && path === "/conversations"
        ? { status: 429, body: { message: "Maximum concurrent conversations reached" } }
        : null,
    toast: /already in a video call.*voice only/,
  },
];

for (const item of TAVUS_FAULTS) {
  test(`own keys: ${item.name} says it in plain words and the lesson goes on by voice`, async ({ page }) => {
    await rig(page, item.fault ? { tavus: item.fault } : {});
    const learner = await begin(page);
    await expect(page.locator(".nomi-app-toast")).toContainText(item.toast, { timeout: 30_000 });
    await learner.waitQuestion();
  });
}

test("own keys: the repair call goes to Anthropic with the same key and returns the text", async ({
  page,
}) => {
  const state = await rig(page);
  await page.goto("/lesson.html?video=0");
  const text = await page.evaluate(async (key) => {
    const path = "/src/direct/anthropic.ts";
    const { DirectTransport } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../src/direct/anthropic");
    return new DirectTransport(key).complete(
      { role: "fast", system: "fix it", user: "slide" },
      new AbortController().signal,
    );
  }, KEY_A);
  expect(text).toContain("pivot");
  expect(state.haiku).toBe(1);
});

test("own keys: a reload keeps the keys mode, and Start lesson uses the same keys", async ({ page }) => {
  const state = await rig(page);
  await begin(page);
  await page.reload();
  await expect(page.getByRole("region", { name: "Start a lesson" })).toBeVisible();
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(() => state.tutor.length, { timeout: 60_000 }).toBe(2);
  expect(state.tutor.every((call) => call.key === KEY_A)).toBe(true);
});
