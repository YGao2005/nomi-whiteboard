import type { Keys } from "../keys/store";
import type { ModelTransport } from "../lesson/transport";
import { DirectTransport } from "./anthropic";
import { WikimediaPictures, type PictureReply, type PictureSource } from "./pictures";
import { DirectTavus, type TavusGatewayLike } from "./tavus";

export interface Backend {
  transport: ModelTransport;
  tavus: TavusGatewayLike;
  pictures: PictureSource;
}

export interface BackendOptions {
  fetch?: typeof fetch;
  storage?: Storage;
}

export const gatewayPictures = (url: string, code: string, fetcher: typeof fetch): PictureSource => ({
  async fetch(ask: { what: string; parts: string[] }, signal?: AbortSignal): Promise<PictureReply | null> {
    const response = await fetcher(`${url.replace(/\/+$/, "")}/ai/picture`, {
      method: "POST",
      headers: { authorization: `Bearer ${code}`, "content-type": "application/json" },
      body: JSON.stringify({ what: ask.what, parts: ask.parts }),
      ...(signal ? { signal } : {}),
    });
    return response.ok ? ((await response.json()) as PictureReply) : null;
  },
});

export const createKeysBackend = (keys: Keys, options: BackendOptions = {}): Backend => {
  const fetcher = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  return {
    transport: new DirectTransport({ key: keys.anthropic, fetch: fetcher }),
    tavus: new DirectTavus({
      key: keys.tavus,
      fetch: fetcher,
      ...(options.storage ? { storage: options.storage } : {}),
    }),
    pictures: new WikimediaPictures({ anthropicKey: keys.anthropic, fetch: fetcher }),
  };
};
