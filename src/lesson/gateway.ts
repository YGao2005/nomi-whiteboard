import type { ModelSink, ModelTransport } from "./transport";
import type { Chat, ModelCall } from "./types";
import { MessagesSse } from "./sse";

export interface GatewayOptions {
  url: string;
  code: string;
  fetch?: typeof fetch;
}

const MOST_BODY = 500;

const refusal = async (response: Response): Promise<{ message: string; limit: boolean }> => {
  const text = await response.text().catch(() => "");
  let body: { error?: unknown; limit?: unknown } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    body = {};
  }
  const limit = response.status === 429 && body.limit === "daily_limit";
  const reason = typeof body.error === "string" ? body.error : text.slice(0, MOST_BODY);
  return { message: `HTTP ${String(response.status)}: ${reason}`, limit };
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
    const fail = (message: string, limit: boolean) => {
      if (!live) return;
      live = false;
      sink.fail({ message, limit });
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
    const response = await this.send(`${this.url}/ai/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.code}`, "content-type": "application/json" },
      body: JSON.stringify({
        role: chat.role,
        messages: [
          { role: "system", content: chat.system },
          { role: "user", content: chat.user },
        ],
      }),
      signal,
    });
    if (!response.ok || !response.body) return "";
    const reader = response.body.getReader();
    const parser = new MessagesSse();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      const events = done ? parser.finish() : parser.push(value);
      for (const event of events) {
        if (event.kind === "delta") text += event.text;
      }
      if (done) return text;
    }
  }

  private async run(
    call: ModelCall,
    sink: ModelSink,
    signal: AbortSignal,
    live: () => boolean,
    fail: (message: string, limit: boolean) => void,
  ): Promise<void> {
    const { role, system, user } = call.chat ?? { role: "tutor", system: "", user: "" };
    const response = await this.send(`${this.url}/ai/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.code}`, "content-type": "application/json" },
      body: JSON.stringify({
        role,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal,
    });
    if (!live()) return;
    if (!response.ok) {
      const refused = await refusal(response);
      fail(refused.message, refused.limit);
      return;
    }
    if (response.headers.get("x-nomi-budget") === "low") sink.budget(true);
    if (!response.body) {
      fail("the reply had no body", false);
      return;
    }
    const reader = response.body.getReader();
    const parser = new MessagesSse();
    for (;;) {
      const { done, value } = await reader.read();
      if (!live()) return;
      const events = done ? parser.finish() : parser.push(value);
      for (const event of events) {
        if (event.kind === "delta") sink.delta(event.text);
      }
      if (done) break;
    }
    if (live()) sink.end();
  }
}
