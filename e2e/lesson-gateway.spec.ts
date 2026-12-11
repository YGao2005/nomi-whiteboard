import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { frame } from "./support/sse";

const fixtures = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "packages",
  "lesson-wasm",
  "test",
  "fixtures",
);

const levers = readFileSync(join(fixtures, "tags", "levers", "question.html"), "utf8");

const limit = {
  error: "rate_limited",
  limit: "daily_limit",
  cap: 20,
  used: 20,
  reset_at: "2026-12-11T00:00:00Z",
  plan: "free",
};

interface Seen {
  url: string;
  authorization: string | undefined;
  body: unknown;
}

const run = async (
  page: import("@playwright/test").Page,
  reply: { status: number; headers?: Record<string, string>; body: string },
  until: string,
) => {
  const seen: Seen[] = [];
  await page.route("**/gateway/ai/chat", async (route) => {
    const request = route.request();
    seen.push({
      url: new URL(request.url()).pathname,
      authorization: request.headers()["authorization"],
      body: request.postDataJSON() as unknown,
    });
    await route.fulfill({
      status: reply.status,
      headers: { "content-type": "text/event-stream", ...reply.headers },
      body: reply.body,
    });
  });
  const result = await page.evaluate(
    async ([code, stop]) => {
      const path = "/e2e/support/drive.ts";
      const module = (await import(path)) as typeof import("./support/drive");
      const done = await module.drive("/gateway", code, (steps) =>
        steps.some((step) => step.event.type === stop),
      );
      return { steps: done.steps, effects: done.effects };
    },
    ["invite-123", until] as const,
  );
  return { seen, ...result };
};

const types = (steps: { event: { type: string } }[]): string[] => steps.map((step) => step.event.type);

test.describe("the gateway transport streams a tutor reply into the lesson host", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("a recorded Anthropic stream draws the lesson, and the request is the one native sends", async ({
    page,
  }) => {
    const { seen, steps, effects } = await run(page, { status: 200, body: frame(levers) }, "stream_end");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("/gateway/ai/chat");
    expect(seen[0]?.authorization).toBe("Bearer invite-123");
    const body = seen[0]?.body as { role: string; messages: { role: string; content: string }[] };
    expect(Object.keys(body).sort()).toEqual(["messages", "role"]);
    expect(body.role).toBe("tutor");
    expect(body.messages.map((message) => message.role)).toEqual(["system", "user"]);
    expect(body.messages[0]?.content).toContain("declare const K");
    expect(body.messages[0]?.content).not.toContain("<!-- canvas");
    expect(body.messages[1]?.content).toContain("KIND: question");
    expect(effects.filter((effect) => effect.type === "apply")).toHaveLength(8);
    expect(effects.some((effect) => effect.type === "transcript")).toBe(true);
    expect(types(steps)).not.toContain("stream_error");
  });

  test("the budget header gives budget_low", async ({ page }) => {
    const { steps } = await run(
      page,
      { status: 200, headers: { "x-nomi-budget": "low" }, body: frame(levers) },
      "stream_end",
    );
    expect(types(steps)).toContain("budget_low");
    const plain = await run(page, { status: 200, body: frame(levers) }, "stream_end");
    expect(types(plain.steps)).not.toContain("budget_low");
  });

  test("a 429 with the daily limit gives limit_reached", async ({ page }) => {
    const { steps } = await run(
      page,
      { status: 429, headers: { "content-type": "application/json" }, body: JSON.stringify(limit) },
      "limit_reached",
    );
    expect(types(steps)).toContain("limit_reached");
    expect(types(steps)).not.toContain("stream_error");
  });

  test("a 429 for the rate limit and a 500 give a stream error with the reason", async ({ page }) => {
    const rate = await run(
      page,
      {
        status: 429,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...limit, limit: "rate_limit" }),
      },
      "stream_error",
    );
    const failed = rate.steps.find((step) => step.event.type === "stream_error");
    expect(failed?.event["message"]).toContain("HTTP 429");
    const down = await run(
      page,
      {
        status: 500,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ error: "model_error" }),
      },
      "stream_error",
    );
    const broke = down.steps.find((step) => step.event.type === "stream_error");
    expect(broke?.event["message"]).toBe("HTTP 500: model_error");
  });

  test("a reply that stops before message_stop is a stream error, not a finished turn", async ({ page }) => {
    const whole = frame(levers.slice(0, levers.indexOf("<done")));
    const cut = whole.slice(0, whole.indexOf("event: message_delta"));
    const { steps } = await run(page, { status: 200, body: cut }, "stream_error");
    const failed = steps.find((step) => step.event.type === "stream_error");
    expect(failed?.event["message"]).toBe("the stream ended before the answer finished");
  });
});

test.describe("the gateway transport reads a stream", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  const listen = (page: import("@playwright/test").Page, script: string) =>
    page.evaluate(async (steps) => {
      const path = "/src/lesson/gateway.ts";
      const { GatewayTransport } = (await import(path)) as typeof import("../src/lesson/gateway");
      const encoder = new TextEncoder();
      const log: string[] = [];
      const held: {
        controller: ReadableStreamDefaultController<Uint8Array> | null;
        signal: AbortSignal | null | undefined;
      } = { controller: null, signal: null };
      const fetcher: typeof fetch = (_input, init) => {
        held.signal = init?.signal;
        const body = new ReadableStream<Uint8Array>({
          start: (c) => {
            held.controller = c;
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      };
      const sink = {
        budget: (low: boolean) => log.push(`budget:${String(low)}`),
        delta: (text: string) => log.push(`delta:${text}`),
        end: () => log.push("end"),
        fail: (e: { message: string; limit: boolean }) => log.push(`fail:${e.message}:${String(e.limit)}`),
      };
      const transport = new GatewayTransport({ url: "https://x.test/demo/", code: "c", fetch: fetcher });
      const abort = transport.open(
        {
          turn: 1,
          brief: { kind: "teach" },
          request: {} as never,
          chat: { role: "tutor", system: "s", user: "u" },
        },
        sink,
      );
      const wait = () => new Promise((resolve) => setTimeout(resolve, 30));
      const text = (word: string) =>
        encoder.encode(
          `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: word } })}\n\n`,
        );
      const offer = (name: string): Uint8Array =>
        name === "stop" ? encoder.encode('data: {"type":"message_stop"}\n\n') : text(name);
      await wait();
      const out: string[] = [];
      for (const step of steps) {
        const [kind, arg = ""] = step.split(":");
        if (kind === "send") held.controller?.enqueue(offer(arg));
        if (kind === "bytes") for (const byte of offer(arg)) held.controller?.enqueue(Uint8Array.of(byte));
        if (kind === "close") held.controller?.close();
        if (kind === "cut") held.controller?.error(new TypeError("network error"));
        if (kind === "abort") abort();
        await wait();
      }
      out.push(...log, `aborted:${String(held.signal?.aborted)}`);
      return out;
    }, script.split(","));

  test("deltas arrive as the bytes do, one byte at a time and across a multi-byte character", async ({
    page,
  }) => {
    const log = await listen(page, "bytes:ok ✓,send:more,send:stop,close");
    expect(log.filter((line) => line.startsWith("delta:")).join("")).toBe("delta:ok ✓delta:more");
    expect(log).toContain("end");
    expect(log.some((line) => line.startsWith("fail"))).toBe(false);
  });

  test("a network cut after some text is one failure, after the text, and no end", async ({ page }) => {
    const log = await listen(page, "send:one,send:two,cut");
    expect(log).toEqual(["delta:one", "delta:two", "fail:network error:false", "aborted:false"]);
  });

  test("a stream that closes without message_stop fails with the native text", async ({ page }) => {
    const log = await listen(page, "send:one,close");
    expect(log).toEqual([
      "delta:one",
      "fail:the stream ended before the answer finished:false",
      "aborted:false",
    ]);
  });

  test("abort stops the reads: nothing more is given, and the request is aborted", async ({ page }) => {
    const log = await listen(page, "send:one,abort,send:two,cut");
    expect(log).toEqual(["delta:one", "aborted:true"]);
  });
});

test.describe("a turn that looks at the board carries one picture", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  const calls = (page: import("@playwright/test").Page, events: object[], look: boolean) =>
    page.evaluate(
      async ([sent, withLook]) => {
        const get = async (path: string) => (await import(path)) as unknown;
        const { load } = (await get("/src/lesson/brain.ts")) as typeof import("../src/lesson/brain");
        const { LessonHost } = (await get("/src/lesson/host.ts")) as typeof import("../src/lesson/host");
        const { RealClock } = (await get("/src/lesson/clock.ts")) as typeof import("../src/lesson/clock");
        const { loadPromptAssets } = (await get(
          "/src/lesson/prompt.ts",
        )) as typeof import("../src/lesson/prompt");
        await load();
        const seen: { kind: string; look: boolean | undefined; image: string | undefined }[] = [];
        const host = new LessonHost({
          clock: new RealClock(),
          transport: {
            open: (call) => {
              seen.push({ kind: call.request.kind, look: call.request.look, image: call.chat?.image });
              return () => undefined;
            },
          },
          prompt: await loadPromptAssets(),
          view: () => ({ view: [0, 0, 1280, 720], focus: null }),
          ...(withLook ? { look: () => Promise.resolve("data:image/jpeg;base64,/9j/AAAA") } : {}),
          onEffect: () => undefined,
          onAction: () => undefined,
        });
        host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
        await new Promise((resolve) => setTimeout(resolve, 100));
        for (const event of sent) {
          host.send(event as never);
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        host.dispose();
        return seen.filter((call) => call.kind === "answer");
      },
      [events, look] as const,
    );

  test("a circle attaches the board picture to its answer turn only", async ({ page }) => {
    const answers = await calls(
      page,
      [{ type: "circled", text: 'I circled the label "cache" of the table. What does it mean?', near: null }],
      true,
    );
    expect(answers).toEqual([{ kind: "answer", look: true, image: "data:image/jpeg;base64,/9j/AAAA" }]);
  });

  test("a typed question that points at the board attaches it, and one that does not sends text only", async ({
    page,
  }) => {
    const pointing = await calls(page, [{ type: "ask", text: "what does this part do?" }], true);
    expect(pointing.map((call) => call.image)).toEqual(["data:image/jpeg;base64,/9j/AAAA"]);
    const plain = await calls(page, [{ type: "ask", text: "what is a cache?" }], true);
    expect(plain).toEqual([{ kind: "answer", look: undefined, image: undefined }]);
  });

  test("without a board picture the turn still goes out as text", async ({ page }) => {
    const answers = await calls(page, [{ type: "ask", text: "what does this part do?" }], false);
    expect(answers).toEqual([{ kind: "answer", look: true, image: undefined }]);
  });

  test("the gateway sends the picture as an image part before the text, and not in the system prompt", async ({
    page,
  }) => {
    const body = await page.evaluate(async () => {
      const path = "/src/lesson/gateway.ts";
      const { GatewayTransport } = (await import(path)) as typeof import("../src/lesson/gateway");
      let sent = "";
      const fetcher: typeof fetch = (_input, init) => {
        sent = init?.body as string;
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start: (c) => {
                c.close();
              },
            }),
            { status: 200 },
          ),
        );
      };
      const transport = new GatewayTransport({ url: "https://x.test/demo", code: "c", fetch: fetcher });
      transport.open(
        {
          turn: 1,
          brief: { kind: "answer" },
          request: {} as never,
          chat: { role: "tutor", system: "s", user: "u", image: "data:image/jpeg;base64,/9j/AAAA" },
        },
        { budget: () => undefined, delta: () => undefined, end: () => undefined, fail: () => undefined },
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      return JSON.parse(sent) as { messages: { role: string; content: unknown }[] };
    });
    expect(body.messages[0]).toEqual({ role: "system", content: "s" });
    expect(body.messages[1]?.content).toEqual([
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/AAAA" } },
      { type: "text", text: "u" },
    ]);
  });
  test("the drawer chat keeps the picture of the turn", async ({ page }) => {
    const image = await page.evaluate(async () => {
      const path = "/src/tavus/talker.ts";
      const { drawerChat } = (await import(path)) as typeof import("../src/tavus/talker");
      const core = { role: "tutor", system: "# Drawing\nx\n# Memory of the slides", user: "u" };
      return [
        drawerChat({ ...core, image: "data:image/jpeg;base64,/9j/AAAA" }, "b").image,
        drawerChat(core, "b").image,
      ];
    });
    expect(image).toEqual(["data:image/jpeg;base64,/9j/AAAA", undefined]);
  });
});
