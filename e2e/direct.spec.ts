import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { mock, type Handler } from "./support/mock-api";

const levers = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "packages",
    "lesson-wasm",
    "test",
    "fixtures",
    "tags",
    "levers",
    "question.html",
  ),
  "utf8",
);

const sse = (text: string, size = 37): string => {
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

const KEY = "sk-ant-test-0000000000000000";
const ANTHROPIC = "https://api.anthropic.com/**";

const run = async (page: Page, stop: string) =>
  page.evaluate(
    async ([key, until]) => {
      const path = "/e2e/support/drive-direct.ts";
      const module = (await import(path)) as typeof import("./support/drive-direct");
      return module.driveDirect(key, { system: "You teach on a board.", user: "Start." }, until, 5000);
    },
    [KEY, stop] as const,
  );

const types = (steps: { event: { type: string } }[]): string[] => steps.map((step) => step.event.type);

test.describe("the direct transport talks to Anthropic from the browser", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("a recorded stream draws the lesson and the request is the tutor request", async ({ page }) => {
    const seen = await mock(page, ANTHROPIC, () => ({
      status: 200,
      body: sse(levers),
      headers: { "content-type": "text/event-stream" },
    }));
    const { steps, effects } = await run(page, "stream_end");
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(seen[0]?.headers["x-api-key"]).toBe(KEY);
    expect(seen[0]?.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(seen[0]?.headers["anthropic-version"]).toBe("2023-06-01");
    expect(seen[0]?.headers["authorization"]).toBeUndefined();
    const body = JSON.parse(seen[0]?.body ?? "{}") as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "claude-sonnet-5-5",
      max_tokens: 8000,
      stream: true,
      thinking: { type: "between_tools" },
      output_config: { effort: "medium" },
      messages: [{ role: "user", content: "Start." }],
      system: [{ type: "text", text: "You teach on a board.", cache_control: { type: "ephemeral" } }],
    });
    expect(effects.filter((effect) => effect.type === "apply")).toHaveLength(8);
    expect(types(steps)).not.toContain("stream_error");
  });

  const refused: { name: string; reply: Handler; message: RegExp }[] = [
    {
      name: "bad key",
      reply: () => ({
        status: 401,
        json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
      }),
      message: /did not accept this key.*console\.anthropic\.com/,
    },
    {
      name: "no credit",
      reply: () => ({
        status: 400,
        json: {
          type: "error",
          error: {
            type: "invalid_request_error",
            message: "Your credit balance is too low to access the Anthropic API.",
          },
        },
      }),
      message: /no credit left.*Plans and Billing/,
    },
    {
      name: "rate limit",
      reply: () => ({
        status: 429,
        json: { type: "error", error: { type: "rate_limit_error", message: "slow" } },
      }),
      message: /too many requests.*Wait one minute/,
    },
    {
      name: "overloaded",
      reply: () => ({
        status: 529,
        json: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
      }),
      message: /busy right now/,
    },
  ];
  for (const item of refused) {
    test(`plain words: ${item.name}`, async ({ page }) => {
      await mock(page, ANTHROPIC, item.reply);
      const { steps } = await run(page, "stream_error");
      const failed = steps.find((step) => step.event.type === "stream_error");
      expect(String(failed?.event["message"])).toMatch(item.message);
    });
  }

  test("plain words: network down", async ({ page }) => {
    await page.route(ANTHROPIC, (route) => route.abort());
    const { steps } = await run(page, "stream_error");
    const failed = steps.find((step) => step.event.type === "stream_error");
    expect(String(failed?.event["message"])).toMatch(/cannot reach Anthropic.*internet connection/);
  });

  test("a reply that stops before message_stop is a stream error", async ({ page }) => {
    const whole = sse(levers.slice(0, levers.indexOf("<done")));
    await mock(page, ANTHROPIC, () => ({
      status: 200,
      body: whole.slice(0, whole.indexOf("event: message_delta")),
      headers: { "content-type": "text/event-stream" },
    }));
    const { steps } = await run(page, "stream_error");
    expect(types(steps)).toContain("stream_error");
  });
});
