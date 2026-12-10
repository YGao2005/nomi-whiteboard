import { ANTHROPIC_URL, anthropicHeaders, send } from "../keys/providers";
import { explainError } from "../start/errors";
import { MessagesSse } from "../lesson/sse";
import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { Chat, ModelCall } from "../lesson/types";

interface Role {
  model: string;
  maxTokens: number;
  tutor: boolean;
}

const TUTOR: Role = { model: "claude-sonnet-5-5", maxTokens: 8000, tutor: true };
const FAST: Role = { model: "claude-haiku-5-5", maxTokens: 800, tutor: false };

export const roleOf = (name: string): Role => (name === "tutor" ? TUTOR : FAST);

export const bodyFor = (chat: Chat, stream: boolean): Record<string, unknown> => {
  const role = roleOf(chat.role);
  return {
    model: role.model,
    max_tokens: role.maxTokens,
    ...(role.tutor ? { thinking: { type: "between_tools" }, output_config: { effort: "medium" } } : {}),
    messages: [{ role: "user", content: chat.user }],
    stream,
    ...(chat.system === ""
      ? {}
      : { system: [{ type: "text", text: chat.system, cache_control: { type: "ephemeral" } }] }),
  };
};

const plain = (error: unknown): string => {
  const said = explainError(error, "anthropic");
  return `${said.title} ${said.fix}`;
};

export class DirectTransport implements ModelTransport {
  private readonly fetcher: typeof fetch;

  constructor(
    private readonly key: string,
    fetcher?: typeof fetch,
  ) {
    this.fetcher = fetcher ?? ((input, init) => fetch(input, init));
  }

  open(call: ModelCall, sink: ModelSink): () => void {
    const controller = new AbortController();
    let live = true;
    const fail = (message: string, text: string) => {
      if (!live) return;
      live = false;
      sink.fail({ message, limit: false, text });
    };
    if (!call.chat) {
      fail("the lesson prompt is not set", "The lesson prompt is not set.");
      return () => undefined;
    }
    void this.run(call.chat, sink, controller.signal, () => live).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      fail(error instanceof Error ? error.message : String(error), plain(error));
    });
    return () => {
      live = false;
      controller.abort();
    };
  }

  async complete(chat: Chat, signal: AbortSignal): Promise<string> {
    const response = await this.post(bodyFor(chat, false), signal);
    const body = (await response.json()) as { content?: { type?: string; text?: string }[] };
    return (body.content ?? []).map((block) => (block.type === "text" ? (block.text ?? "") : "")).join("");
  }

  private post(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    return send("anthropic", this.fetcher, `${ANTHROPIC_URL}/messages`, {
      method: "POST",
      headers: anthropicHeaders(this.key),
      body: JSON.stringify(body),
      signal,
    });
  }

  private async run(chat: Chat, sink: ModelSink, signal: AbortSignal, live: () => boolean): Promise<void> {
    const response = await this.post(bodyFor(chat, true), signal);
    if (!live()) return;
    if (!response.body) throw new Error("the reply had no body");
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
