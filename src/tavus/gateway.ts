export interface TavusStarted {
  conversationId: string;
  url: string;
  maxSeconds: number;
}

export interface TavusGateway {
  start(): Promise<TavusStarted>;
  end(conversationId: string): Promise<void>;
}

export interface GatewayOptions {
  url: string;
  code: string;
  fetch?: typeof fetch;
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

export const httpGateway = ({ url, code, fetch: send }: GatewayOptions): TavusGateway => {
  const base = url.replace(/\/+$/, "");
  const post = (path: string, body: unknown): Promise<Response> =>
    (send ?? fetch)(`${base}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${code}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    });
  return {
    async start() {
      const response = await post("/tavus/start", {});
      if (!response.ok) throw await failure(response);
      const body = (await response.json()) as {
        conversation_id?: unknown;
        conversation_url?: unknown;
        max_seconds?: unknown;
      };
      const { conversation_id: id, conversation_url: room, max_seconds: max } = body;
      if (typeof id !== "string" || typeof room !== "string" || typeof max !== "number") {
        throw new GatewayError(502, "answer");
      }
      return { conversationId: id, url: room, maxSeconds: max };
    },
    async end(conversationId) {
      const response = await post("/tavus/end", { conversation_id: conversationId });
      if (!response.ok && response.status !== 404) throw await failure(response);
    },
  };
};
