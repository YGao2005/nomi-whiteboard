import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Page } from "@playwright/test";
import type { Chunk, Fixture, Recorded } from "./fixture";

interface Piece {
  slot: number;
  route: string;
  role: string;
  request: string;
  status: number;
  headersAt: number;
  contentType: string;
  chunk?: Chunk;
  end?: boolean;
}

const REQUEST_KEPT = 3000;

const tee = (marker: string): void => {
  const w = window as unknown as { __v2Rec: (piece: Piece) => void };
  const realFetch = window.fetch.bind(window);
  let slots = 0;
  const roleOf = (text: string): string => {
    try {
      const role = (JSON.parse(text) as { role?: unknown }).role;
      return typeof role === "string" ? role : "";
    } catch {
      return "";
    }
  };
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const at = url.indexOf(marker);
    if (at < 0 || (init?.method ?? "GET").toUpperCase() !== "POST") return realFetch(input, init);
    const slot = slots++;
    const t0 = performance.now();
    const route = url.slice(at + marker.length).split("?")[0] ?? "";
    const request = typeof init?.body === "string" ? init.body : "";
    const role = roleOf(request);
    const response = await realFetch(input, init);
    const head = {
      slot,
      route,
      role,
      request,
      status: response.status,
      headersAt: Math.round(performance.now() - t0),
      contentType: response.headers.get("content-type") ?? "",
    };
    w.__v2Rec(head);
    if (!response.body) return response;
    const [forApp, forRecord] = response.body.tee();
    const decoder = new TextDecoder();
    const readable = /json|text|event-stream/.test(head.contentType);
    void (async () => {
      const reader = forRecord.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (readable)
            w.__v2Rec({
              ...head,
              chunk: [Math.round(performance.now() - t0), decoder.decode(value, { stream: true })],
            });
        }
      } finally {
        w.__v2Rec({ ...head, end: true });
      }
    })().catch(() => undefined);
    return new Response(forApp, { status: response.status, headers: response.headers });
  };
};

const redact = (text: string): string => {
  try {
    const body = JSON.parse(text) as Record<string, unknown>;
    const out: Record<string, unknown> = { ...body, conversation_id: "replay-c1" };
    if ("conversation_url" in out) out["conversation_url"] = "https://room.test/replay";
    if ("call_token" in out) out["call_token"] = "replay-token";
    if ("channel" in out) out["channel"] = "replay-channel";
    delete out["realtime_url"];
    delete out["realtime_key"];
    return JSON.stringify(out);
  } catch {
    return text;
  }
};

export interface Recording {
  save: (file: string, extra?: Partial<Fixture>) => Promise<string>;
}

export const recordGateway = async (page: Page, marker = "/functions/v1/demo"): Promise<Recording> => {
  const slots = new Map<number, Recorded>();
  await page.exposeFunction("__v2Rec", (piece: Piece) => {
    const slot = slots.get(piece.slot) ?? {
      route: piece.route,
      ...(piece.role === "" ? {} : { role: piece.role }),
      status: piece.status,
      headersAt: piece.headersAt,
      contentType: piece.contentType,
      chunks: [] as Chunk[],
      request: piece.request.slice(0, REQUEST_KEPT),
    };
    slots.set(piece.slot, slot);
    if (piece.chunk) slot.chunks?.push(piece.chunk);
  });
  await page.addInitScript(tee, marker);
  return {
    async save(file, extra = {}) {
      const marks = await page.evaluate(
        () =>
          (
            window as unknown as { __app?: { marks: () => { name: string; at: number; detail?: string }[] } }
          ).__app?.marks() ?? [],
      );
      const click = marks.find((m) => m.name === "click:start")?.at ?? 0;
      const learner = marks
        .filter((m) => m.name === "learner-said")
        .map((m) => ({ at: Math.round((m.at - click) / 100) / 10, say: m.detail ?? "" }));
      const responses = [...slots.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, r]): Recorded => {
          if (r.route === "/tavus/start") {
            const body = (r.chunks ?? []).map((c) => c[1]).join("");
            return { ...r, chunks: [[0, redact(body)]] };
          }
          return r;
        });
      const fixture: Fixture = { learner, responses, ...extra };
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(fixture, null, 1)}\n`);
      return file;
    },
  };
};
