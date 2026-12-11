import { ManualClock } from "../clock";
import type { LessonHostDeps } from "../host";
import type { ModelTransport } from "../transport";
import type {
  Action,
  Area,
  Effect,
  Event,
  LessonStartWeb,
  Move,
  PersonDiff,
  Plan,
  Sketch,
  SlideDrawn,
  Snapshot,
} from "../types";
import { LessonController, type LessonOutcome } from "./controller";
import type { Played } from "../../host/board-host";
import type { Report, Slide } from "../../host/messages";
import type {
  Cue,
  Ears,
  EarsHandlers,
  LessonBoard,
  LessonSession,
  PicturePort,
  SlideStage,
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
  moves: Move[] = [];
  rings: { area: Area; muted: boolean }[] = [];
  inkSubmitted = 0;
  cues: (Cue | null)[] = [];
  holdRun = false;
  private runs: (() => void)[] = [];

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

  run(move: Move): Promise<void> {
    this.log.add("board.run");
    this.moves.push(move);
    if (!this.holdRun) return Promise.resolve();
    return new Promise<void>((resolve) => this.runs.push(resolve));
  }

  landed(): void {
    for (const resolve of this.runs.splice(0)) resolve();
  }

  showCue(cue: Cue | null): void {
    this.cues.push(cue);
    this.log.add(`board.showCue ${cue?.label ?? "none"}`);
  }

  ring(area: Area, _ms: number, muted: boolean): void {
    this.rings.push({ area, muted });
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

  submitInk(): void {
    this.inkSubmitted++;
    this.drawn = null;
    this.log.add("board.submitInk");
  }
}

export const fakeReport = (step = 0, things: unknown[] = []): Report => ({
  v: 1,
  step,
  size: { w: 1280, h: 720 },
  view: { x: 0, y: 0, w: 1280, h: 720 },
  views: [],
  things: things as Report["things"],
  errors: [],
  checks: [],
  webgl: true,
});

export class FakeStage implements SlideStage {
  calls: string[] = [];
  speeds: number[] = [];
  befores: string[][] = [];
  inks: string[][] = [];
  motions: boolean[] = [];
  holdLoad = false;
  holdPlay = false;
  holdPlaced = false;
  failLoad = false;
  things: unknown[] = [];
  private gates: (() => void)[] = [];
  private plays: (() => void)[] = [];
  private placements: (() => void)[] = [];

  constructor(private readonly log: CallLog) {}

  async load(slide: Slide, options: { motion?: boolean; id?: string } = {}): Promise<Report> {
    this.note(`load ${String(slide.parts.length)}`);
    this.befores.push(slide.before ?? []);
    this.inks.push((slide.ink ?? []).map((stroke) => stroke.id));
    this.motions.push(options.motion ?? true);
    if (this.failLoad) throw new Error("the board is gone");
    if (this.holdLoad) await new Promise<void>((resolve) => this.gates.push(resolve));
    return fakeReport(0, this.things);
  }

  add(parts: string[]): void {
    this.note(`add ${String(parts.length)}`);
  }

  async play(step: number, options: { speed?: number; onPlaced?: () => void } = {}): Promise<Played> {
    this.note(`play ${String(step)}`);
    this.speeds.push(options.speed ?? 1);
    const place = () => {
      this.log.add(`stage.placed ${String(step)}`);
      options.onPlaced?.();
    };
    if (this.holdPlaced) this.placements.push(place);
    else place();
    if (this.holdPlay) await new Promise<void>((resolve) => this.plays.push(resolve));
    return { report: fakeReport(step, this.things), step };
  }

  show(step: number): Promise<Report> {
    this.note(`show ${String(step)}`);
    return Promise.resolve(fakeReport(step, this.things));
  }

  release(): void {
    for (const open of this.gates.splice(0)) open();
  }

  played(): void {
    for (const open of this.plays.splice(0)) open();
  }

  placed(): void {
    for (const place of this.placements.splice(0)) place();
  }

  private note(call: string): void {
    this.calls.push(call);
    this.log.add(`stage.${call}`);
  }
}

export class FakePictures implements PicturePort {
  wanted: string[] = [];
  private gates: (() => void)[] = [];

  want(action: string): Promise<void> {
    this.wanted.push(action);
    return new Promise<void>((resolve) => this.gates.push(resolve));
  }

  arrive(): void {
    for (const open of this.gates.splice(0)) open();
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

export { ClockSpeaker } from "./speakers";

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
  drawn: SlideDrawn[] = [];
  reports: [string, string][] = [];
  diffs: PersonDiff[] = [];
  sketches: Sketch[] = [];
  unsketched: string[] = [];
  drawings: string[] = [];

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

  boardPut(sketches: Sketch[]): void {
    this.sketches.push(...sketches);
  }

  boardRemove(ids: string[]): void {
    this.unsketched.push(...ids);
  }

  personDid(diff: PersonDiff): void {
    this.diffs.push(diff);
    this.log.add("session.personDid");
  }

  slideReport(slide: string, report: string): boolean {
    this.reports.push([slide, report]);
    return true;
  }

  action(action: Action): void {
    this.deps?.onAction(action);
  }

  answerDrawing(said: string, drawn: boolean): boolean {
    if (!drawn) return false;
    this.drawings.push(said);
    return true;
  }

  slides(): SlideDrawn[] {
    return this.drawn;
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
  reduce: { on: boolean };
}

export interface SceneOptions {
  asked?: Words;
  speaker?: "system" | "tavus";
  ears?: boolean;
  plan?: Plan;
  sessionId?: string;
  store?: KeyValue;
  begin?: boolean;
  webgl?: boolean;
  pictures?: PicturePort;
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
  const reduce = { on: false };
  const controller = new LessonController({
    clock,
    transport: idleTransport,
    board,
    stage,
    reduceMotion: () => reduce.on,
    ...(options.webgl === undefined ? {} : { webgl: options.webgl }),
    ...(options.pictures ? { pictures: options.pictures } : {}),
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
    reduce,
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

export const settle = async (): Promise<void> => {
  for (let at = 0; at < 20; at++) await Promise.resolve();
};

export const op = (s: Scene, mark: string, json: string, afterMs = 0, turn = 1): void => {
  s.session.action({ turn, mark, json });
  s.session.emit({
    type: "apply",
    turn,
    mark,
    slide: "t1s1",
    word: 0,
    after_ms: afterMs,
    duration_ms: 0,
  });
};

export const playLoad = (
  step: number,
  options: { parts?: number; isNew?: boolean; slide?: string } = {},
): string =>
  JSON.stringify({
    op: "play",
    slide: options.slide ?? "t1s1",
    step,
    new: options.isNew ?? true,
    title: "Caching",
    load: {
      v: 1,
      parts: Array.from({ length: options.parts ?? 1 }, (_, at) => `part${String(at)}`),
      packs: ["anatomy@2"],
      seed: 7,
    },
  });

export const playLoadBefore = (before: string[], slide: string): string =>
  JSON.stringify({
    op: "play",
    slide,
    step: 0,
    new: true,
    title: "Second",
    load: { v: 1, parts: ["second"], packs: [], seed: 7, before },
  });

export const playAdd = (step: number, slide = "t1s1"): string =>
  JSON.stringify({ op: "play", slide, step, new: false, title: "Caching", add: ["more"] });
