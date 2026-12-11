import drawerTemplate from "./drawer.md?raw";
import { boardText, namesOf } from "./frame";
import type { ModelSink, ModelTransport } from "../lesson/transport";
import { MessagesSse } from "../lesson/sse";
import { userContent } from "../lesson/gateway";
import type { Chat, ModelCall } from "../lesson/types";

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
  onFaceStart?: (fn: () => void) => void;
  anchorMs?: number;
  note?: (name: string, detail?: string) => void;
  noticed?: () => string[];
  wordsPerSecond?: number;
  drawerMs?: number;
  windowMs?: number;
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
  briefAt: number;
  walk: boolean;
  walkSent: boolean;
  walkFrom: number;
  walkDone: boolean;
  anchor: number | null;
  next: number;
  skip: number;
  carried: number;
  orphan: boolean;
}

interface Binding {
  call: ModelCall;
  sink: ModelSink;
  turn: Turn | null;
  paceUntil: number;
  lastPush: number;
  pushed: number;
  closed: boolean;
  done: boolean;
  timer: (() => void) | null;
}

interface Plan {
  block: (j: number) => number;
  line: (i: number) => number;
  needs: (i: number) => number;
}

export interface Ready {
  name: string;
  tags: string[];
  block: number;
}

const EVENTS = ["turn", "seg", "end", "cut"] as const;
const CONTEXT_MOST = 3500;
const WINDOW_MS = 30_000;
export const BEGIN_CUE = "[lesson] Begin the lesson. Greet the person in one short line first.";
const ANCHOR_MS = 5_000;
const NOTICE_SYNC_MS = 2_000;
const LEAD_MS = 1_000;
const THING = /thing\(\s*"([^"]+)"/g;
const TAG = /K\.tag\(\s*\w+\s*,\s*"([^"]+)"/g;
const SAY_NAME = /^say\[([^\]]+)\]:/;
export const CUES: Record<string, string> = {
  question: "Ask the next question: a new case one step on. Teach one or two lines first if it needs them.",
  teach: "Teach the next idea, with a picture.",
  worked_example: "Walk through one worked example on the board.",
  practice: "Give one practice question.",
  review: "Review what the person learned in two or three lines, then ask one question.",
  summary: "Sum up the lesson in two or three lines. No question.",
  hint: "Give a hint for the open question. Do not give the answer.",
  feedback: "Give feedback on the person's last answer.",
};
export const NULL_DONE = '<done grade="null" finished="false"/>';
export const CODE = /```js\n([\s\S]*?)```/g;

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
          { role: "user", content: userContent(chat) },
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

export const readyOf = (blocks: string[]): Ready[] => {
  const things: Ready[] = [];
  blocks.forEach((code, block) => {
    const starts = [...code.matchAll(THING)];
    starts.forEach((m, k) => {
      const name = m[1] ?? "";
      const end = starts[k + 1]?.index ?? code.length;
      const tags = [...code.slice(m.index, end).matchAll(TAG)].map((t) => t[1] ?? "");
      if (name && !things.some((t) => t.name === name)) things.push({ name, tags, block });
    });
  });
  return things;
};

export const boardMessage = (ready: Ready[], brief: string): string => {
  const named = namesOf(brief);
  const missing = named.filter((n) => !ready.some((t) => t.name === n));
  return [
    "[board] Ready to draw, in order:",
    ...ready.map((t) => `- ${t.name} | tags: ${t.tags.map((tag) => `"${tag}"`).join(", ") || "none"}`),
    ...(missing.length > 0 ? [`Not drawn: ${missing.join(", ")}`] : []),
    "Walk them now.",
  ].join("\n");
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
    system: drawerTemplate
      .replace("{{board}}", boardText(brief))
      .replace("{{api}}", api)
      .replace("{{packs}}", packs),
    user: `BRIEF:\n${brief}\n\n${core.user}`,
    ...(core.image ? { image: core.image } : {}),
  };
};

const briefQuestion = (call: ModelCall | null): string | undefined => {
  const question = call?.brief["question"];
  return typeof question === "string" ? question : undefined;
};

export const lessonContext = (
  topic: string,
  call: ModelCall | null,
  asked = "",
  noticed: string[] = [],
): string => {
  const user = call?.chat?.user ?? "";
  const line = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(user)?.[1] ?? "none";
  const brief = call?.brief;
  const base = [
    "LESSON NOW",
    `topic: ${topic}`,
    `step: ${typeof brief?.["stage"] === "string" ? brief["stage"] : "start"}, turn kind: ${brief?.kind ?? "start"}`,
    `open question: ${briefQuestion(call) ?? (asked || "none")}`,
    `SLIDES SO FAR: ${line("SLIDES SO FAR")}`,
    `CAST: ${line("CAST")}`,
  ].join("\n");
  if (noticed.length === 0) return base.slice(0, CONTEXT_MOST);
  const extra = `\n${noticed.join("\n")}`;
  return base.slice(0, Math.max(0, CONTEXT_MOST - extra.length)) + extra;
};

const askFixed = (text: string): string =>
  text.replace(/<ask\b([^>]*)\bformat="([^"]*)"/, (whole, before: string, format: string) => {
    if (!format.includes("|")) return whole;
    return `<ask${before}format="${text.includes("<option") ? "choice" : "talk"}"`;
  });

const coreLine = (seg: { kind: string; text: string }): string =>
  seg.kind === "ask"
    ? askFixed(seg.text)
    : seg.kind === "say"
      ? seg.text.replace(/^say\[[^\]]*\]:/i, "say:")
      : seg.text;

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

export class TalkerTransport implements ModelTransport {
  private readonly turns: Turn[] = [];
  private readonly walks = new Map<string, Turn>();
  private binding: Binding | null = null;
  private chat: Chat | null = null;
  private lastCall: ModelCall | null = null;
  private context = "";
  private begun = false;
  private asked = "";
  private noticeSyncedAt = Number.NEGATIVE_INFINITY;
  private noticeTimer: (() => void) | null = null;
  private readonly off: () => void;

  constructor(private readonly options: TalkerOptions) {
    this.off = options.feed.subscribe((event) => {
      this.receive(event);
    });
  }

  dispose(): void {
    this.off();
    this.noticeTimer?.();
    this.noticeTimer = null;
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
    const text = lessonContext(this.options.topic, this.lastCall, this.asked, this.options.noticed?.() ?? []);
    if (text === this.context) return;
    if (this.options.call.send("conversation.overwrite_llm_context", { context: text })) this.context = text;
  }

  openQuestion(): string {
    return briefQuestion(this.lastCall) ?? this.asked;
  }

  noticeChanged(): void {
    if (!this.options.live() || this.noticeTimer) return;
    const wait = this.noticeSyncedAt + NOTICE_SYNC_MS - this.now();
    if (wait <= 0) {
      this.noticeSyncedAt = this.now();
      this.syncContext();
      return;
    }
    this.noticeTimer = this.after(() => {
      this.noticeTimer = null;
      if (!this.options.live()) return;
      this.noticeSyncedAt = this.now();
      this.syncContext();
    }, wait);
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
      paceUntil: 0,
      lastPush: this.now(),
      pushed: 0,
      closed: false,
      done: false,
      timer: null,
    };
    this.binding = binding;
    const waiting = this.turns.find(
      (t) => !t.orphan && (!t.ended || t.next < t.segs.length || t.skip < t.blocks.length || t.carried > 0),
    );
    if (waiting) this.bind(waiting);
    else this.cue(call);
    return () => {
      const finished = binding.done;
      binding.done = true;
      binding.timer?.();
      if (this.binding === binding) this.binding = null;
      if (!finished && binding.turn) this.forget(binding.turn);
    };
  }

  private cue(call: ModelCall): void {
    const answer = call.brief["answer"];
    const step =
      typeof answer === "string"
        ? `The person answered in the box: "${answer.slice(0, 300)}". Give feedback on it.`
        : (CUES[call.brief.kind] ?? `Go on with the lesson: ${call.brief.kind}.`);
    const text = this.begun ? `[lesson] ${step}` : BEGIN_CUE;
    this.begun = true;
    const send = () => {
      if (this.binding?.call !== call || this.binding.turn) return;
      this.note("talker:cue", text);
      this.options.call.send("conversation.respond", { text });
    };
    if (this.options.whenQuiet) this.options.whenQuiet(send);
    else send();
  }

  private forget(turn: Turn): void {
    for (const [seq, t] of this.walks) if (t === turn) this.walks.delete(seq);
    if (turn.drawer && !turn.drawn && this.turns.includes(turn)) {
      turn.orphan = true;
      turn.segs.splice(turn.next);
      turn.walk = false;
      this.note("drawer:orphan", String(turn.blocks.length));
      return;
    }
    turn.drawer?.abort();
    const at = this.turns.indexOf(turn);
    if (at >= 0) this.turns.splice(at, 1);
  }

  private flushOrphans(): void {
    const b = this.binding;
    for (const turn of [...this.turns]) {
      if (!turn.orphan) continue;
      if (b && !b.done && b.turn) {
        while (turn.skip < turn.blocks.length) {
          this.note("drawer:carried", String(turn.skip));
          this.push(b, `\`\`\`js\n${turn.blocks[turn.skip++] ?? ""}\`\`\`\n`);
        }
      }
      if (turn.drawn && turn.skip >= turn.blocks.length) this.turns.splice(this.turns.indexOf(turn), 1);
    }
  }

  private walkReply(event: TalkerEvent): boolean {
    if (event.event === "turn") {
      if (!(event.user ?? "").startsWith("[board]")) return false;
      const turn = this.turns.find((t) => t.walkSent && t.walkFrom === Infinity);
      if (turn) {
        turn.walkFrom = turn.segs.length;
        this.walks.set(event.seq, turn);
        this.note("talker:walk", turn.seq);
      }
      return true;
    }
    const turn = this.walks.get(event.seq);
    if (!turn) return false;
    if (event.event === "seg") turn.segs.push({ kind: event.kind ?? "say", text: event.text ?? "" });
    else turn.walkDone = true;
    this.pump();
    return true;
  }

  private receive(event: TalkerEvent): void {
    if (this.walkReply(event)) return;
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
        briefAt: -1,
        walk: false,
        walkSent: false,
        walkFrom: Infinity,
        walkDone: false,
        anchor: null,
        next: 0,
        skip: 0,
        carried: 0,
        orphan: false,
      };
      for (const old of this.turns.filter((t) => t !== this.binding?.turn && !t.orphan)) this.forget(old);
      this.turns.push(turn);
      this.note("talker:turn", turn.cue ? "cue" : turn.user.slice(0, 60));
      if (this.binding && !this.binding.turn) this.bind(turn);
      else if (!turn.cue) this.options.onLearner(turn.user);
      if (!turn.cue) this.asked = "";
      return;
    }
    const turn = this.turns.find((t) => t.seq === event.seq);
    if (!turn || turn.orphan) return;
    if (event.event === "seg") {
      turn.segs.push({ kind: event.kind ?? "say", text: event.text ?? "" });
      if (event.kind === "brief") {
        turn.briefAt = turn.segs.length - 1;
        this.startDrawer(turn, event.text ?? "");
      }
      if (event.kind === "walk") turn.walk = true;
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
          if (turn.orphan) this.flushOrphans();
          else this.pump();
        }
      })
      .catch((error: unknown) => {
        this.note("drawer:failed", error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        stop();
        turn.drawn = true;
        this.note("drawer:done", String(turn.blocks.length));
        if (turn.orphan) this.flushOrphans();
        else this.pump();
      });
  }

  private sendBoard(turn: Turn): void {
    turn.walkSent = true;
    const text = boardMessage(readyOf(turn.blocks), turn.brief ?? "");
    const anchor = () => {
      if (turn.anchor !== null) return;
      turn.anchor = this.now();
      this.note("walk:anchor");
      this.pump();
    };
    const send = () => {
      this.note("talker:board", text.split("\n").length.toString());
      this.options.call.send("conversation.respond", { text });
      this.options.onFaceStart?.(anchor);
      this.after(anchor, this.options.anchorMs ?? ANCHOR_MS);
    };
    if (this.options.whenQuiet) this.options.whenQuiet(send);
    else send();
  }

  private plan(turn: Turn): Plan {
    const anchor = turn.anchor ?? this.now();
    const ready = readyOf(turn.blocks);
    const msPerWord = 1000 / (this.options.wordsPerSecond ?? 2.5);
    const starts = new Map<number, number>();
    const blockDue = new Map<number, number>();
    const needs = new Map<number, number>();
    let spoken = 0;
    turn.segs.forEach((seg, i) => {
      if (i < turn.walkFrom || seg.kind !== "say") return;
      const start = anchor + spoken * msPerWord;
      starts.set(i, start);
      spoken += words(seg.text.replace(/^say(\[[^\]]*\])?:/, ""));
      const name = SAY_NAME.exec(seg.text)?.[1]?.trim().toLowerCase();
      const block = ready.find((t) => t.name.toLowerCase() === name)?.block;
      if (block === undefined) return;
      needs.set(i, block + 1);
      blockDue.set(block, Math.min(blockDue.get(block) ?? Infinity, start - LEAD_MS));
    });
    const first = Math.min(...starts.values(), anchor) - LEAD_MS;
    return {
      block: (j) => blockDue.get(j) ?? first,
      line: (i) => starts.get(i) ?? anchor,
      needs: (i) => needs.get(i) ?? 0,
    };
  }

  private bind(turn: Turn): void {
    const binding = this.binding;
    if (!binding) return;
    binding.turn = turn;
    this.note("talker:bound", turn.seq);
    this.flushOrphans();
    this.pump();
  }

  private now(): number {
    return performance.now();
  }

  private push(b: Binding, text: string): void {
    b.sink.delta(text);
    b.lastPush = this.now();
    b.pushed += 1;
  }

  private carry(b: Binding, turn: Turn): void {
    const j = turn.segs.findIndex((seg, k) => k >= turn.next && k < turn.walkFrom && seg.kind === "done");
    let text = NULL_DONE;
    if (j >= 0) {
      text = turn.segs[j]?.text ?? NULL_DONE;
      turn.segs.splice(j, 1);
      if (j < turn.walkFrom && turn.walkFrom !== Infinity) turn.walkFrom -= 1;
    }
    turn.carried += 1;
    b.done = true;
    this.binding = null;
    this.note("talker:carry", String(turn.carried));
    this.push(b, `${text}\n`);
    b.sink.end();
  }

  private pump(): void {
    const b = this.binding;
    const turn = b?.turn;
    if (!b || !turn || b.done) return;
    b.timer?.();
    b.timer = null;
    const now = this.now();
    let wait = Infinity;
    const plan = turn.walk && turn.anchor !== null && turn.walkDone ? this.plan(turn) : null;
    const block = () => {
      if (turn.walk) this.note("walk:pen", String(turn.skip));
      this.push(b, `\`\`\`js\n${turn.blocks[turn.skip++] ?? ""}\`\`\`\n`);
    };
    if (!turn.walk && turn.ended) while (turn.skip < turn.blocks.length) block();
    else if (plan)
      while (turn.skip < turn.blocks.length) {
        const due = plan.block(turn.skip);
        if (now < due) {
          wait = Math.min(wait, due - now);
          break;
        }
        block();
      }
    const drawing = turn.brief !== null && !turn.drawn;
    while (turn.next < turn.segs.length) {
      const i = turn.next;
      const seg = turn.segs[i];
      if (!seg) break;
      if (seg.kind === "brief" || seg.kind === "walk") {
        turn.next++;
        continue;
      }
      if (
        !turn.walk &&
        turn.brief !== null &&
        (seg.kind === "ask" || seg.kind === "done") &&
        (!turn.ended || turn.skip < turn.blocks.length)
      )
        break;
      if (turn.walk && i >= turn.walkFrom) {
        if (!plan) break;
        if (seg.kind === "say") {
          const due = plan.line(i);
          if (now < due) {
            wait = Math.min(wait, due - now);
            break;
          }
          if (plan.needs(i) > turn.skip) break;
        } else if (drawing || turn.skip < turn.blocks.length) break;
      } else if (!turn.walk && drawing && turn.briefAt >= 0 && i > turn.briefAt) {
        if (seg.kind !== "say" || turn.blocks.length === 0) {
          if (turn.ended && b.pushed > 0) {
            this.carry(b, turn);
            return;
          }
          break;
        }
        if (now < b.paceUntil) {
          wait = Math.min(wait, b.paceUntil - now);
          break;
        }
      } else if (turn.walk && (seg.kind === "ask" || seg.kind === "done")) {
        turn.segs.splice(i, 1);
        if (turn.walkFrom !== Infinity) turn.walkFrom -= 1;
        continue;
      }
      this.push(b, `${coreLine(seg)}\n`);
      turn.next++;
      if (seg.kind === "say")
        b.paceUntil = this.now() + words(seg.text) * (1000 / (this.options.wordsPerSecond ?? 2.5));
      if (seg.kind === "done") b.closed = true;
      if (seg.kind === "ask") {
        this.asked = seg.text
          .replace(/<option\b[^>]*>[\s\S]*?<\/option>/g, "")
          .replace(/<[^>]*>/g, "")
          .trim();
        this.syncContext();
      }
    }
    if (turn.walk && turn.ended && turn.drawn && !turn.walkSent) this.sendBoard(turn);
    const complete =
      turn.ended &&
      (!turn.walk || turn.walkDone) &&
      !drawing &&
      turn.next >= turn.segs.length &&
      turn.skip >= turn.blocks.length;
    if (complete) {
      if (!b.closed) this.push(b, `${NULL_DONE}\n`);
      b.done = true;
      this.binding = null;
      this.forget(turn);
      this.note("talker:end", turn.seq);
      b.sink.end();
      return;
    }
    const window = b.lastPush + (this.options.windowMs ?? WINDOW_MS) - now;
    if (window <= 0) {
      this.carry(b, turn);
      return;
    }
    b.timer = this.after(
      () => {
        this.pump();
      },
      Math.max(0, Math.min(wait, window)),
    );
  }
}
