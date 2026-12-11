import { refusal, type Refusal } from "../lesson/gateway";

export interface Ticket {
  ticket: string;
  expiresIn: number;
  maxSeconds: number;
}

export class SpeechError extends Error {
  constructor(
    message: string,
    readonly refused: Refusal | null = null,
  ) {
    super(message);
  }

  get limit(): boolean {
    return this.refused?.limit === true;
  }
}

export interface SpeechLink {
  ticket(): Promise<Ticket>;
  listenUrl(): string;
  listenProtocols(ticket: string): string[];
  speak(text: string, voice: string, signal: AbortSignal): Promise<Response>;
}

export interface SpeechLinkOptions {
  url: string;
  code: string;
  fetch?: typeof fetch;
}

const DEFAULT_SECONDS = 60;
export const TICKET_PROTOCOL = "nomi.ticket";

export const speechLink = (options: SpeechLinkOptions): SpeechLink => {
  const base = options.url.replace(/\/+$/, "");
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  const headers = { authorization: `Bearer ${options.code}`, "content-type": "application/json" };
  return {
    ticket: async () => {
      let response: Response;
      try {
        response = await send(`${base}/speech/ticket`, { method: "POST", headers });
      } catch {
        throw new SpeechError("the speech route could not be reached");
      }
      if (!response.ok) {
        const refused = await refusal(response);
        throw new SpeechError(refused.message, refused);
      }
      const body = (await response.json().catch(() => null)) as {
        ticket?: unknown;
        expires_in?: unknown;
        max_seconds?: unknown;
      } | null;
      if (typeof body?.ticket !== "string") throw new SpeechError("the speech ticket was not valid");
      return {
        ticket: body.ticket,
        expiresIn: typeof body.expires_in === "number" ? body.expires_in : 30,
        maxSeconds: typeof body.max_seconds === "number" ? body.max_seconds : DEFAULT_SECONDS,
      };
    },
    listenUrl: () => {
      const socket = new URL(`${base}/speech/listen`, location.href);
      socket.protocol = socket.protocol === "https:" ? "wss:" : "ws:";
      return socket.toString();
    },
    listenProtocols: (ticket) => [TICKET_PROTOCOL, ticket],
    speak: (text, voice, signal) =>
      send(`${base}/speech/speak`, {
        method: "POST",
        headers,
        body: JSON.stringify({ text, voice }),
        signal,
      }),
  };
};
