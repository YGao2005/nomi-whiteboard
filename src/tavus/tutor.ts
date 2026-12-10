export interface TutorOptions {
  url: string;
  code: string;
  system: string;
  onSentence: (text: string) => void;
  onFirstWord?: () => void;
  onEnd?: (reason: "done" | "cut" | "error") => void;
  fetch?: typeof fetch;
}

type Turn = { role: "user" | "assistant"; content: string };

const SENTENCE = /^([\s\S]*?[.!?])\s+/;

const deltas = async function* (body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5)) as { type?: string; delta?: { type?: string; text?: string } };
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
        yield event.delta.text;
      }
    }
    if (done) return;
  }
};

export class GatewayTutor {
  private history: Turn[] = [];
  private abort: AbortController | null = null;
  private epoch = 0;

  constructor(private readonly options: TutorOptions) {}

  cancel(): void {
    this.epoch += 1;
    this.abort?.abort();
    this.abort = null;
  }

  turn(user: string): void {
    this.cancel();
    const epoch = this.epoch;
    const abort = new AbortController();
    this.abort = abort;
    this.history.push({ role: "user", content: user });
    void this.run(epoch, abort);
  }

  private async run(epoch: number, abort: AbortController): Promise<void> {
    const { url, code, system, onSentence, onFirstWord, onEnd } = this.options;
    let spoken = "";
    let pending = "";
    const live = () => epoch === this.epoch;
    const say = (sentence: string) => {
      if (sentence === "") return;
      if (spoken === "") onFirstWord?.();
      spoken += `${spoken === "" ? "" : " "}${sentence}`;
      onSentence(sentence);
    };
    const flush = (final: boolean) => {
      for (let m = SENTENCE.exec(pending); m !== null; m = SENTENCE.exec(pending)) {
        pending = pending.slice(m[0].length);
        say((m[1] ?? "").trim());
      }
      if (final) say(pending.trim());
      if (final) pending = "";
    };
    try {
      const response = await (this.options.fetch ?? fetch)(`${url.replace(/\/+$/, "")}/ai/chat`, {
        method: "POST",
        headers: { authorization: `Bearer ${code}`, "content-type": "application/json" },
        body: JSON.stringify({
          role: "tutor",
          max_tokens: 400,
          messages: [{ role: "system", content: system }, ...this.history],
        }),
        signal: abort.signal,
      });
      if (!response.ok || !response.body) throw new Error(`tutor ${response.status.toString()}`);
      for await (const text of deltas(response.body)) {
        if (!live()) return;
        pending += text;
        flush(false);
      }
      if (!live()) return;
      flush(true);
      this.history.push({ role: "assistant", content: spoken });
      onEnd?.("done");
    } catch (error) {
      if (!live()) {
        if (spoken !== "") this.history.push({ role: "assistant", content: spoken });
        onEnd?.("cut");
        return;
      }
      onEnd?.("error");
      throw error;
    }
  }
}
