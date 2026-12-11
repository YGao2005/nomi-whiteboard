import {
  askLineOf,
  briefOf,
  doneLineOf,
  drawerLimit,
  drawOf,
  normalize,
  Reveal,
  TalkSse,
  termsIn,
  turnsOf,
  type AskCall,
  type DrawCall,
  type Said,
  type TalkEvent,
} from "./lines2";
import { BEGIN_CUE, CODE, CUES, drawerChat, lessonContext, NULL_DONE, type Draw } from "./talker";
import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { Chat, ModelCall } from "../lesson/types";

export interface Skeleton {
  plan(labels: string[]): void;
  show(index: number): void;
  drop(index: number): void;
  clear(): void;
}

export interface TalkerV2Options {
  url: string;
  code: string;
  topic: () => string;
  draw: Draw;
  fallback: ModelTransport;
  skeleton?: Skeleton;
  speaking?: () => boolean;
  note?: (name: string, detail?: string) => void;
  fetch?: typeof fetch;
  after?: (fn: () => void, ms: number) => () => void;
}

interface Line {
  text: string;
  norm: string;
  started: boolean;
  release: (() => void) | null;
}

interface Drawing {
  draw: DrawCall;
  pre: boolean;
  reveal: Reveal;
  abort: AbortController;
  running: boolean;
  held: string[];
}

interface Run {
  call: ModelCall;
  sink: ModelSink;
  controller: AbortController;
  reveal: Reveal | null;
  lines: Line[];
  queue: string[];
  later: string[];
  penned: number;
  inflight: number;
  ask: string | null;
  done: string | null;
  ended: boolean;
  drawing: boolean;
  closed: boolean;
  pushed: number;
  picture: DrawCall | null;
  startedAt: number;
}

const PICTURES_RULE =
  "Use a real picture for a real thing whose look is the content (a heart, a map, an animal, a planet): `K.picture` or `K.image` from the lists above, never boxes or circles standing in for it.";
const DRAWER_BRIEF =
  'The brief below is an idea and the terms the tutor will say, in order. You choose the slide title, the layout, 3D or 2D, and real pictures (`K.picture`, `K.image`) over boxes. Draw a rich picture, like 3Blue1Brown. Label a thing for each term: draw each as `thing("<one lowercase word>", ...)` with a `K.tag` whose text is exactly the term, in the order of the terms, and draw the first term\'s block first and keep it small: the `slide(` call and the main object only, so ink starts within seconds.';
const SLIDE_SIZE =
  "Call `slide(title, T, draw, { w, h })` with the board size given above when it is not 1280 x 720.";
const SAID_KEPT = 6;
const PRE_CUE = "[lesson] Teach the first idea of the lesson, with a picture.";
const AHEAD = 2;
const LINE_RELEASE_MS = 6000;
const HOLD_FIRST_MS = 6000;
const NO_NEW_SLIDE = ["answer", "ideas", "feedback", "hint"];
const CONTENT_ONLY = (kind: string): boolean => !NO_NEW_SLIDE.includes(kind);
const HOLD_POLL_MS = 250;

const threeDOf = (system: string): string => {
  const a = system.indexOf("3D: when the topic");
  if (a < 0) return "";
  const b = system.indexOf("\n# ", a);
  return system.slice(a, b < 0 ? undefined : b).trim();
};

export const drawerChatV2 = (core: Chat, brief: string, context = ""): Chat => {
  const base = drawerChat(core, brief);
  const three = threeDOf(core.system);
  return {
    ...base,
    system: [base.system, PICTURES_RULE, three === "" ? "" : `# 3D\n${three}`].filter(Boolean).join("\n\n"),
    user: `${DRAWER_BRIEF}\n\n${SLIDE_SIZE}\n\n${context === "" ? "" : `${context}\n\n`}${base.user}`,
  };
};

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];

export const talkBodyOf = (
  call: ModelCall,
  context: string,
  first: boolean,
): { context: string; turns: Said[] } => {
  const brief = call.brief;
  const history = turnsOf(strings(brief["talk"]));
  const said = strings(brief["said"]).slice(-SAID_KEPT).join(" ");
  const answer = typeof brief["answer"] === "string" ? brief["answer"].trim() : "";
  const question = typeof brief["question"] === "string" ? brief["question"].trim() : "";
  const cue = CUES[brief.kind] ?? `Go on with the lesson: ${brief.kind}.`;
  const turns: Said[] =
    history.length > 0 ? history : said === "" ? [] : [{ role: "assistant", content: said }];
  if (turns.at(-1)?.role !== "user" || answer !== "") {
    turns.push({
      role: "user",
      content:
        answer !== ""
          ? `The person answered: "${answer.slice(0, 300)}". Give feedback on it.`
          : brief.kind === "answer" && question !== ""
            ? question
            : first
              ? BEGIN_CUE
              : `[lesson] ${cue}`,
    });
  }
  return { context, turns };
};

export class TalkerV2GatewayTransport implements ModelTransport {
  private readonly url: string;
  private readonly send: typeof fetch;
  private run: Run | null = null;
  private drawing: Drawing | null = null;
  private begun = false;
  private asked = "";

  constructor(private readonly options: TalkerV2Options) {
    this.url = options.url.replace(/\/+$/, "");
    this.send = options.fetch ?? ((input, init) => fetch(input, init));
  }

  complete(chat: Chat, signal: AbortSignal): Promise<string> {
    return this.options.fallback.complete?.(chat, signal) ?? Promise.resolve("");
  }

  lineStarted(prefix: string): void {
    const run = this.run;
    const skeleton = this.options.skeleton;
    if (!run?.reveal || !skeleton) return;
    const head = normalize(prefix);
    const line = run.lines.find((l) => !l.started && l.norm.startsWith(head));
    if (!line) return;
    line.started = true;
    line.release?.();
    for (const at of termsIn(line.text, run.reveal.terms)) skeleton.show(at);
  }

  open(call: ModelCall, sink: ModelSink): () => void {
    if (!call.chat) return this.options.fallback.open(call, sink);
    const first = !this.begun;
    this.begun = true;
    const run: Run = {
      call,
      sink,
      controller: new AbortController(),
      reveal: null,
      lines: [],
      queue: [],
      later: [],
      penned: 0,
      inflight: 0,
      ask: null,
      done: null,
      ended: false,
      drawing: false,
      closed: false,
      pushed: 0,
      picture: null,
      startedAt: performance.now(),
    };
    this.run = run;
    this.options.skeleton?.clear();
    if (first) void this.prestart(call.chat);
    this.adopt(run);
    let cancelFallback: (() => void) | null = null;
    const fallBack = () => {
      if (run.closed) return;
      run.closed = true;
      this.note("talk2:fallback");
      cancelFallback = this.options.fallback.open(call, sink);
    };
    void this.go(run, first, fallBack).catch(() => {
      if (run.closed) return;
      if (run.pushed === 0) fallBack();
      else this.finish(run, true);
    });
    return () => {
      run.closed = true;
      run.controller.abort();
      this.options.skeleton?.clear();
      cancelFallback?.();
      if (this.run === run) this.run = null;
    };
  }

  private adopt(run: Run): void {
    const drawing = this.drawing;
    if (!drawing) return;
    if (!CONTENT_ONLY(run.call.brief.kind)) return;
    const stage = run.call.brief["stage"];
    if (drawing.pre && !(typeof stage === "string" && /^teach/i.test(stage))) return;
    drawing.pre = false;
    this.note("drawer:adopted", String(drawing.held.length));
    run.reveal = drawing.reveal;
    run.drawing = drawing.running;
    run.picture = drawing.draw;
    this.options.skeleton?.plan(drawing.draw.terms);
    run.later.push(...drawing.held.splice(0));
  }

  private async prestart(chat: Chat): Promise<void> {
    const topic = this.options.topic();
    const context = `LESSON NOW\ntopic: ${topic}\nstep: teach, part 1: no question yet, turn kind: teach\nopen question: none\nSLIDES SO FAR: none\nCAST: none`;
    const controller = new AbortController();
    try {
      const response = await this.send(`${this.url}/talk`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.options.code}`, "content-type": "application/json" },
        body: JSON.stringify({ context, turns: [{ role: "user", content: PRE_CUE }] }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel().catch(() => undefined);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const parser = new TalkSse();
      for (;;) {
        const { done, value } = await reader.read();
        const events = done ? parser.finish() : parser.push(decoder.decode(value, { stream: true }));
        for (const event of events) {
          const draw = event.name === "draw" ? drawOf(event.data) : null;
          if (!draw) continue;
          this.note("pre:draw", draw.terms.join(" | ").slice(0, 100));
          if (!this.drawing) this.startDrawer(null, draw, chat, context);
          controller.abort();
          return;
        }
        if (done) return;
      }
    } catch {
      controller.abort();
    }
  }

  private note(name: string, detail?: string): void {
    this.options.note?.(name, detail);
  }

  private async go(run: Run, first: boolean, fallBack: () => void): Promise<void> {
    const chat = run.call.chat;
    if (!chat) {
      fallBack();
      return;
    }
    const base = lessonContext(this.options.topic(), run.call, this.asked, []);
    const picture = run.picture;
    const context = picture
      ? `${base}\nPICTURE READY: idea: ${picture.idea}\nterms: ${picture.terms.join(", ")}`
      : base;
    const response = await this.send(`${this.url}/talk`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.options.code}`, "content-type": "application/json" },
      body: JSON.stringify(talkBodyOf(run.call, context, first)),
      signal: run.controller.signal,
    });
    if (run.closed) return;
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      fallBack();
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new TalkSse();
    for (;;) {
      const { done, value } = await reader.read();
      if ((run as { closed: boolean }).closed) return;
      const events = done ? parser.finish() : parser.push(decoder.decode(value, { stream: true }));
      for (const event of events) this.event(run, event, chat, context);
      if (done) break;
    }
    run.ended = true;
    this.settle(run);
  }

  private push(run: Run, text: string): void {
    run.pushed += 1;
    run.sink.delta(text);
  }

  private holdsFirst(run: Run): boolean {
    if (run.lines.length > 0 || run.penned > 0 || run.later.length > 0 || !run.drawing) return false;
    if (!this.options.speaking?.()) return false;
    return performance.now() - run.startedAt < HOLD_FIRST_MS;
  }

  private pump(run: Run): void {
    if (!run.closed && run.queue.length > 0 && this.holdsFirst(run)) {
      this.after(() => {
        this.pump(run);
      }, HOLD_POLL_MS);
      return;
    }
    while (!run.closed && run.queue.length > 0 && run.inflight < AHEAD) {
      const text = run.queue.shift() ?? "";
      this.blocks(run, run.later.splice(0));
      if (run.reveal) this.blocks(run, run.reveal.sentence(text));
      const line: Line = { text, norm: normalize(text), started: false, release: null };
      run.inflight += 1;
      let cancel: (() => void) | null = null;
      line.release = () => {
        if (!line.release) return;
        line.release = null;
        cancel?.();
        run.inflight -= 1;
        this.pump(run);
      };
      cancel = this.after(() => {
        line.release?.();
      }, LINE_RELEASE_MS);
      run.lines.push(line);
      this.push(run, `say: ${text}\n`);
    }
    this.settle(run);
  }

  private blocks(run: Run, codes: string[]): void {
    for (const code of codes) {
      this.note("pen:block", String(run.penned));
      run.penned += 1;
      this.push(run, `\`\`\`js\n${code}\`\`\`\n`);
      for (const at of run.reveal?.termsOf(code) ?? []) this.options.skeleton?.drop(at);
    }
  }

  private arrived(run: Run, codes: string[]): void {
    if (run.queue.length > 0 || !run.ended) {
      run.later.push(...codes);
      this.pump(run);
    } else this.blocks(run, codes);
  }

  private event(run: Run, event: TalkEvent, chat: Chat, context: string): void {
    if (event.name === "say") {
      const text = typeof event.data["text"] === "string" ? event.data["text"].trim() : "";
      if (text === "") return;
      run.queue.push(text);
      this.pump(run);
    } else if (event.name === "draw") {
      const draw = drawOf(event.data);
      if (draw && !run.reveal && !this.drawing?.pre) this.startDrawer(run, draw, chat, context);
    } else if (event.name === "ask") {
      run.ask = askLineOf(event.data as unknown as AskCall);
    } else if (event.name === "done") {
      run.done = doneLineOf(event.data);
    } else if (event.name === "end") {
      run.ended = true;
      this.settle(run);
    }
  }

  private startDrawer(run: Run | null, draw: DrawCall, chat: Chat, context: string): void {
    this.drawing?.abort.abort();
    const reveal = new Reveal(draw.terms);
    const abort = new AbortController();
    const drawing: Drawing = { draw, pre: run === null, reveal, abort, running: true, held: [] };
    this.drawing = drawing;
    if (run) {
      run.reveal = reveal;
      run.drawing = true;
      run.picture = draw;
      this.options.skeleton?.plan(draw.terms);
    }
    const stop = this.after(() => {
      abort.abort();
    }, drawerLimit(draw));
    const live = (): Run | null => {
      const now = this.run;
      return now && !now.closed && now.reveal === reveal ? now : null;
    };
    let text = "";
    let seen = 0;
    this.note("drawer:start");
    this.options
      .draw(drawerChatV2(chat, briefOf(draw), context), abort.signal, (delta) => {
        text += delta;
        const codes = [...text.matchAll(CODE)].map((m) => m[1] ?? "");
        if (codes.length === seen) return;
        if (seen === 0) this.note("drawer:first-block");
        seen = codes.length;
        const due = reveal.arrive(codes);
        const now = live();
        if (now) this.arrived(now, due);
        else drawing.held.push(...due);
      })
      .catch((error: unknown) => {
        this.note("drawer:failed", error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        stop();
        drawing.running = false;
        this.note("drawer:done", String(seen));
        const now = live();
        if (now) {
          now.drawing = false;
          this.settle(now);
        }
      });
  }

  private after(fn: () => void, ms: number): () => void {
    if (this.options.after) return this.options.after(fn, ms);
    const id = setTimeout(fn, ms);
    return () => {
      clearTimeout(id);
    };
  }

  private settle(run: Run): void {
    if (run.closed || !run.ended || run.drawing || run.queue.length > 0) return;
    this.blocks(run, run.later.splice(0));
    if (run.reveal) this.blocks(run, run.reveal.finish());
    if (this.drawing?.reveal === run.reveal) this.drawing = null;
    this.finish(run, false);
  }

  private finish(run: Run, cut: boolean): void {
    if (run.closed) return;
    run.closed = true;
    if (run.ask && !cut) {
      this.push(run, `${run.ask}\n`);
      this.asked = run.ask
        .replace(/<option\b[^>]*>[\s\S]*?<\/option>/g, "")
        .replace(/<[^>]*>/g, "")
        .trim();
    }
    this.push(run, `${cut ? NULL_DONE : (run.done ?? NULL_DONE)}\n`);
    this.options.skeleton?.clear();
    if (this.run === run) this.run = null;
    run.sink.end();
  }
}
