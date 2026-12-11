import type { Lesson } from "../../packages/lesson-wasm/pkg/nomi_lesson_wasm.js";
import { facade } from "./brain";
import type { Clock } from "./clock";
import type { ModelSink, ModelTransport } from "./transport";
import type {
  Action,
  Chat,
  Effect,
  Event,
  From,
  LessonStartWeb,
  LessonView,
  ModelCall,
  Out,
  PersonDiff,
  PromptAssets,
  Pushed,
  Repair,
  Reported,
  Sketch,
  SlideDrawn,
  Snapshot,
  Step,
  TapeAt,
  TapeSpot,
} from "./types";

const REPAIR_WAIT_MS = 12_000;
const LOOK_WAIT_MS = 3_500;

export interface LessonHostDeps {
  clock: Clock;
  transport: ModelTransport;
  prompt?: PromptAssets;
  view(): LessonView;
  look?: () => Promise<string | null>;
  onEffect(effect: Effect): void;
  onAction(action: Action): void;
  onStep?(step: Step): void;
  onBatch?(): void;
  onFatal?(error: Error): void;
}

interface Task {
  from: From;
  run: () => Out[];
}

export class LessonHost {
  private lesson: Lesson | null = null;
  private readonly queue: Task[] = [];
  private readonly aborts = new Map<number, () => void>();
  private readonly timers = new Map<string, () => void>();
  private readonly repairs = new Set<AbortController>();
  private pumping = false;
  private dead = false;
  private seen = "";

  constructor(private readonly deps: LessonHostDeps) {}

  start(start: LessonStartWeb): void {
    if (this.lesson) throw new Error("the lesson has started");
    this.lesson = new (facade().Lesson)(JSON.stringify(start));
    if (this.deps.prompt) this.lesson.set_prompt(JSON.stringify(this.deps.prompt));
    const event = {
      type: "start",
      kind: start.kind,
      concept: start.concept,
      conceptual: start.conceptual ?? false,
      plan: start.plan,
    };
    this.enqueue("person", () => this.step(event));
  }

  send(event: Event): void {
    this.enqueue("person", () => this.step(event));
  }

  boardPut(sketches: Sketch[]): void {
    this.open().board_put(JSON.stringify(sketches));
  }

  boardRemove(ids: string[]): void {
    this.open().board_remove(JSON.stringify(ids));
  }

  personDid(diff: PersonDiff): void {
    this.open().person_did(JSON.stringify(diff));
  }

  slideReport(slide: string, report: string): boolean {
    const lesson = this.open();
    const reported = JSON.parse(lesson.report(slide, report)) as Reported;
    if (reported.out.length) this.enqueue("model", () => reported.out);
    if (reported.repair) this.repair(reported.repair.ask, reported.repair.chat);
    return reported.known;
  }

  answerDrawing(said: string, drawn: boolean): boolean {
    if (!drawn && !this.open().has_ink()) return false;
    this.send({ type: "submit", answer: said, grade: null });
    return true;
  }

  slides(): SlideDrawn[] {
    return JSON.parse(this.open().slides()) as SlideDrawn[];
  }

  fastMaySay(text: string): boolean {
    return this.open().fast_may_say(text);
  }

  snapshot(): Snapshot {
    return JSON.parse(this.open().snapshot()) as Snapshot;
  }

  tapeMarks(from: TapeAt, to?: TapeAt): TapeSpot[] {
    return JSON.parse(this.open().tape_marks(JSON.stringify(from), to && JSON.stringify(to))) as TapeSpot[];
  }

  dispose(): void {
    this.dead = true;
    this.queue.length = 0;
    for (const abort of this.aborts.values()) abort();
    this.aborts.clear();
    for (const repair of this.repairs) repair.abort();
    this.repairs.clear();
    for (const cancel of this.timers.values()) cancel();
    this.timers.clear();
    this.lesson?.free();
    this.lesson = null;
  }

  private repair(ask: Repair, chat: Chat): void {
    const complete = this.deps.transport.complete?.bind(this.deps.transport);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, REPAIR_WAIT_MS);
    this.repairs.add(controller);
    const finish = (reply: string) => {
      clearTimeout(timer);
      this.repairs.delete(controller);
      this.enqueue("model", () => {
        if (!this.lesson) return [];
        return JSON.parse(this.lesson.repaired(JSON.stringify(ask), reply)) as Out[];
      });
    };
    if (!complete) {
      finish("");
      return;
    }
    complete(chat, controller.signal).then(finish, () => {
      finish("");
    });
  }

  private open(): Lesson {
    if (!this.lesson) throw new Error("the lesson is not running");
    return this.lesson;
  }

  private enqueue(from: From, run: () => Out[]): void {
    if (this.dead) return;
    this.queue.push({ from, run });
    this.pump();
  }

  private pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (let task = this.queue.shift(); task && !this.dead; task = this.queue.shift()) {
        this.deliver(task.run(), task.from);
      }
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.dispose();
      if (!this.deps.onFatal) throw failure;
      this.deps.onFatal(failure);
    } finally {
      this.pumping = false;
    }
  }

  private lookAt(lesson: Lesson): void {
    const view = JSON.stringify(this.deps.view());
    if (view === this.seen) return;
    lesson.set_view(view);
    this.seen = view;
  }

  private step(event: Event): Out[] {
    const lesson = this.open();
    this.lookAt(lesson);
    return JSON.parse(lesson.event(JSON.stringify(event), this.deps.clock.now())) as Out[];
  }

  private read(turn: number, run: (lesson: Lesson, now: number) => string): Out[] {
    const lesson = this.open();
    this.lookAt(lesson);
    const { out, open } = JSON.parse(run(lesson, this.deps.clock.now())) as Pushed;
    if (!open) this.abort(turn);
    return out;
  }

  private abort(turn: number): void {
    const abort = this.aborts.get(turn);
    this.aborts.delete(turn);
    abort?.();
  }

  private deliver(out: Out[], from: From): void {
    for (const item of out) {
      if (this.dead) return;
      if ("step" in item) this.deps.onStep?.({ ...item.step, from });
      else if ("action" in item) this.deps.onAction(item.action);
      else if ("call" in item) this.call(item.call);
      else this.effect(item.effect);
    }
    if (!this.dead) this.deps.onBatch?.();
  }

  private call({ turn, ...rest }: ModelCall): void {
    this.abort(turn);
    let live = true;
    const later = (run: () => Out[]) => {
      if (live) this.enqueue("model", run);
    };
    const sink: ModelSink = {
      budget: (low) => {
        if (low) later(() => this.step({ type: "budget_low" }));
      },
      delta: (text) => {
        later(() => this.read(turn, (lesson, now) => lesson.push(turn, text, now)));
      },
      end: () => {
        later(() => this.read(turn, (lesson, now) => lesson.finish(turn, now)));
      },
      fail: ({ message, limit }) => {
        later(() => {
          const out = JSON.parse(this.open().fail(turn, message, limit, this.deps.clock.now())) as Out[];
          this.abort(turn);
          return out;
        });
      },
    };
    let abort: () => void = () => undefined;
    this.aborts.set(turn, () => {
      live = false;
      abort();
    });
    const open = (chat: Chat | null) => {
      if (live) abort = this.deps.transport.open({ turn, ...rest, chat }, sink);
    };
    if (!rest.request.look || !rest.chat || !this.deps.look) {
      open(rest.chat);
      return;
    }
    const chat = rest.chat;
    this.picture().then(
      (image) => {
        open(image === null ? chat : { ...chat, image });
      },
      () => {
        open(chat);
      },
    );
  }

  private picture(): Promise<string | null> {
    const { look } = this.deps;
    if (!look) return Promise.resolve(null);
    let cancel: () => void = () => undefined;
    const none = new Promise<null>((resolve) => {
      cancel = this.deps.clock.after(LOOK_WAIT_MS, () => {
        resolve(null);
      });
    });
    return Promise.race([look().catch(() => null), none]).finally(cancel);
  }

  private effect(effect: Effect): void {
    const timer = String(effect["timer"]);
    if (effect.type === "start_timer") {
      this.timers.get(timer)?.();
      const fire = () => {
        this.timers.delete(timer);
        this.enqueue("timer", () => this.step({ type: "timer_fired", timer }));
      };
      this.timers.set(timer, this.deps.clock.after(Number(effect["after_ms"]), fire));
    } else if (effect.type === "stop_timer") {
      this.timers.get(timer)?.();
      this.timers.delete(timer);
    } else if (effect.type === "cancel_stream") {
      this.abort(Number(effect["turn"]));
    }
    this.deps.onEffect(effect);
  }
}
