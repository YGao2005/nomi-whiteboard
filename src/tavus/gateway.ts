export interface TavusStarted {
  conversationId: string;
  url: string;
  maxSeconds: number;
  channel?: string;
  realtime?: { url: string; key: string };
}

export interface TavusGateway {
  start(): Promise<TavusStarted>;
  end(conversationId: string): Promise<void>;
  beacon?(conversationId: string): boolean;
  beat?(conversationId: string): Promise<boolean>;
}

export interface GatewayOptions {
  url: string;
  code: string;
  talker?: { cap: number; talk?: string };
  fetch?: typeof fetch;
  sendBeacon?: (url: string, body: Blob) => boolean;
}

export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly limit: string = "",
  ) {
    super(`demo gateway ${status.toString()} ${reason}`);
  }
}

const failure = async (response: Response): Promise<GatewayError> => {
  const body = (await response.json().catch(() => null)) as { error?: unknown; limit?: unknown } | null;
  return new GatewayError(
    response.status,
    typeof body?.error === "string" ? body.error : "",
    typeof body?.limit === "string" ? body.limit : "",
  );
};

export const httpGateway = ({ url, code, talker, fetch: send, sendBeacon }: GatewayOptions): TavusGateway => {
  const base = url.replace(/\/+$/, "");
  const tokens = new Map<string, string>();
  const tokenBody = (conversationId: string) =>
    JSON.stringify({ conversation_id: conversationId, call_token: tokens.get(conversationId) });
  const post = (path: string, body: unknown): Promise<Response> =>
    (send ?? fetch)(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${code}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
  return {
    async start() {
      const response = await post(
        "/tavus/start",
        talker ? { route: "a", cap: talker.cap, ...(talker.talk ? { talk: talker.talk } : {}) } : {},
      );
      if (!response.ok) throw await failure(response);
      const body = (await response.json()) as {
        conversation_id?: unknown;
        conversation_url?: unknown;
        max_seconds?: unknown;
        call_token?: unknown;
        channel?: unknown;
        realtime_url?: unknown;
        realtime_key?: unknown;
      };
      const {
        conversation_id: id,
        conversation_url: room,
        max_seconds: max,
        call_token: token,
        channel,
      } = body;
      if (typeof id !== "string" || typeof room !== "string" || typeof max !== "number") {
        throw new GatewayError(502, "answer");
      }
      if (talker && (typeof token !== "string" || typeof channel !== "string"))
        throw new GatewayError(502, "answer");
      if (typeof token === "string") tokens.set(id, token);
      return {
        conversationId: id,
        url: room,
        maxSeconds: max,
        ...(typeof channel === "string" ? { channel } : {}),
        ...(typeof body.realtime_url === "string" &&
        typeof body.realtime_key === "string" &&
        body.realtime_url.startsWith("https://")
          ? { realtime: { url: body.realtime_url, key: body.realtime_key } }
          : {}),
      };
    },
    async end(conversationId) {
      const response = await post("/tavus/end", { conversation_id: conversationId });
      if (!response.ok && response.status !== 404) throw await failure(response);
    },
    beacon(conversationId) {
      if (!tokens.has(conversationId)) return false;
      const beacon = sendBeacon ?? ((to: string, body: Blob) => navigator.sendBeacon(to, body));
      return beacon(`${base}/tavus/end`, new Blob([tokenBody(conversationId)], { type: "text/plain" }));
    },
    async beat(conversationId) {
      if (!tokens.has(conversationId)) return true;
      const response = await (send ?? fetch)(`${base}/tavus/beat`, {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: tokenBody(conversationId),
      });
      return response.status !== 404 && response.status !== 401;
    },
  };
};
