import type { Page, Route } from "@playwright/test";

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
  "access-control-expose-headers": "x-nomi-budget, retry-after",
};

export interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

export type Handler = (request: Seen) => {
  status: number;
  json?: unknown;
  body?: string;
  headers?: Record<string, string>;
};

export const answer = async (route: Route, reply: ReturnType<Handler>): Promise<void> => {
  await route.fulfill({
    status: reply.status,
    headers: {
      ...CORS,
      "content-type": reply.json === undefined ? "text/plain" : "application/json",
      ...reply.headers,
    },
    body: reply.json === undefined ? (reply.body ?? "") : JSON.stringify(reply.json),
  });
};

export const mock = async (page: Page, pattern: string | RegExp, handler: Handler): Promise<Seen[]> => {
  const seen: Seen[] = [];
  await page.route(pattern, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    const entry = {
      url: request.url(),
      method: request.method(),
      headers: request.headers(),
      body: request.postData() ?? "",
    };
    seen.push(entry);
    await answer(route, handler(entry));
  });
  return seen;
};
