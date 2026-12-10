import { TAVUS_URL, send, tavusHeaders } from "../keys/providers";
import { FACE_ID, ensurePersona } from "../tavus/persona";
import type { TavusGateway, TavusStarted } from "../tavus/gateway";

export const OWN_KEYS_MAX_SECONDS = 900;
const LEFT_TIMEOUT_SECONDS = 10;
const ABSENT_TIMEOUT_SECONDS = 60;

export const conversationBody = (palId: string, maxSeconds: number): Record<string, unknown> => ({
  pal_id: palId,
  face_id: FACE_ID,
  conversation_name: "nomi whiteboard lesson",
  test_mode: false,
  properties: {
    max_call_duration: maxSeconds,
    participant_left_timeout: LEFT_TIMEOUT_SECONDS,
    participant_absent_timeout: ABSENT_TIMEOUT_SECONDS,
  },
});

const textOf = (body: unknown, name: string): string => {
  const value =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>)[name] : undefined;
  if (typeof value !== "string" || value === "") throw new Error(`Tavus answered without ${name}`);
  return value;
};

export class DirectTavus implements TavusGateway {
  private readonly fetcher: typeof fetch;
  private palId: Promise<string> | null = null;

  constructor(
    private readonly key: string,
    fetcher?: typeof fetch,
    private readonly maxSeconds = OWN_KEYS_MAX_SECONDS,
  ) {
    this.fetcher = fetcher ?? ((input, init) => fetch(input, init));
  }

  private async call(method: string, path: string, body?: unknown, keepalive = false): Promise<unknown> {
    const response = await send("tavus", this.fetcher, `${TAVUS_URL}${path}`, {
      method,
      headers: tavusHeaders(this.key),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(keepalive ? { keepalive: true } : {}),
    });
    return response.json().catch(() => null);
  }

  private pal(): Promise<string> {
    this.palId ??= ensurePersona((method, path, body) => this.call(method, path, body)).then(
      (made) => made.palId,
      (error: unknown) => {
        this.palId = null;
        throw error;
      },
    );
    return this.palId;
  }

  async start(): Promise<TavusStarted> {
    const reply = await this.call(
      "POST",
      "/conversations",
      conversationBody(await this.pal(), this.maxSeconds),
    );
    const url = textOf(reply, "conversation_url");
    if (!url.startsWith("https://")) throw new Error("Tavus answered with a bad call address");
    return { conversationId: textOf(reply, "conversation_id"), url, maxSeconds: this.maxSeconds };
  }

  async end(conversationId: string): Promise<void> {
    try {
      await this.call("POST", `/conversations/${encodeURIComponent(conversationId)}/end`, undefined, true);
    } catch (error) {
      const status = (error as { problem?: { status?: number } }).problem?.status;
      if (status !== 404) throw error;
    }
  }
}
