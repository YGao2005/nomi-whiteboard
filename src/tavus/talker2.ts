import {
  BEGIN_CUE,
  CODE,
  CUES,
  drawerChat,
  lessonContext,
  NULL_DONE,
  readyOf,
  type TalkerEvent,
  type TalkerOptions,
} from "./talker";
import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { Chat, ModelCall } from "../lesson/types";

export type FaceEvent = { kind: "start" } | { kind: "stop" } | { kind: "speech"; text: string };

export interface Skeleton {
  plan(labels: string[]): void;
  show(index: number): void;
  drop(index: number): void;
  clear(): void;
}

export interface TalkerV2Options extends TalkerOptions {
  heard?: (fn: (event: FaceEvent) => void) => () => void;
  skeleton?: Skeleton;
  steadyMs?: number;
  quietMs?: number;
}

export interface DrawCall {
  frame: "new" | "open";
  title: string;
  items: { name: string; words: string; what: string }[];
  end: string;
}

interface AskCall {
  format: string;
  question: string;
  options?: string[];
}

interface DoneCall {
  grade?: string;
  finished?: boolean;
}

interface Seg {
  kind: "say" | "draw" | "ask" | "done";
  text: string;
}

interface Turn {
  seq: string;
  user: string;
  cue: boolean;
  segs: Seg[];
  ended: boolean;
  brief: string | null;
  items: DrawCall["items"];
  blocks: string[];
  drawn: boolean;
  drawer: AbortController | null;
  next: number;
  skip: number;
  origin: number;
  pointer: number;
  lookFrom: number;
  shown: number;
  lastReveal: number;
  carried: number;
}

interface Binding {
  call: ModelCall;
  sink: ModelSink;
  turn: Turn | null;
  lastPush: number;
  closed: boolean;
  done: boolean;
  timer: (() => void) | null;
}

const WINDOW_MS = 30_000;
const STEADY_MS = 4_000;
const MATCH_WAIT_MS = 15_000;
const QUIET_MS = 1_500;
const CONTEXT_PUSH = "say: ";
const DRAWER_MS = 60_000;
const DRAWER_3D_MS = 120_000;
const THREE_D = /\b(3d|three-dimensional|rotate|rotates|rotating|cube|sphere|model|solid|orbit|view3d)\b/i;
const PICTURES_RULE =
  "Use a real picture for a real thing whose look is the content (a heart, a map, an animal, a planet): `K.picture` or `K.image` from the lists above, never boxes or circles standing in for it.";
const SLIDE_SIZE =
  "Call `slide(title, T, draw, { w, h })` with the board size given above when it is not 1280 x 720.";

export const normalize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export class Heard {
  private base = "";
  private cur = "";

  begin(): void {
    if (this.cur !== "") this.base = `${this.base} ${this.cur}`.trim();
    this.cur = "";
  }

  speech(text: string): void {
    const next = normalize(text);
    if (this.cur !== "" && !next.startsWith(this.cur.slice(0, 12)) && next.length < this.cur.length)
      this.begin();
    this.cur = next;
  }

  text(): string {
    return this.cur === "" ? this.base : `${this.base} ${this.cur}`.trim();
  }
}

export const found = (heard: string, wanted: string, from: number): number => {
  const target = normalize(wanted);
  if (target === "") return -1;
  const at = heard.indexOf(target, from);
  if (at < 0) return -1;
  if (at > 0 && heard[at - 1] !== " ") return found(heard, wanted, at + 1);
  return at + target.length;
};

const clean = (text: unknown): string =>
  typeof text === "string" ? text.replace(/[<>\n\r]+/g, " ").trim() : "";

export const briefOf = (draw: DrawCall): string =>
  [
    `<brief frame="${draw.frame === "open" ? "open" : "new"}" title="${clean(draw.title)}">`,
    ...draw.items.map(
      (item) =>
        `- ${clean(item.name)
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-")} | ${clean(item.words)} | ${clean(item.what)}`,
    ),
    `end: ${clean(draw.end)}`,
    "</brief>",
  ].join("\n");

const threeDOf = (system: string): string => {
  const a = system.indexOf("3D: when the topic");
  if (a < 0) return "";
  const b = system.indexOf("\n# ", a);
  return system.slice(a, b < 0 ? undefined : b).trim();
};

export const drawerChatV2 = (core: Chat, brief: string): Chat => {
  const base = drawerChat(core, brief);
  const three = threeDOf(core.system);
  return {
    ...base,
    system: [base.system, PICTURES_RULE, three === "" ? "" : `# 3D\n${three}`].filter(Boolean).join("\n\n"),
    user: `${SLIDE_SIZE}\n\n${base.user}`,
  };
};

export const drawerLimit = (draw: DrawCall): number =>
  THREE_D.test([draw.title, draw.end, ...draw.items.flatMap((i) => [i.name, i.words, i.what])].join(" "))
    ? DRAWER_3D_MS
    : DRAWER_MS;

export const askLineOf = (ask: AskCall): string => {
  const options = (ask.options ?? []).map(clean).filter(Boolean).slice(0, 4);
  const format = ask.format === "type" ? "type" : options.length >= 2 ? "choice" : "talk";
  const body = format === "choice" ? options.map((o) => `<option>${o}</option>`).join("") : "";
  return `<ask format="${format}">${clean(ask.question)}${body}</ask>`;
};

export const doneLineOf = (done: DoneCall): string => {
  const grade =
    done.grade === "right" || done.grade === "partly" || done.grade === "wrong" ? done.grade : "null";
  return `<done grade="${grade}" finished="${done.finished === true ? "true" : "false"}"/>`;
};

const parsed = (text: string | undefined): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const drawOf = (text: string | undefined): DrawCall | null => {
  const draw = parsed(text) as DrawCall | null;
  if (!draw || !Array.isArray(draw.items)) return null;
  const items = draw.items.filter((i) => typeof i.name === "string" && typeof i.words === "string");
  return items.length === 0 ? null : { ...draw, items };
};

export class TalkerV2Transport implements ModelTransport {
  private readonly turns: Turn[] = [];
  private binding: Binding | null = null;
  private chat: Chat | null = null;
  private lastCall: ModelCall | null = null;
  private context = "";
  private begun = false;
  private asked = "";
  private noticeSyncedAt = Number.NEGATIVE_INFINITY;
  private noticeTimer: (() => void) | null = null;
  private readonly heard = new Heard();
  private speaking = false;
  private faceStarted = false;
  private stoppedAt = 0;
  private readonly off: () => void;
  private readonly offHeard: (() => void) | null;

  constructor(private readonly options: TalkerV2Options) {
    this.off = options.feed.subscribe((event) => {
      this.receive(event);
    });
    this.offHeard =
      options.heard?.((event) => {
        this.face(event);
      }) ?? null;
  }

  dispose(): void {
    this.off();
    this.offHeard?.();
    this.noticeTimer?.();
    this.noticeTimer = null;
    this.options.feed.close();
    this.options.skeleton?.clear();
    for (const turn of this.turns) turn.drawer?.abort();
  }

  private note(name: string, detail?: string): void {
    this.options.note?.(name, detail);
  }

  private now(): number {
    return performance.now();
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
    const question = this.lastCall?.brief["question"];
    return typeof question === "string" ? question : this.asked;
  }

  noticeChanged(): void {
    if (!this.options.live() || this.noticeTimer) return;
    const wait = this.noticeSyncedAt + 2_000 - this.now();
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
      lastPush: this.now(),
      closed: false,
      done: false,
      timer: null,
    };
    this.binding = binding;
    const waiting = this.turns.find(
      (t) => !t.ended || t.next < t.segs.length || t.skip < t.blocks.length || t.carried > 0,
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
    turn.drawer?.abort();
    if (this.turns.length === 1 && this.turns[0] === turn) this.options.skeleton?.clear();
    const at = this.turns.indexOf(turn);
    if (at >= 0) this.turns.splice(at, 1);
  }

  private face(event: FaceEvent): void {
    if (event.kind === "start") {
      this.speaking = true;
      this.faceStarted = true;
      this.heard.begin();
    } else if (event.kind === "stop") {
      this.speaking = false;
      this.stoppedAt = this.now();
    } else {
      this.heard.speech(event.text);
    }
    for (const turn of this.turns) this.skeleton(turn);
    this.pump();
  }

  private skeleton(turn: Turn): void {
    const sk = this.options.skeleton;
    if (!sk || turn.items.length === 0) return;
    const text = this.heard.text();
    while (turn.shown < turn.items.length) {
      const item = turn.items[turn.shown];
      const at = found(text, item?.words ?? "", turn.origin);
      if (at < 0) break;
      sk.show(turn.shown);
      turn.shown += 1;
    }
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
        items: [],
        blocks: [],
        drawn: true,
        drawer: null,
        next: 0,
        skip: 0,
        origin: this.heard.text().length,
        pointer: this.heard.text().length,
        lookFrom: 0,
        shown: 0,
        lastReveal: this.now(),
        carried: 0,
      };
      for (const old of this.turns.filter((t) => t !== this.binding?.turn)) this.forget(old);
      this.turns.push(turn);
      this.note("talker:turn", turn.cue ? "cue" : turn.user.slice(0, 60));
      if (this.binding && !this.binding.turn) this.bind(turn);
      else if (!turn.cue) this.options.onLearner(turn.user);
      if (!turn.cue) this.asked = "";
      return;
    }
    const turn = this.turns.find((t) => t.seq === event.seq);
    if (!turn) return;
    if (event.event === "seg") this.seg(turn, event);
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

  private seg(turn: Turn, event: TalkerEvent): void {
    const text = event.text ?? "";
    if (event.kind === "say") {
      if (text.trim() !== "") turn.segs.push({ kind: "say", text: `${CONTEXT_PUSH}${text.trim()}` });
    } else if (event.kind === "draw") {
      const draw = drawOf(text);
      if (draw && turn.brief === null) {
        turn.segs.push({ kind: "draw", text });
        turn.items = draw.items;
        this.options.skeleton?.plan(draw.items.map((i) => i.words));
        this.startDrawer(turn, briefOf(draw), draw);
      }
    } else if (event.kind === "ask") {
      const ask = parsed(text) as AskCall | null;
      if (ask && clean(ask.question) !== "") turn.segs.push({ kind: "ask", text: askLineOf(ask) });
    } else if (event.kind === "done") {
      turn.segs.push({ kind: "done", text: doneLineOf((parsed(text) as DoneCall | null) ?? {}) });
    }
  }

  private startDrawer(turn: Turn, brief: string, draw: DrawCall): void {
    const chat = this.chat;
    if (!chat) return;
    turn.brief = brief;
    turn.drawn = false;
    turn.lastReveal = this.now();
    const abort = new AbortController();
    turn.drawer = abort;
    let text = "";
    const stop = this.after(
      () => {
        abort.abort();
      },
      this.options.drawerMs ?? drawerLimit(draw),
    );
    this.note("drawer:start");
    this.options
      .draw(drawerChatV2(chat, brief), abort.signal, (delta) => {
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

  private push(b: Binding, text: string): void {
    b.sink.delta(text);
    b.lastPush = this.now();
  }

  private carry(b: Binding, turn: Turn): void {
    const j = turn.segs.findIndex((seg, k) => k >= turn.next && seg.kind === "done");
    let text = NULL_DONE;
    if (j >= 0) {
      text = turn.segs[j]?.text ?? NULL_DONE;
      turn.segs.splice(j, 1);
    }
    turn.carried += 1;
    b.done = true;
    this.binding = null;
    this.note("talker:carry", String(turn.carried));
    this.push(b, `${text}\n`);
    b.sink.end();
  }

  private revealWait(turn: Turn, now: number): number {
    const j = turn.skip;
    if (j === 0) return 0;
    const thing = readyOf(turn.blocks).find((t) => t.block === j);
    const item = thing && turn.items.find((i) => i.name.toLowerCase() === thing.name.toLowerCase());
    if (item) {
      const at = found(this.heard.text(), item.words, turn.pointer);
      if (at >= 0) {
        turn.pointer = at;
        return 0;
      }
    }
    const since = now - turn.lastReveal;
    const limit = item ? (this.options.steadyMs ?? MATCH_WAIT_MS) : (this.options.steadyMs ?? STEADY_MS);
    let wait = limit - since;
    if (turn.ended && this.faceStarted && !this.speaking)
      wait = Math.min(wait, (this.options.quietMs ?? QUIET_MS) - (now - this.stoppedAt));
    return Math.max(0, wait);
  }

  private reveal(b: Binding, turn: Turn): number {
    let wait = Infinity;
    while (turn.skip < turn.blocks.length) {
      const now = this.now();
      const due = this.revealWait(turn, now);
      if (due > 0) {
        wait = due;
        break;
      }
      const index = turn.skip;
      this.note("pen:block", String(index));
      this.push(b, `\`\`\`js\n${turn.blocks[index] ?? ""}\`\`\`\n`);
      turn.skip += 1;
      turn.lastReveal = now;
      readyOf(turn.blocks)
        .filter((t) => t.block === index)
        .forEach((t) => {
          const at = turn.items.findIndex((i) => i.name.toLowerCase() === t.name.toLowerCase());
          if (at >= 0) this.options.skeleton?.drop(at);
        });
    }
    return wait;
  }

  private pump(): void {
    const b = this.binding;
    const turn = b?.turn;
    if (!b || !turn || b.done) return;
    b.timer?.();
    b.timer = null;
    const wait = this.reveal(b, turn);
    const drawing = turn.brief !== null && !turn.drawn;
    while (turn.next < turn.segs.length) {
      const seg = turn.segs[turn.next];
      if (!seg) break;
      if (seg.kind === "draw") {
        turn.next++;
        continue;
      }
      if (
        (seg.kind === "ask" || seg.kind === "done") &&
        turn.brief !== null &&
        (!turn.ended || drawing || turn.skip < turn.blocks.length)
      )
        break;
      this.push(b, `${seg.text}\n`);
      turn.next++;
      if (seg.kind === "done") b.closed = true;
      if (seg.kind === "ask") {
        this.asked = seg.text
          .replace(/<option\b[^>]*>[\s\S]*?<\/option>/g, "")
          .replace(/<[^>]*>/g, "")
          .trim();
        this.syncContext();
      }
    }
    const complete =
      turn.ended && !drawing && turn.next >= turn.segs.length && turn.skip >= turn.blocks.length;
    if (complete) {
      if (!b.closed) this.push(b, `${NULL_DONE}\n`);
      b.done = true;
      this.binding = null;
      this.forget(turn);
      this.note("talker:end", turn.seq);
      b.sink.end();
      return;
    }
    const window = b.lastPush + (this.options.windowMs ?? WINDOW_MS) - this.now();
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
