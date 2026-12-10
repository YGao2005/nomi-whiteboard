export const ANTHROPIC_URL = "https://api.anthropic.com/v1";
export const TAVUS_URL = "https://tavusapi.com/v2";
export const GATEWAY_URL = "https://asyacbakrmlfqchykyki.supabase.co/functions/v1/demo";

export const anthropicHeaders = (key: string): Record<string, string> => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
  "anthropic-dangerous-direct-browser-access": "true",
  "content-type": "application/json",
});

export const tavusHeaders = (key: string): Record<string, string> => ({
  "x-api-key": key,
  "content-type": "application/json",
});

export type Provider = "anthropic" | "tavus" | "gateway" | "wikimedia";

export interface Problem {
  provider: Provider;
  status: number;
  detail: string;
}

export class ProblemError extends Error {
  constructor(readonly problem: Problem) {
    super(`${problem.provider} ${problem.status.toString()} ${problem.detail}`);
  }
}

export const NETWORK = 0;

export const problemFrom = async (provider: Provider, response: Response): Promise<ProblemError> => {
  const text = await response.text().catch(() => "");
  let detail = text.slice(0, 400);
  try {
    const body = JSON.parse(text) as {
      error?: unknown;
      message?: unknown;
    };
    const inner = body.error;
    if (typeof inner === "string") detail = inner;
    else if (inner && typeof inner === "object" && "message" in inner && typeof inner.message === "string") {
      detail = inner.message;
    } else if (typeof body.message === "string") detail = body.message;
  } catch {
    detail = text.slice(0, 400);
  }
  return new ProblemError({ provider, status: response.status, detail });
};

export const networkProblem = (provider: Provider): ProblemError =>
  new ProblemError({ provider, status: NETWORK, detail: "network" });

export const send = async (
  provider: Provider,
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> => {
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw networkProblem(provider);
  }
  if (!response.ok) throw await problemFrom(provider, response);
  return response;
};
