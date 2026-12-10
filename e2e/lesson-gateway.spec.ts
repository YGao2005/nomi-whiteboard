import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const fixtures = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "packages",
  "lesson-wasm",
  "test",
  "fixtures",
);

const levers = readFileSync(join(fixtures, "tags", "levers", "question.html"), "utf8");

const frame = (text: string, size = 37): string => {
  const parts = Array.from({ length: Math.ceil(text.length / size) }, (_, k) =>
    text.slice(k * size, (k + 1) * size),
  );
  const events = [
    { type: "message_start", message: { usage: { input_tokens: 9, output_tokens: 1 } } },
    ...parts.map((part) => ({
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: part },
    })),
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } },
    { type: "message_stop" },
  ];
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
};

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
