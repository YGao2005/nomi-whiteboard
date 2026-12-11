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
import { BEGIN_CUE, CUES, drawerChat, lessonContext, NULL_DONE, type Draw } from "./talker";
import { checkSlide as passThrough, type CheckSlide } from "./slide-check";
import { AUTHOR_RULE, authorBrief, blocksOf, partOf, stepsOfBlocks, type Step } from "./steps";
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
  check?: CheckSlide;
  waiting?: (on: boolean) => void;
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

interface Run {
  call: ModelCall;
  sink: ModelSink;
  controller: AbortController;
  drawerAbort: AbortController | null;
  mayDraw: boolean;
  fresh: number[];
  reveal: Reveal | null;
  carry: string[];
  lines: Line[];
  queue: string[];
  penned: number;
  inflight: number;
  ask: string | null;
  done: string | null;
  ended: boolean;
  drawing: boolean;
  closed: boolean;
  pushed: number;
}

interface Author {
  text: string;
  blocks: string[];
  finished: boolean;
  abort: AbortController;
}

const PICTURES_RULE =
  "Use a real picture for a real thing whose look is the content (a heart, a map, an animal, a planet): `K.picture` or `K.image` from the lists above, never boxes or circles standing in for it.";
const DRAWER_BRIEF =
  'The brief below is an idea and the terms the tutor will say, in order. You choose the slide title, the layout, 3D or 2D, and real pictures (`K.picture`, `K.image`) over boxes. Draw a rich picture, like 3Blue1Brown. Label a thing for each term: draw each as `thing("<one lowercase word>", ...)` with a `K.tag` whose text is exactly the term, in the order of the terms, and draw the first term\'s block first and keep it small: the `slide(` call and the main object only, so ink starts within seconds.';
const SLIDE_SIZE =
  "Call `slide(title, T, draw, { w, h })` with the board size given above when it is not 1280 x 720.";
const SAID_KEPT = 6;
const AHEAD = 2;
const LINE_RELEASE_MS = 6000;
const STEP_WAIT_MS = 15_000;
const AUTHOR_MS = 120_000;
const NO_NEW_SLIDE = ["answer", "ideas", "feedback", "hint"];
const CONTENT_ONLY = (kind: string): boolean => !NO_NEW_SLIDE.includes(kind);

const threeDOf = (system: string): string => {
  const a = system.indexOf("3D: when the topic");
  if (a < 0) return "";
  const b = system.indexOf("\n# ", a);
  return system.slice(a, b < 0 ? undefined : b).trim();
};

export const drawerChatV2 = (core: Chat, brief: string, context = "", rule = DRAWER_BRIEF): Chat => {
  const base = drawerChat(core, brief);
  const three = threeDOf(core.system);
  return {
    ...base,
    system: [base.system, PICTURES_RULE, three === "" ? "" : `# 3D\n${three}`].filter(Boolean).join("\n\n"),
    user: `${rule}\n\n${SLIDE_SIZE}\n\n${context === "" ? "" : `${context}\n\n`}${base.user}`,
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
  private author: Author | null = null;
  private readonly waiters: (() => void)[] = [];
  private readonly verdicts = new Map<number, Promise<Step | null>>();
  private readonly played = new Set<number>();
  private broken: number | null = null;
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
      drawerAbort: null,
      mayDraw: false,
      fresh: [],
      reveal: null,
      carry: [],
      lines: [],
      queue: [],
      penned: 0,
      inflight: 0,
      ask: null,
      done: null,
      ended: false,
      drawing: false,
      closed: false,
      pushed: 0,
    };
    this.run = run;
    this.options.skeleton?.clear();
    if (first) this.startAuthor(call.chat);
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
      run.drawerAbort?.abort();
      this.options.waiting?.(false);
      this.options.skeleton?.clear();
      cancelFallback?.();
      if (this.run === run) this.run = null;
    };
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

  private wake(): void {
    for (const fn of this.waiters.splice(0)) fn();
  }

  private startAuthor(chat: Chat): void {
    const topic = this.options.topic();
    const abort = new AbortController();
    const author: Author = { text: "", blocks: [], finished: false, abort };
    this.author = author;
    const stop = this.after(() => {
      abort.abort();
    }, AUTHOR_MS);
    this.note("author:start");
    this.options
      .draw(
        drawerChatV2(chat, authorBrief(topic), `LESSON NOW\ntopic: ${topic}`, AUTHOR_RULE),
        abort.signal,
        (delta) => {
          author.text += delta;
          const blocks = blocksOf(author.text);
          if (blocks.length === author.blocks.length) return;
          if (author.blocks.length === 0) this.note("author:first-block");
          author.blocks = blocks;
          this.wake();
        },
      )
      .catch((error: unknown) => {
        this.note("author:failed", error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        stop();
        author.finished = true;
        this.note("author:done", String(author.blocks.length));
        this.wake();
      });
  }

  private authored(): Step[] {
    const author = this.author;
    return author ? stepsOfBlocks(author.blocks, author.finished) : [];
  }

  private stepNow(k: number): boolean {
    return this.authored().some((s) => s.k === k && s.complete);
  }

  private verified(k: number): Promise<Step | null> {
    const steps = this.authored();
    const step = steps.find((s) => s.k === k);
    const cached = this.verdicts.get(k);
    if (cached) return cached;
    const code = steps
      .filter((s) => s.k <= k)
      .flatMap((s) => s.blocks)
      .map((b) => `\`\`\`js\n${b}\`\`\`\n`)
      .join("");
    const verdict = (this.options.check ?? passThrough)(code).then(
      (result) => (step && (result.steps.find((c) => c.k === k)?.faults.length ?? 0) === 0 ? step : null),
      () => null,
    );
    if (step?.complete) this.verdicts.set(k, verdict);
    return verdict;
  }

  private async plan(part: number): Promise<{ all: Step[]; fresh: Step[] } | null> {
    const deadline = performance.now() + STEP_WAIT_MS;
    for (;;) {
      const author = this.author;
      if (!author || (this.broken !== null && this.broken <= part)) return null;
      const left = deadline - performance.now();
      if (this.stepNow(part) || author.finished || left <= 0) break;
      await new Promise<void>((resolve) => {
        const off = this.after(resolve, left);
        this.waiters.push(() => {
          off();
          resolve();
        });
      });
    }
    const all: Step[] = [];
    for (let k = 1; k <= part; k += 1) {
      const step = await this.verified(k);
      if (!step) {
        if (this.authored().some((s) => s.k === k)) this.broken = k;
        return null;
      }
      all.push(step);
    }
    return { all, fresh: all.filter((s) => !this.played.has(s.k)) };
  }

  private async go(run: Run, first: boolean, fallBack: () => void): Promise<void> {
    const chat = run.call.chat;
    if (!chat) {
      fallBack();
      return;
    }
    const base = lessonContext(this.options.topic(), run.call, this.asked, []);
    const part = CONTENT_ONLY(run.call.brief.kind) ? partOf(run.call.brief["stage"]) : null;
    let context = base;
    if (part !== null && this.author) {
      const waits = !this.stepNow(part) && !this.author.finished;
      if (waits) this.options.waiting?.(true);
      const plan = await this.plan(part);
      if (waits) this.options.waiting?.(false);
      if (run.closed) return;
      if (plan) {
        const shown = plan.all.filter((s) => !this.played.has(s.k) || s.k === part);
        const labels = shown.flatMap((s) => s.labels);
        const reveal = new Reveal(labels);
        run.reveal = reveal;
        run.fresh = plan.fresh.map((s) => s.k);
        run.carry = reveal.arrive(plan.fresh.flatMap((s) => s.blocks));
        this.options.skeleton?.plan(labels);
        this.note(
          "step:play",
          `${run.fresh.join("+")} of ${part.toString()} ${labels.join(" | ").slice(0, 80)}`,
        );
        context = `${base}\nPICTURE READY: idea: step ${part.toString()} of the picture ${part > 1 ? "adds" : "shows"} ${plan.all.at(-1)?.labels.join(", ") ?? ""}\nterms: ${labels.join(", ")}`;
      } else {
        run.mayDraw = true;
        this.note("step:none", part.toString());
      }
    }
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

  private pump(run: Run): void {
    while (!run.closed && run.queue.length > 0 && run.inflight < AHEAD) {
      const text = run.queue.shift() ?? "";
      this.blocks(run, run.carry.splice(0));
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
      if (run.penned === 1) for (const k of run.fresh) this.played.add(k);
      for (const at of run.reveal?.termsOf(code) ?? []) this.options.skeleton?.drop(at);
    }
  }

  private event(run: Run, event: TalkEvent, chat: Chat, context: string): void {
    if (event.name === "say") {
      const text = typeof event.data["text"] === "string" ? event.data["text"].trim() : "";
      if (text === "") return;
      run.queue.push(text);
      this.pump(run);
    } else if (event.name === "draw") {
      const draw = drawOf(event.data);
      if (draw && run.mayDraw && !run.reveal) this.startDrawer(run, draw, chat, context);
    } else if (event.name === "ask") {
      run.ask = askLineOf(event.data as unknown as AskCall);
    } else if (event.name === "done") {
      run.done = doneLineOf(event.data);
    } else if (event.name === "end") {
      run.ended = true;
      this.settle(run);
    }
  }

  private startDrawer(run: Run, draw: DrawCall, chat: Chat, context: string): void {
    const reveal = new Reveal(draw.terms);
    const abort = new AbortController();
    run.drawerAbort = abort;
    run.reveal = reveal;
    run.drawing = true;
    this.options.skeleton?.plan(draw.terms);
    const stop = this.after(() => {
      abort.abort();
    }, drawerLimit(draw));
    let seen = 0;
    let text = "";
    this.note("drawer:start");
    this.options
      .draw(drawerChatV2(chat, briefOf(draw), context), abort.signal, (delta) => {
        text += delta;
        const codes = blocksOf(text);
        if (codes.length === seen || run.closed) return;
        if (seen === 0) this.note("drawer:first-block");
        seen = codes.length;
        this.blocks(run, reveal.arrive(codes));
      })
      .catch((error: unknown) => {
        this.note("drawer:failed", error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        stop();
        run.drawing = false;
        this.note("drawer:done", String(seen));
        if (!run.closed) this.settle(run);
      });
  }

  private settle(run: Run): void {
    if (run.closed || !run.ended || run.drawing || run.queue.length > 0) return;
    this.blocks(run, run.carry.splice(0));
    if (run.reveal) this.blocks(run, run.reveal.finish());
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
