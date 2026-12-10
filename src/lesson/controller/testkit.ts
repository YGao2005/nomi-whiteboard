import { ManualClock } from "../clock";
import type { LessonHostDeps } from "../host";
import type { ModelTransport } from "../transport";
import type { Area, Effect, Event, LessonStartWeb, Plan, Snapshot } from "../types";
import { LessonController, type LessonOutcome } from "./controller";
import type { Cue, LessonBoard, LessonSession, SlideStage, SlideStep } from "./ports";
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
  session: FakeSession;
  store: KeyValue;
  controller: LessonController;
  ended: LessonOutcome[];
  upgrades: { count: number };
}

export interface SceneOptions {
  asked?: Words;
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
  const store = options.store ?? memoryStore();
  if (options.asked) store.setItem("lessonWords.shared", options.asked);
  const ended: LessonOutcome[] = [];
  const upgrades = { count: 0 };
  const controller = new LessonController({
    clock,
    transport: idleTransport,
    board,
    stage,
    store,
    onEnded: (outcome) => ended.push(outcome),
    onUpgrade: () => upgrades.count++,
    open: (deps) => {
      session.deps = deps;
      return session;
    },
  });
  const made: Scene = { clock, log, board, stage, session, store, controller, ended, upgrades };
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
