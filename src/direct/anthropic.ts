import { ANTHROPIC_URL, anthropicHeaders, send } from "../keys/providers";
import { explainError } from "../start/errors";
import { MessagesSse } from "../lesson/sse";
import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { ModelCall } from "../lesson/types";

export const TUTOR_MODEL = "claude-sonnet-5-5";
export const TUTOR_MAX_TOKENS = 8000;

export interface DirectOptions {
  key: string;
  fetch?: typeof fetch;
}

export const tutorBody = (system: string, user: string): Record<string, unknown> => ({
  model: TUTOR_MODEL,
  max_tokens: TUTOR_MAX_TOKENS,
  thinking: { type: "between_tools" },
  output_config: { effort: "medium" },
  messages: [{ role: "user", content: user }],
  stream: true,
  ...(system === ""
    ? {}
    : { system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] }),
});

export class DirectTransport implements ModelTransport {
  private readonly key: string;
  private readonly fetcher: typeof fetch;

  constructor(options: DirectOptions) {
    this.key = options.key;
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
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
    void this.run(call.chat, sink, controller.signal, () => live).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      const said = explainError(error, "anthropic");
      fail(`${said.title} ${said.fix}`, false);
    });
    return () => {
      live = false;
      controller.abort();
    };
  }

  private async run(
    chat: NonNullable<ModelCall["chat"]>,
    sink: ModelSink,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<void> {
    const response = await send("anthropic", this.fetcher, `${ANTHROPIC_URL}/messages`, {
      method: "POST",
      headers: anthropicHeaders(this.key),
      body: JSON.stringify(tutorBody(chat.system, chat.user)),
      signal,
    });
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
