import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Chunk = [at: number, text: string];

export interface Recorded {
  route: string;
  role?: string;
  status?: number;
  headersAt?: number;
  contentType?: string;
  chunks?: Chunk[];
  json?: unknown;
  events?: { at: number; name: string; data: Record<string, unknown> }[];
  blocks?: { at: number; code: string }[];
  request?: string;
}

export interface Learner {
  say: string;
  at?: number;
  afterQuestion?: number;
  delay?: number;
  speakMs?: number;
}

export interface Fixture {
  name?: string;
  topic?: string;
  endAt?: number;
  strict?: boolean;
  startDelayMs?: number;
  wordsPerSecond?: number;
  learner?: Learner[];
  messages?: Loaded["messages"];
  responses: Recorded[];
}

export interface Loaded {
  name: string;
  topic: string;
  endAt: number;
  strict: boolean;
  startDelayMs: number;
  wordsPerSecond: number;
  learner: Learner[];
  messages: { at: number; event_type: string; properties?: Record<string, unknown> }[];
  responses: Resp[];
}

export interface Resp {
  route: string;
  role?: string;
  status: number;
  headersAt: number;
  contentType: string;
  chunks: Chunk[];
}

export const START_JSON = {
  conversation_id: "replay-c1",
  conversation_url: "https://room.test/replay",
  max_seconds: 600,
};

const STREAM = "text/event-stream";

const anthropic = (blocks: { at: number; code: string }[]): Chunk[] => {
  const event = (type: string, body: Record<string, unknown>) =>
    `event: ${type}\ndata: ${JSON.stringify({ type, ...body })}\n\n`;
  const last = blocks.reduce((m, b) => Math.max(m, b.at), 0);
  return [
    [0, event("message_start", { message: { usage: { input_tokens: 9, output_tokens: 1 } } })],
    ...blocks.map((b): Chunk => [
      b.at,
      event("content_block_delta", {
        index: 0,
        delta: { type: "text_delta", text: `\`\`\`js\n${b.code}\n\`\`\`\n` },
      }),
    ]),
    [
      last + 1,
      event("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } }) +
        event("message_stop", {}),
    ],
  ];
};

const talk = (events: NonNullable<Recorded["events"]>): Chunk[] =>
  events.map((e): Chunk => [e.at, `event: ${e.name}\ndata: ${JSON.stringify(e.data)}\n\n`]);

const expand = (r: Recorded): Resp => {
  const sugar =
    r.json !== undefined
      ? ([[0, JSON.stringify(r.json)]] as Chunk[])
      : r.events
        ? talk(r.events)
        : r.blocks
          ? anthropic(r.blocks)
          : null;
  const chunks = r.chunks ?? sugar ?? [];
  const contentType =
    r.contentType ?? (r.json !== undefined ? "application/json" : chunks.length > 0 ? STREAM : "text/plain");
  return {
    route: r.route,
    ...(r.role === undefined ? {} : { role: r.role }),
    status: r.status ?? 200,
    headersAt: r.headersAt ?? 0,
    contentType,
    chunks,
  };
};

export const load = (fixture: Fixture, fallbackName: string): Loaded => {
  const responses = fixture.responses.map(expand);
  if (!responses.some((r) => r.route === "/tavus/start"))
    responses.unshift(expand({ route: "/tavus/start", json: START_JSON }));
  return {
    name: fixture.name ?? fallbackName,
    topic: fixture.topic ?? "How does a cache speed up reads?",
    endAt: fixture.endAt ?? 90,
    strict: fixture.strict ?? false,
    startDelayMs: fixture.startDelayMs ?? 300,
    wordsPerSecond: fixture.wordsPerSecond ?? 2.7,
    learner: fixture.learner ?? [],
    messages: fixture.messages ?? [],
    responses,
  };
};

export const FIXTURES = join(import.meta.dirname, "fixtures");

export const names = (): string[] =>
  readdirSync(FIXTURES)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .sort();

export const read = (name: string): Loaded => {
  const file = existsSync(name) ? name : join(FIXTURES, `${name}.json`);
  const fallback =
    file
      .split("/")
      .pop()
      ?.replace(/\.json$/, "") ?? name;
  return load(JSON.parse(readFileSync(file, "utf8")) as Fixture, fallback);
};
