import type { ModelSink, ModelTransport } from "./transport";
import type { Chat, ModelCall } from "./types";
import { deltas } from "./sse";

export interface GatewayOptions {
  url: string;
  code: string;
  fetch?: typeof fetch;
}

const MOST_BODY = 500;

export const userContent = (chat: Chat): string | { type: string; [field: string]: unknown }[] =>
  chat.image
    ? [
        { type: "image_url", image_url: { url: chat.image } },
        { type: "text", text: chat.user },
      ]
    : chat.user;

export interface Refusal {
  message: string;
  limit: boolean;
  resetAt?: number;
}

const resetOf = (response: Response, body: { reset_at?: unknown }): number | undefined => {
  const given = typeof body.reset_at === "string" ? Date.parse(body.reset_at) : Number.NaN;
  if (Number.isFinite(given)) return given;
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 : undefined;
};

export const refusal = async (response: Response): Promise<Refusal> => {
  const text = await response.text().catch(() => "");
  let body: { error?: unknown; limit?: unknown; reset_at?: unknown } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    body = {};
  }
  const budget =
    typeof body.limit === "string" && body.limit !== "rate_limit" && body.limit.endsWith("_limit");
  const limit = response.status === 429 && budget;
  const reason = typeof body.error === "string" ? body.error : text.slice(0, MOST_BODY);
  const resetAt = response.status === 429 ? resetOf(response, body) : undefined;
  return {
    message: `HTTP ${String(response.status)}: ${reason}`,
    limit,
    ...(resetAt === undefined ? {} : { resetAt }),
  };
};

export class GatewayTransport implements ModelTransport {
  private readonly url: string;
  private readonly code: string;
  private readonly send: typeof fetch;

  constructor(options: GatewayOptions) {
    this.url = options.url.replace(/\/+$/, "");
    this.code = options.code;
    this.send = options.fetch ?? ((input, init) => fetch(input, init));
  }

  open(call: ModelCall, sink: ModelSink): () => void {
    const controller = new AbortController();
    let live = true;
    const fail = (message: string, limit: boolean, resetAt?: number) => {
      if (!live) return;
      live = false;
      sink.fail({ message, limit, ...(resetAt === undefined ? {} : { resetAt }) });
    };
    if (!call.chat) {
      fail("the lesson prompt is not set", false);
      return () => undefined;
    }
    void this.run(call, sink, controller.signal, () => live, fail).catch((error: unknown) => {
      fail(error instanceof Error ? error.message : String(error), false);
    });
    return () => {
      live = false;
      controller.abort();
    };
  }

  async complete(chat: Chat, signal: AbortSignal): Promise<string> {
    const response = await this.post(chat, signal);
    if (!response.ok || !response.body) return "";
    let text = "";
    for await (const delta of deltas(response.body)) text += delta;
    return text;
  }

  private post(chat: Chat, signal: AbortSignal): Promise<Response> {
    return this.send(`${this.url}/ai/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.code}`, "content-type": "application/json" },
      body: JSON.stringify({
        role: chat.role,
        messages: [
          { role: "system", content: chat.system },
          { role: "user", content: userContent(chat) },
        ],
      }),
      signal,
    });
  }

  private async run(
    call: ModelCall,
    sink: ModelSink,
    signal: AbortSignal,
    live: () => boolean,
    fail: (message: string, limit: boolean, resetAt?: number) => void,
  ): Promise<void> {
    const response = await this.post(call.chat ?? { role: "tutor", system: "", user: "" }, signal);
    if (!live()) return;
    if (!response.ok) {
      const refused = await refusal(response);
      fail(refused.message, refused.limit, refused.resetAt);
      return;
    }
    if (response.headers.get("x-nomi-budget") === "low") sink.budget(true);
    if (!response.body) {
      fail("the reply had no body", false);
      return;
    }
    for await (const text of deltas(response.body, live)) sink.delta(text);
    if (live()) sink.end();
  }
}
