import type { PictureReply } from "./pack";

export interface PictureAsk {
  what: string;
  parts: string[];
}

export interface PictureSource {
  fetch(ask: PictureAsk, signal: AbortSignal): Promise<PictureReply | null>;
}

export interface GatewayPicturesOptions {
  url: string;
  code: string;
  fetch?: typeof fetch;
}

const replyOf = (body: unknown): PictureReply | null => {
  if (typeof body !== "object" || body === null) return null;
  const reply = body as Partial<PictureReply>;
  const source = reply.source;
  if (typeof reply.data !== "string" || typeof reply.mime !== "string") return null;
  if (typeof reply.width !== "number" || typeof reply.height !== "number") return null;
  if (typeof reply.credit !== "string" || !source) return null;
  return {
    data: reply.data,
    mime: reply.mime,
    width: reply.width,
    height: reply.height,
    credit: reply.credit,
    source,
    parts: Array.isArray(reply.parts) ? reply.parts : [],
  };
};

export class GatewayPictures implements PictureSource {
  private readonly url: string;
  private readonly send: typeof fetch;

  constructor(private readonly options: GatewayPicturesOptions) {
    this.url = options.url.replace(/\/+$/, "");
    this.send = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async fetch(ask: PictureAsk, signal: AbortSignal): Promise<PictureReply | null> {
    try {
      const response = await this.send(`${this.url}/ai/picture`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.options.code}`, "content-type": "application/json" },
        body: JSON.stringify(ask),
        signal,
      });
      return response.ok ? replyOf(await response.json()) : null;
    } catch {
      return null;
    }
  }
}
