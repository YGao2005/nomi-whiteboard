import { ManualClock, type Clock } from "../clock";
import type { LessonHostDeps } from "../host";
import type { ModelTransport } from "../transport";
import type { Area, Effect, Event, LessonStartWeb, Plan, Snapshot } from "../types";
import { LessonController, type LessonOutcome } from "./controller";
import type {
  Cue,
  Ears,
  EarsHandlers,
  LessonBoard,
  LessonSession,
  SlideStage,
  SlideStep,
  Speaker,
  SpeechHandlers,
} from "./ports";
import { memoryStore, type KeyValue, type Words } from "./rules";

export class CallLog {
  readonly lines: string[] = [];

  add(line: string): void {
    this.lines.push(line);
  }

  count(prefix: string): number {
    return this.lines.filter((line) => line.startsWith(prefix)).length;
  }
}

export class FakeBoard implements LessonBoard {
  following = false;
  area: Area = { x: 0, y: 0, w: 1400, h: 900 };
  scale = 1;
  areas = new Map<string, Area>();
  drawn: Area | null = null;

  constructor(private readonly log: CallLog) {}

  view(): Area {
    return this.area;
  }

  zoom(): number {
    return this.scale;
  }

  slideArea(slides: string[]): Area | null {
    for (const slide of slides) {
      const area = this.areas.get(slide);
      if (area) return area;
    }
    return null;
  }

  placeSlide(id: string, n: number, title: string): void {
    this.log.add(`board.placeSlide ${id} ${String(n)} ${title}`);
  }

  run(): Promise<void> {
    this.log.add("board.run");
    return Promise.resolve();
  }

  showCue(cue: Cue | null): void {
    this.log.add(`board.showCue ${cue?.label ?? "none"}`);
  }

  ring(_area: Area, _ms: number, muted: boolean): void {
    this.log.add(`board.ring ${muted ? "muted" : "loud"}`);
  }

  dim(slides: string[], on: boolean): void {
    this.log.add(`board.dim ${slides.join(",")} ${on ? "on" : "off"}`);
  }

  removeSlides(ids: string[]): void {
    this.log.add(`board.removeSlides ${ids.join(",")}`);
  }

  undoPerson(): void {
    this.log.add("board.undoPerson");
  }

  drawnArea(): Area | null {
    return this.drawn;
  }
}

export class FakeStage implements SlideStage {
  webgl = true;
  penOpen = false;
  onPenEnded: (() => void) | null = null;

  constructor(private readonly log: CallLog) {}

  load(slide: unknown): void {
    this.log.add(`stage.load ${JSON.stringify(slide)}`);
  }

  add(parts: unknown[]): Promise<void> {
    this.log.add(`stage.add ${String(parts.length)}`);
    return Promise.resolve();
  }

  play(step: SlideStep, speed: number): Promise<void> {
    this.log.add(`stage.play ${step.slide} ${String(step.step)} ${String(speed)}`);
    return Promise.resolve();
  }

  show(step: SlideStep): void {
    this.log.add(`stage.show ${step.slide} ${String(step.step)}`);
  }
}

export class FakeSpeaker implements Speaker {
  speed = 1;
  said: string[] = [];
  stops = 0;
  handlers: SpeechHandlers | null = null;

  constructor(
    readonly kind: "system" | "tavus",
    private readonly log: CallLog,
  ) {}

  say(text: string, on: SpeechHandlers): void {
    this.said.push(text);
    this.handlers = on;
    this.log.add(`speaker.say ${text}`);
  }

  stop(): void {
    this.stops++;
    this.log.add("speaker.stop");
  }

  word(at: number, length: number): void {
    this.handlers?.word?.(at, length);
  }

  finish(): void {
    this.handlers?.done();
  }

  cut(): void {
    this.handlers?.cut?.();
  }
}

export class ClockSpeaker implements Speaker {
  readonly kind = "system";
  speed = 1;
  said: string[] = [];
  private cancels: (() => void)[] = [];

  constructor(
    private readonly clock: Clock,
    private readonly wordMs: number,
  ) {}

  say(text: string, on: SpeechHandlers): void {
    this.said.push(text);
    const spans = [...text.matchAll(/\P{White_Space}+/gu)];
    spans.forEach((span, at) => {
      this.cancels.push(
        this.clock.after(this.wordMs * (at + 1), () => {
          on.word?.(span.index, span[0].length);
        }),
      );
    });
    this.cancels.push(this.clock.after(this.wordMs * (spans.length + 1), on.done));
  }

  stop(): void {
    for (const cancel of this.cancels) cancel();
    this.cancels = [];
  }
}

export class FakeEars implements Ears {
  starts = 0;
  stops = 0;
  accepts = true;
  handlers: EarsHandlers | null = null;

  constructor(private readonly log: CallLog) {}

  start(on: EarsHandlers): boolean {
    this.starts++;
    this.handlers = on;
    this.log.add("ears.start");
    return this.accepts;
  }

  stop(): void {
    this.stops++;
    this.log.add("ears.stop");
  }

  hear(settled: string, pending: string): void {
    this.handlers?.words(settled, pending);
  }

  end(): void {
    this.handlers?.ended();
  }
}

export class FakeSession implements LessonSession {
  deps: LessonHostDeps | null = null;
  started: LessonStartWeb | null = null;
  events: Event[] = [];
  lane: { lane: string; [field: string]: unknown } = { lane: "ready" };
  stage = "teach";
  turn: unknown = null;
  open: unknown = null;
  tape: unknown = null;
  low: unknown = null;
  lastTurn: unknown = null;
  touched: string[] = [];
  disposed = 0;

  constructor(private readonly log: CallLog) {}

  start(start: LessonStartWeb): void {
    this.started = start;
    this.log.add("session.start");
  }

  send(event: Event): void {
    this.events.push(event);
    this.log.add(`session.send ${event.type}`);
    this.deps?.onBatch?.();
  }

  emit(effect: Effect): void {
    this.log.add(`session.effect ${effect.type}`);
    this.deps?.onEffect(effect);
    this.deps?.onBatch?.();
  }

  settle(): void {
    this.deps?.onBatch?.();
  }

  writing(pending: boolean): void {
    this.lane = { lane: "writing" };
    this.turn = { id: 1, units: [{}, {}], at: pending ? 0 : 2, stream: "ended", speaking: false };
  }

  snapshot(): Snapshot {
    return {
      lane: this.lane,
      session: { kind: "lesson", stage: this.stage, concept: "caching" },
      session_id: "s1",
      pace: "quiet",
      frame: 1,
      turn: this.turn,
      stack: [],
      open: this.open,
      tape: this.tape,
      last_turn: this.lastTurn,
      touched: this.touched,
      low: this.low,
    };
  }

  personDid(): void {
    this.log.add("session.personDid");
  }

  slideReport(): boolean {
    return true;
  }

  answerDrawing(): boolean {
    return false;
  }

  slides(): never[] {
    return [];
  }

  fastMaySay(): boolean {
    return true;
  }

  tapeMarks(): never[] {
    return [];
  }

  dispose(): void {
    this.disposed++;
    this.log.add("session.dispose");
  }
}

export const idleTransport: ModelTransport = { open: () => () => undefined };

export interface Scene {
  clock: ManualClock;
  log: CallLog;
  board: FakeBoard;
  stage: FakeStage;
  speaker: FakeSpeaker | null;
  ears: FakeEars | null;
  session: FakeSession;
  store: KeyValue;
  controller: LessonController;
  ended: LessonOutcome[];
  upgrades: { count: number };
}

export interface SceneOptions {
  asked?: Words;
  speaker?: "system" | "tavus";
  ears?: boolean;
  plan?: Plan;
  sessionId?: string;
  store?: KeyValue;
  begin?: boolean;
}

export const scene = (options: SceneOptions = {}): Scene => {
  const clock = new ManualClock();
  const log = new CallLog();
  const board = new FakeBoard(log);
  const stage = new FakeStage(log);
  const session = new FakeSession(log);
  const speaker = options.speaker ? new FakeSpeaker(options.speaker, log) : null;
  const ears = options.ears ? new FakeEars(log) : null;
  const store = options.store ?? memoryStore();
  if (options.asked) store.setItem("lessonWords.shared", options.asked);
  const ended: LessonOutcome[] = [];
  const upgrades = { count: 0 };
  const controller = new LessonController({
    clock,
    transport: idleTransport,
    board,
    stage,
    ...(speaker ? { speaker } : {}),
    ...(ears ? { ears } : {}),
    store,
    onEnded: (outcome) => ended.push(outcome),
    onUpgrade: () => upgrades.count++,
    open: (deps) => {
      session.deps = deps;
      return session;
    },
  });
  const made: Scene = {
    clock,
    log,
    board,
    stage,
    speaker,
    ears,
    session,
    store,
    controller,
    ended,
    upgrades,
  };
  if (options.begin !== false) {
    controller.start({
      kind: "lesson",
      concept: "caching",
      conceptual: true,
      ...(options.plan ? { plan: options.plan } : {}),
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
    });
    session.events = [];
    log.lines.length = 0;
  }
  return made;
};
