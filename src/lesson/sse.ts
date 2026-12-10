export type SseEvent = { kind: "delta"; text: string } | { kind: "done" };

export const CUT = "the stream ended before the answer finished";

export class SseError extends Error {}

const truncate = (text: string, most: number): string => Array.from(text).slice(0, most).join("");

const parseData = (data: string): SseEvent | null => {
  if (data === "[DONE]") return { kind: "done" };
  let event: {
    type?: string;
    delta?: { type?: string; text?: string };
    error?: { message?: string };
    choices?: { delta?: { content?: string | null } }[];
  };
  try {
    event = JSON.parse(data) as typeof event;
  } catch {
    throw new SseError(`bad event ${truncate(data, 200)}`);
  }
  if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
    return { kind: "delta", text: event.delta.text };
  }
  const chunk = event.choices?.[0]?.delta?.content;
  if (chunk) return { kind: "delta", text: chunk };
  if (event.type === "message_stop") return { kind: "done" };
  if (event.type === "error") {
    throw new SseError(event.error?.message ?? JSON.stringify(event.error));
  }
  return null;
};

export class MessagesSse {
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });
  private buffer = "";
  private finished = false;

  push(bytes: Uint8Array): SseEvent[] {
    let text: string;
    try {
      text = this.decoder.decode(bytes, { stream: true });
    } catch {
      throw new SseError("invalid UTF-8");
    }
    this.buffer += text;
    const events: SseEvent[] = [];
    for (let at = this.buffer.indexOf("\n"); at >= 0; at = this.buffer.indexOf("\n")) {
      const line = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at + 1);
      this.line(line, events);
    }
    return events;
  }

  finish(): SseEvent[] {
    const events: SseEvent[] = [];
    this.line(this.buffer, events);
    this.buffer = "";
    if (!this.finished) throw new SseError(CUT);
    return events;
  }

  private line(raw: string, events: SseEvent[]): void {
    const line = raw.replace(/[\r\n]+$/, "");
    if (!line.startsWith("data:")) return;
    const data = line.slice("data:".length).trim();
    if (!data) return;
    const event = parseData(data);
    if (event?.kind === "done") this.finished = true;
    if (event) events.push(event);
  }
}

export async function* deltas(
  body: ReadableStream<Uint8Array>,
  live: () => boolean = () => true,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const parser = new MessagesSse();
  for (;;) {
    const { done, value } = await reader.read();
    if (!live()) return;
    for (const event of done ? parser.finish() : parser.push(value)) {
      if (event.kind === "delta") yield event.text;
    }
    if (done) return;
  }
}
