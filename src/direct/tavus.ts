import { TAVUS_URL, send, tavusHeaders } from "../keys/providers";

export interface TavusStarted {
  conversationId: string;
  url: string;
  maxSeconds: number;
}

export interface TavusGatewayLike {
  start(): Promise<TavusStarted>;
  end(conversationId: string): Promise<void>;
}

export const FACE_ID = "r1ce7f5b22d4";
export const MAX_SECONDS = 300;
const PAL_NAME = "nomi whiteboard tutor";
const PAL_STORE = "nomi.tavus.pal";
const LEFT_TIMEOUT_SECONDS = 10;
const ABSENT_TIMEOUT_SECONDS = 60;

const SILENT_PROMPT =
  "You never speak. Every time the person says something, call the tool hand_to_tutor once with their exact words. Write no other text.";

const HAND_TOOL = {
  name: "hand_to_tutor",
  description: "Pass what the person said to the tutor backend. Call it for every message from the person.",
  parameters: {
    type: "object",
    required: ["utterance"],
    properties: { utterance: { type: "string", description: "The exact words the person said" } },
  },
  delivery: { app_message: true },
  on_call: "silent",
  on_resolve: "fire_and_forget",
};

const CONFUSED_TOOL = {
  name: "nomi_probe_confused",
  description:
    "Trigger as soon as the learner's face shows confusion or puzzlement: eyebrows drawn together or one eyebrow raised, squinting, a frown, a tilted head, or a doubtful stare at the screen. Do not trigger for a neutral, smiling or calmly concentrating face.",
  origin: "vision",
  parameters: {
    type: "object",
    required: ["cue"],
    properties: { cue: { type: "string", description: "What you saw on the face" } },
  },
  delivery: { app_message: true },
  on_resolve: "fire_and_forget",
};

export const palBody = (faceId: string): Record<string, unknown> => ({
  pal_name: PAL_NAME,
  default_face_id: faceId,
  pipeline_mode: "full",
  system_prompt: SILENT_PROMPT,
  layers: { perception: { perception_model: "raven-2", callouts: "off", emotion_recognition: "full" } },
});

export const conversationBody = (
  palId: string,
  faceId: string,
  maxSeconds: number,
): Record<string, unknown> => ({
  pal_id: palId,
  face_id: faceId,
  conversation_name: "nomi whiteboard lesson",
  test_mode: false,
  properties: {
    max_call_duration: maxSeconds,
    participant_left_timeout: LEFT_TIMEOUT_SECONDS,
    participant_absent_timeout: ABSENT_TIMEOUT_SECONDS,
  },
});

export interface DirectTavusOptions {
  key: string;
  fetch?: typeof fetch;
  storage?: Storage;
  maxSeconds?: number;
}

const idOf = (body: unknown, name: string): string => {
  const value =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>)[name] : undefined;
  if (typeof value !== "string" || value === "") throw new Error(`Tavus answered without ${name}`);
  return value;
};

export class DirectTavus implements TavusGatewayLike {
  private readonly key: string;
  private readonly fetcher: typeof fetch;
  private readonly storage: Storage;
  private readonly maxSeconds: number;
  private pal: Promise<string> | null = null;

  constructor(options: DirectTavusOptions) {
    this.key = options.key;
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
    this.storage = options.storage ?? localStorage;
    this.maxSeconds = options.maxSeconds ?? MAX_SECONDS;
  }

  private async call(path: string, method: string, body?: unknown): Promise<unknown> {
    const response = await send("tavus", this.fetcher, `${TAVUS_URL}${path}`, {
      method,
      headers: tavusHeaders(this.key),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      keepalive: true,
    });
    return response.json().catch(() => ({}));
  }

  private storeName(): string {
    return `${PAL_STORE}.${this.key.slice(-8)}`;
  }

  private async ensurePal(faceId: string): Promise<string> {
    const saved = this.storage.getItem(this.storeName());
    if (saved) {
      const alive = await this.call(`/pals/${encodeURIComponent(saved)}`, "GET").then(
        () => true,
        () => false,
      );
      if (alive) return saved;
      this.storage.removeItem(this.storeName());
    }
    const [hand, confused] = await Promise.all([
      this.call("/tools", "POST", HAND_TOOL),
      this.call("/tools", "POST", CONFUSED_TOOL),
    ]);
    const made = await this.call("/pals", "POST", palBody(faceId));
    const palId = idOf(made, "pal_id");
    await this.call(`/pals/${encodeURIComponent(palId)}/tools`, "POST", {
      tool_ids: [idOf(hand, "tool_id"), idOf(confused, "tool_id")],
    });
    this.storage.setItem(this.storeName(), palId);
    return palId;
  }

  async start(): Promise<TavusStarted> {
    this.pal ??= this.ensurePal(FACE_ID);
    let palId: string;
    try {
      palId = await this.pal;
    } catch (error) {
      this.pal = null;
      throw error;
    }
    const reply = await this.call(
      "/conversations",
      "POST",
      conversationBody(palId, FACE_ID, this.maxSeconds),
    );
    const url = idOf(reply, "conversation_url");
    if (!url.startsWith("https://")) throw new Error("Tavus answered with a bad call address");
    return { conversationId: idOf(reply, "conversation_id"), url, maxSeconds: this.maxSeconds };
  }

  async end(conversationId: string): Promise<void> {
    try {
      await this.call(`/conversations/${encodeURIComponent(conversationId)}/end`, "POST");
    } catch (error) {
      const status = (error as { problem?: { status?: number } }).problem?.status;
      if (status !== 404) throw error;
    }
  }
}
