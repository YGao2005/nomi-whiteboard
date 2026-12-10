import { expect, type Page, type Route } from "@playwright/test";
import { CORS } from "../support/mock-api";
import { frame } from "../support/sse";
import { Learner } from "../s6/learner";

export const GATEWAY = "https://gw.test/demo";
const ASK = '<ask format="choice">Which side goes down?<option>Left</option><option>Right</option></ask>';
export const slideReply = (code: string): string =>
  [
    "say: A lever turns on a pivot.",
    "```js",
    code,
    "```",
    "say: Look at the lever.",
    ASK,
    '<done grade="null" finished="false"/>',
    "",
  ].join("\n");
const DRAWN = 'slide("Lever", 3, (g, t) => { K.tag(g, "pivot", [640, 360]); });';
export const TURN = slideReply(DRAWN);
const REPAIR = ["```js", DRAWN, "```"].join("\n");

type Reply =
  | { kind: "ok"; text: string; headers: Record<string, string> }
  | { kind: "refuse"; status: number; body: Record<string, unknown>; headers: Record<string, string> }
  | { kind: "raw"; body: string }
  | { kind: "drop" };

export const ok = (text = TURN, headers: Record<string, string> = {}): Reply => ({
  kind: "ok",
  text,
  headers,
});
export const refuse = (
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Reply => ({ kind: "refuse", status, body, headers });
export const drop = (): Reply => ({ kind: "drop" });
export const raw = (body: string): Reply => ({ kind: "raw", body });

export interface Gateway {
  roles: string[];
  kinds: string[];
  tutorCalls: () => number;
}

const answer = async (route: Route, reply: Reply): Promise<void> => {
  if (reply.kind === "drop") return route.abort("internetdisconnected");
  if (reply.kind === "raw")
    return route.fulfill({
      status: 200,
      headers: { ...CORS, "content-type": "text/event-stream" },
      body: reply.body,
    });
  if (reply.kind === "ok")
    return route.fulfill({
      status: 200,
      headers: { ...CORS, "content-type": "text/event-stream", ...reply.headers },
      body: frame(reply.text),
    });
  return route.fulfill({
    status: reply.status,
    headers: { ...CORS, "content-type": "application/json", ...reply.headers },
    body: JSON.stringify(reply.body),
  });
};

export const gateway = async (page: Page, script: Reply[], repair = REPAIR): Promise<Gateway> => {
  const roles: string[] = [];
  const kinds: string[] = [];
  const queue = [...script];
  await page.route(`${GATEWAY}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.url().endsWith("/status"))
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: "application/json",
        body: '{"ai":true,"tavus":true,"lessons_left":3}',
      });
    const sent = request.postDataJSON() as { role: string; messages: { content: string }[] };
    const role = sent.role;
    roles.push(role);
    kinds.push(/KIND: (\w+)/.exec(sent.messages[1]?.content ?? "")?.[1] ?? "");
    if (role === "fast") return answer(route, ok(repair));
    return answer(route, queue.shift() ?? ok());
  });
  return { roles, kinds, tutorCalls: () => roles.filter((role) => role !== "fast").length };
};

export interface Held {
  aborted: boolean;
  push: (text: string) => void;
}

export type Step = "pass" | { kind: "cut" | "hold"; head: string };

export type Planned = Window & { __plan: Step[]; __held: Held[] };

export type AppWindow = Window & { __app: import("../../src/app/app").LessonApp };

export const planStreams = async (page: Page, ...steps: Step[]): Promise<void> => {
  await page.addInitScript((plan) => {
    const w = window as unknown as Planned;
    const real = window.fetch.bind(window);
    w.__plan = plan;
    w.__held = [];
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const step = url.endsWith("/ai/chat") ? w.__plan.shift() : undefined;
      if (!step || step === "pass") return real(input, init);
      const encoder = new TextEncoder();
      const held: Held = { aborted: false, push: () => undefined };
      w.__held.push(held);
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(encoder.encode(step.head));
          held.push = (text) => {
            try {
              controller.enqueue(encoder.encode(text));
            } catch {
              held.aborted = true;
            }
          };
          if (step.kind === "cut") {
            setTimeout(() => {
              controller.error(new TypeError("network error"));
            }, 80);
          }
          init?.signal?.addEventListener("abort", () => {
            held.aborted = true;
          });
        },
      });
      return Promise.resolve(
        new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }),
      );
    };
  }, steps);
};

export const head = (text: string, events: number): string =>
  frame(text)
    .split("\n\n")
    .slice(0, events)
    .map((event) => `${event}\n\n`)
    .join("");

export const watch = (page: Page, allowed: RegExp[] = []): (() => string[]) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  return () => problems.filter((line) => !allowed.some((pattern) => pattern.test(line)));
};

export const STATUS_FAILURE = /Failed to load resource: the server responded with a status of (429|500)/;

export const begin = async (page: Page, query = "voice=none"): Promise<Learner> => {
  await page.goto(`/lesson.html?${query}&gw=${encodeURIComponent(GATEWAY)}`);
  await page.getByRole("tab", { name: "Use an invite code" }).click();
  await page.getByLabel("Invite code").fill("test-code-0000000000");
  await page.locator(".start-chip").first().click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  return new Learner(page);
};

export const midLesson = async (page: Page, query?: string): Promise<Learner> => {
  const learner = await begin(page, query);
  await learner.waitQuestion();
  return learner;
};

export const frames = (page: Page): Promise<number> =>
  page.evaluate(
    () => ((window as unknown as AppWindow).__app.controller.debugState()["frames"] as string[]).length,
  );

export const notice = (page: Page) => page.locator(".nomi-dock-notice");

export const transcriptWho = (page: Page, who: "person" | "nomi") =>
  page.locator(`.nomi-transcript[data-thread="transcript"] [data-who="${who}"]`);
