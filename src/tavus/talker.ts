import drawerTemplate from "./drawer.md?raw";
import type { ModelSink, ModelTransport } from "../lesson/transport";
import { MessagesSse } from "../lesson/sse";
import type { Chat, ModelCall } from "../lesson/types";
import type { SpeechHandlers } from "./speaker";

export interface TalkerEvent {
  event: "turn" | "seg" | "end" | "cut";
  seq: string;
  at: number;
  kind?: string;
  text?: string;
  user?: string;
  cue?: boolean;
}

export interface TalkerFeed {
  subscribe(fn: (event: TalkerEvent) => void): () => void;
  close(): void;
}

export interface CallPort {
  send(type: string, properties?: Record<string, unknown>): boolean;
}

export type Draw = (chat: Chat, signal: AbortSignal, onText: (text: string) => void) => Promise<void>;

export interface TalkerOptions {
  call: CallPort;
  feed: TalkerFeed;
  draw: Draw;
  topic: string;
  onLearner: (text: string) => void;
  live: () => boolean;
  fallback: ModelTransport;
  whenQuiet?: (fn: () => void) => void;
  note?: (name: string, detail?: string) => void;
  wordsPerSecond?: number;
  drawerMs?: number;
  keepAliveMs?: number;
  giveUpMs?: number;
  after?: (fn: () => void, ms: number) => () => void;
}

interface Turn {
  seq: string;
  user: string;
  cue: boolean;
  segs: { kind: string; text: string }[];
  ended: boolean;
  brief: string | null;
  blocks: string[];
  drawn: boolean;
  drawer: AbortController | null;
}

interface Binding {
  call: ModelCall;
  sink: ModelSink;
  turn: Turn | null;
  segs: number;
  blocks: number;
  paceUntil: number;
  lastPush: number;
  done: boolean;
  timer: (() => void) | null;
}

const EVENTS = ["turn", "seg", "end", "cut"] as const;
const CONTEXT_MOST = 3500;
const KEEP_ALIVE_MS = 14_000;
const GIVE_UP_MS = 18_000;
const CODE = /```js\n([\s\S]*?)```/g;

export const sseFeed = (gateway: string, channel: string): TalkerFeed => {
  const source = new EventSource(
    `${gateway.replace(/\/+$/, "")}/tavus/events?channel=${encodeURIComponent(channel)}`,
  );
  const listeners = new Set<(event: TalkerEvent) => void>();
  for (const name of EVENTS) {
    source.addEventListener(name, (message) => {
      const payload = JSON.parse((message as MessageEvent<string>).data) as Omit<TalkerEvent, "event">;
      for (const fn of [...listeners]) fn({ ...payload, event: name });
    });
  }
  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    close() {
      source.close();
    },
  };
};

export const gatewayDraw =
  (gateway: string, code: string, send: typeof fetch = (input, init) => fetch(input, init)): Draw =>
  async (chat, signal, onText) => {
    const response = await send(`${gateway.replace(/\/+$/, "")}/ai/chat`, {
      method: "POST",
      headers: { authorization: `Bearer ${code}`, "content-type": "application/json" },
      body: JSON.stringify({
        role: chat.role,
        messages: [
          { role: "system", content: chat.system },
          { role: "user", content: chat.user },
        ],
      }),
      signal,
    });
    if (!response.ok || !response.body) throw new Error(`drawer ${response.status.toString()}`);
    const reader = response.body.getReader();
    const parser = new MessagesSse();
    for (;;) {
      const { done, value } = await reader.read();
      for (const event of done ? parser.finish() : parser.push(value)) {
        if (event.kind === "delta") onText(event.text);
      }
      if (done) return;
    }
  };

const HEARTBEAT_MS = 25_000;

export type SocketFactory = (url: string) => WebSocket;

export const realtimeFeed = (
  realtime: { url: string; key: string },
  channel: string,
  socket: SocketFactory = (url) => new WebSocket(url),
): TalkerFeed => {
  const listeners = new Set<(event: TalkerEvent) => void>();
  const topic = `realtime:${channel}`;
  const address = `${realtime.url.replace(/^http/, "ws").replace(/\/+$/, "")}/realtime/v1/websocket?apikey=${encodeURIComponent(realtime.key)}&vsn=1.0.0`;
  let ref = 0;
  let tries = 0;
  let closed = false;
  let beat: ReturnType<typeof setInterval> | undefined;
  let live: WebSocket | null = null;
  const send = (ws: WebSocket, event: string, payload: Record<string, unknown>, on = topic) => {
    ref += 1;
    ws.send(
      JSON.stringify({ topic: on, event, payload, ref: String(ref), join_ref: on === topic ? "1" : null }),
    );
  };
  const open = () => {
    const ws = socket(address);
    live = ws;
    ws.onopen = () => {
      tries = 0;
      send(ws, "phx_join", {
        config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false },
        access_token: realtime.key,
      });
      beat = setInterval(() => {
        send(ws, "heartbeat", {}, "phoenix");
      }, HEARTBEAT_MS);
    };
    ws.onmessage = (message: MessageEvent<string>) => {
      const frame = JSON.parse(message.data) as {
        topic?: string;
        event?: string;
        payload?: { event?: string; payload?: unknown };
      };
      const name = EVENTS.find((e) => e === frame.payload?.event);
      if (frame.topic !== topic || frame.event !== "broadcast" || !name) return;
      const payload = { ...(frame.payload?.payload as Omit<TalkerEvent, "event">), event: name };
      for (const fn of [...listeners]) fn(payload);
    };
    ws.onclose = () => {
      clearInterval(beat);
      if (closed) return;
      tries += 1;
      setTimeout(open, Math.min(5000, 250 * 2 ** tries));
    };
  };
  open();
  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    close() {
      closed = true;
      clearInterval(beat);
      live?.close();
    },
  };
};

const section = (text: string, start: string, end: string): string => {
  const a = text.indexOf(start);
  if (a < 0) return "";
  const b = text.indexOf(end, a + start.length);
  return text.slice(a + start.length, b < 0 ? undefined : b).trim();
};

export const drawerChat = (core: Chat, brief: string): Chat => {
  const drawing = section(core.system, "# Drawing", "# Memory of the slides");
  const api = /```ts\n([\s\S]*?)```/.exec(drawing)?.[1]?.trimEnd() ?? "";
  const packs = section(
    drawing,
    "Checked pictures and icons come from the lists below, by exact name.",
    "Any other thing whose look",
  );
  return {
    role: "drawer",
    system: drawerTemplate.replace("{{api}}", api).replace("{{packs}}", packs),
    user: `BRIEF:\n${brief}\n\n${core.user}`,
  };
};

export const lessonContext = (topic: string, call: ModelCall | null, asked = ""): string => {
  const user = call?.chat?.user ?? "";
  const line = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(user)?.[1] ?? "none";
  const brief = call?.brief;
  const question = typeof brief?.["question"] === "string" ? brief["question"] : asked || "none";
  return [
    "LESSON NOW",
    `topic: ${topic}`,
    `step: ${typeof brief?.["stage"] === "string" ? brief["stage"] : "start"}, turn kind: ${brief?.kind ?? "start"}`,
    `open question: ${question}`,
    `SLIDES SO FAR: ${line("SLIDES SO FAR")}`,
    `CAST: ${line("CAST")}`,
  ]
    .join("\n")
    .slice(0, CONTEXT_MOST);
};

const askFixed = (text: string): string =>
  text.replace(/<ask\b([^>]*)\bformat="([^"]*)"/, (whole, before: string, format: string) => {
    if (!format.includes("|")) return whole;
    return `<ask${before}format="${text.includes("<option") ? "choice" : "talk"}"`;
  });

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

export class SilentSpeaker {
  readonly kind = "tavus" as const;
  speed = 1;

  say(_text: string, on: SpeechHandlers): void {
    queueMicrotask(() => {
      on.done();
    });
  }

  stop(): void {
    return;
  }
}

export class TalkerTransport implements ModelTransport {
  private readonly turns: Turn[] = [];
  private binding: Binding | null = null;
  private chat: Chat | null = null;
  private lastCall: ModelCall | null = null;
  private context = "";
  private begun = false;
  private asked = "";
  private readonly off: () => void;

  constructor(private readonly options: TalkerOptions) {
    this.off = options.feed.subscribe((event) => {
      this.receive(event);
    });
  }

  dispose(): void {
    this.off();
    this.options.feed.close();
    for (const turn of this.turns) turn.drawer?.abort();
  }

  private note(name: string, detail?: string): void {
    this.options.note?.(name, detail);
  }

  private after(fn: () => void, ms: number): () => void {
    if (this.options.after) return this.options.after(fn, ms);
    const id = setTimeout(fn, ms);
    return () => {
      clearTimeout(id);
    };
  }

  complete(chat: Chat, signal: AbortSignal): Promise<string> {
    return this.options.fallback.complete?.(chat, signal) ?? Promise.resolve("");
  }

  syncContext(): void {
    const text = lessonContext(this.options.topic, this.lastCall, this.asked);
    if (text === this.context) return;
    if (this.options.call.send("conversation.overwrite_llm_context", { context: text })) this.context = text;
  }

  open(call: ModelCall, sink: ModelSink): () => void {
    if (!this.options.live()) return this.options.fallback.open(call, sink);
    if (call.chat) this.chat = call.chat;
    this.lastCall = call;
    this.syncContext();
    const binding: Binding = {
      call,
      sink,
      turn: null,
      segs: 0,
      blocks: 0,
      paceUntil: 0,
      lastPush: this.now(),
      done: false,
      timer: null,
    };
    this.binding = binding;
    const waiting = this.turns.find((t) => !t.ended || t.segs.length > 0);
    if (waiting) this.bind(waiting);
    else this.cue(call);
    return () => {
      binding.done = true;
      binding.timer?.();
      if (this.binding === binding) this.binding = null;
      if (binding.turn) this.forget(binding.turn);
    };
  }

  private cue(call: ModelCall): void {
    const kind = call.brief.kind;
    const did =
      call.request.did && call.request.did !== "nothing"
        ? ` The person did: ${call.request.did.slice(0, 300)}`
        : "";
    const text = this.begun ? `[lesson] Next turn: ${kind}.${did}` : "[lesson] Begin the lesson.";
    this.begun = true;
    const send = () => {
      if (this.binding?.call !== call || this.binding.turn) return;
      this.note("talker:cue", text);
      this.options.call.send("conversation.respond", { text });
    };
    if (this.options.whenQuiet) this.options.whenQuiet(send);
    else send();
  }

  private find(seq: string): Turn | undefined {
    return this.turns.find((t) => t.seq === seq);
  }

  private forget(turn: Turn): void {
    turn.drawer?.abort();
    const at = this.turns.indexOf(turn);
    if (at >= 0) this.turns.splice(at, 1);
  }

  private receive(event: TalkerEvent): void {
    if (event.event === "turn") {
      const turn: Turn = {
        seq: event.seq,
        user: event.user ?? "",
        cue: event.cue === true,
        segs: [],
        ended: false,
        brief: null,
        blocks: [],
        drawn: true,
        drawer: null,
      };
      for (const old of this.turns.filter((t) => t !== this.binding?.turn)) this.forget(old);
      this.turns.push(turn);
      this.note("talker:turn", turn.cue ? "cue" : turn.user.slice(0, 60));
      if (this.binding && !this.binding.turn) this.bind(turn);
      else if (!turn.cue) this.options.onLearner(turn.user);
      if (!turn.cue) this.asked = "";
      return;
    }
    const turn = this.find(event.seq);
    if (!turn) return;
    if (event.event === "seg") {
      turn.segs.push({ kind: event.kind ?? "say", text: event.text ?? "" });
      if (event.kind === "brief") this.startDrawer(turn, event.text ?? "");
    }
    if (event.event === "end" || event.event === "cut") {
      turn.ended = true;
      if (event.event === "cut" && turn.segs.length === 0) {
        if (this.binding?.turn === turn) this.binding.turn = null;
        this.forget(turn);
        return;
      }
    }
    this.pump();
  }

  private startDrawer(turn: Turn, brief: string): void {
    const chat = this.chat;
    if (!chat) return;
    turn.brief = brief;
    turn.drawn = false;
    const abort = new AbortController();
    turn.drawer = abort;
    let text = "";
    const stop = this.after(() => {
      abort.abort();
    }, this.options.drawerMs ?? 60_000);
    this.note("drawer:start");
    this.options
      .draw(drawerChat(chat, brief), abort.signal, (delta) => {
        text += delta;
        const blocks = [...text.matchAll(CODE)].map((m) => m[1] ?? "");
        if (blocks.length > turn.blocks.length) {
          if (turn.blocks.length === 0) this.note("drawer:first-block");
          turn.blocks = blocks;
          this.pump();
        }
      })
      .catch((error: unknown) => {
        this.note("drawer:failed", error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        stop();
        turn.drawn = true;
        this.note("drawer:done", String(turn.blocks.length));
        this.pump();
      });
  }

  private bind(turn: Turn): void {
    const binding = this.binding;
    if (!binding) return;
    binding.turn = turn;
    this.note("talker:bound", turn.seq);
    this.pump();
  }

  private now(): number {
    return performance.now();
  }

  private push(b: Binding, text: string): void {
    b.sink.delta(text);
    b.lastPush = this.now();
  }

  private pump(): void {
    const b = this.binding;
    const turn = b?.turn;
    if (!b || !turn || b.done) return;
    b.timer?.();
    b.timer = null;
    while (b.blocks < turn.blocks.length) this.push(b, `\`\`\`js\n${turn.blocks[b.blocks++] ?? ""}\`\`\`\n`);
    const drawing = turn.brief !== null && !turn.drawn;
    while (b.segs < turn.segs.length) {
      const seg = turn.segs[b.segs];
      if (!seg) break;
      if (seg.kind === "brief") {
        b.segs++;
        continue;
      }
      if ((seg.kind === "ask" || seg.kind === "done") && drawing) {
        const give = b.lastPush + (this.options.giveUpMs ?? GIVE_UP_MS) - this.now();
        b.timer = this.after(
          () => {
            this.note("drawer:late");
            turn.drawer?.abort();
          },
          Math.max(give, 0),
        );
        return;
      }
      if (seg.kind === "say" && drawing) {
        const now = this.now();
        const paced = b.blocks > 0 ? b.paceUntil : Infinity;
        const due = Math.min(paced, b.lastPush + (this.options.keepAliveMs ?? KEEP_ALIVE_MS));
        if (now < due) {
          b.timer = this.after(() => {
            this.pump();
          }, due - now);
          return;
        }
      }
      this.push(b, `${seg.kind === "ask" ? askFixed(seg.text) : seg.text}\n`);
      b.segs++;
      if (seg.kind === "ask") {
        this.asked = seg.text
          .replace(/<option\b[^>]*>[\s\S]*?<\/option>/g, "")
          .replace(/<[^>]*>/g, "")
          .trim();
        this.syncContext();
      }
      if (seg.kind === "say") {
        b.paceUntil = this.now() + (words(seg.text) / (this.options.wordsPerSecond ?? 2.5)) * 1000;
      }
    }
    if (!turn.ended || drawing) return;
    b.done = true;
    this.binding = null;
    this.forget(turn);
    this.note("talker:end", turn.seq);
    b.sink.end();
  }
}
