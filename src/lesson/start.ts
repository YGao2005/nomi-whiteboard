import { refusal, type Refusal } from "./gateway";

export type Admission = { ok: true } | ({ ok: false } & Refusal);

export interface LessonStarts {
  take(): Promise<Admission>;
  release(): void;
}

export interface StartsOptions {
  url: string;
  code: string;
  key?: string;
  fetch?: typeof fetch;
}

const REFUSED = new Set([401, 403, 429]);

export const gatewayStarts = (options: StartsOptions): LessonStarts => {
  const base = options.url.replace(/\/+$/, "");
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  const key = options.key ?? crypto.randomUUID();
  let released = false;
  const post = (path: string): Promise<Response> =>
    send(`${base}/ai/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${options.code}`, "content-type": "application/json" },
      body: JSON.stringify({ kind: "lesson", key }),
      keepalive: true,
    });
  return {
    take: async () => {
      try {
        const response = await post("start");
        if (response.ok || !REFUSED.has(response.status)) {
          await response.body?.cancel().catch(() => undefined);
          return { ok: true };
        }
        return { ok: false, ...(await refusal(response)) };
      } catch {
        return { ok: true };
      }
    },
    release: () => {
      if (released) return;
      released = true;
      void post("start/release")
        .then((response) => response.body?.cancel())
        .catch(() => undefined);
    },
  };
};
