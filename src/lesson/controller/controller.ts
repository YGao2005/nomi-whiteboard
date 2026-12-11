import type { Clock } from "../clock";
import { LessonHost, type LessonHostDeps } from "../host";
import { circle, defaultMode, speeds } from "../rules";
import type { ModelTransport } from "../transport";
import type {
  Action,
  Area,
  Effect,
  Event,
  FakeLearner,
  LessonStartWeb,
  PersonDiff,
  Plan,
  PromptAssets,
  Sketch,
  Step,
} from "../types";
import type { Slide, Stroke } from "../../host/messages";
import type { Ears, LessonBoard, LessonSession, PicturePort, SlideStage, Speaker } from "./ports";
import {
  chipItem,
  controlEvent,
  type Chip,
  type ChipItem,
  type ChipKind,
  type ControlName,
  type EndHow,
  type KeyValue,
  type LaneAction,
  LANE_EVENTS,
  laneHeld,
  lanePlaying,
  laneWorking,
  type LessonKey,
  type LessonKind,
  type LessonLane,
  LessonPrefs,
  type LessonStep,
  memoryStore,
  type MoreTime,
  notice,
  type Notice,
  type NoticeAction,
  readSnapshot,
  stepOf,
  isHelp,
  type Words,
} from "./rules";
import { LessonCamera } from "./camera";
import { inWorld, loopOf, RING_MS, toSlot, viewOf } from "./circle";
import { chatLines, lineId, type LessonLine, type PersonVia } from "./lines";
import { LessonSlides, playOf, slideOf, type PlayOp } from "./slides";
import { LessonTimers } from "./timers";
import { wordIndex, words as wordCount } from "./text";
import { WAIT_MS as PICTURE_WAIT_MS } from "../../pictures/web-pictures";

export const CHIP_FADE_MS = 3000;
export const NOTE_FADE_MS = 5000;
export const PEN_WAIT_MS = 2000;
export const BOARD_WAIT_MS = 5000;
export const PLACE_WAIT_MS = PICTURE_WAIT_MS + BOARD_WAIT_MS;

export type { LessonLine } from "./lines";

export interface LessonFrame {
  id: string;
  n: number;
  title: string;
  stopped: boolean;
}

export interface LessonOutcome {
  how: EndHow;
  needsMoreTime: MoreTime[];
  skipNext: string[];
  skipped: string[];
  xp: number;
}

interface Base {
  kind: LessonKind | null;
  concept: string;
  stage: string;
  lane: LessonLane;
  caption: string | null;
  said: number;
  transcript: LessonLine[];
  chips: ChipItem[];
  xp: number;
  words: Words;
  captions: boolean;
  listening: boolean;
  heard: string;
  options: string[];
  drawQuestion: boolean;
  drawn: boolean;
  speed: number;
  frames: LessonFrame[];
  activeSlide: string | null;
  questionOpen: boolean;
  canUndoTurn: boolean;
  low: boolean;
  cue: string | null;
  endedHow: EndHow | null;
  skippedSteps: LessonStep[];
  goalTitle: string | null;
  touched: string[];
}

export interface LessonUi extends Base {
  running: boolean;
  step: LessonStep | null;
  working: boolean;
  playing: boolean;
  captionShown: boolean;
  notice: Notice | null;
  canListen: boolean;
  composerPrompt: string;
  following: boolean;
  visibleTranscript: LessonLine[];
  liveLine: LessonLine | null;
}

export interface LessonControllerOptions {
  clock: Clock;
  transport: ModelTransport;
  prompt?: PromptAssets;
  board: LessonBoard;
  stage: SlideStage;
  webgl?: boolean;
  reduceMotion?: () => boolean;
  speaker?: Speaker;
  ears?: Ears;
  store?: KeyValue;
  pictures?: PicturePort;
  onEnded?: (outcome: LessonOutcome) => void;
  onUpgrade?: () => void;
  onFatal?: (error: Error) => void;
  open?: (deps: LessonHostDeps) => LessonSession;
}

export interface LessonStartOptions {
  kind: LessonKind;
  concept: string;
  conceptual: boolean;
  plan?: Plan;
  learner?: FakeLearner;
  sessionId?: string;
}

const IGNORED = new Set([
  "request",
  "save_version",
  "cancel_stream",
  "start_timer",
  "stop_timer",
  "drop_unit",
  "new_slide_at_end",
  "log_hint",
  "streak_day",
  "listened",
  "reopened",
  "show_preview",
  "apply_preview",
  "drop_preview",
  "observe",
  "attempt_answer",
  "save_resume",
]);

const blank = (words: Words, captions: boolean, speed: number): Base => ({
  kind: null,
  concept: "",
  stage: "",
  lane: "off",
  caption: null,
  said: 0,
  transcript: [],
  chips: [],
  xp: 0,
  words,
  captions,
  listening: false,
  heard: "",
  options: [],
  drawQuestion: false,
  drawn: false,
  speed,
  frames: [],
  activeSlide: null,
  questionOpen: false,
  canUndoTurn: false,
  low: false,
  cue: null,
  endedHow: null,
  skippedSteps: [],
  goalTitle: null,
  touched: [],
});

const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((item, at) => Object.is(item, b[at])));

const opName = (json: string): string => {
  try {
    const op = (JSON.parse(json) as { op?: unknown }).op;
    return typeof op === "string" ? op : "unknown";
  } catch {
    return "unknown";
  }
};

const FAILED_NOTES: Partial<Record<LessonLane, string>> = {
  failed_model: "Nomi could not answer.",
  failed_limit: "You used today's lessons.",
};

const key = (turn: number, part: number | string): string => `${String(turn)}/${String(part)}`;

const GLANCE_MS = 5_000;

export class LessonController {
  state: LessonUi;

  private readonly prefs: LessonPrefs;
  private readonly timers: LessonTimers;
  private readonly camera: LessonCamera;
  private f: Base;
  private session: LessonSession | null = null;
  private outcome: { skipped: string[] } | null = null;
  private readonly units = new Map<string, string>();
  private readonly actions = new Map<string, string>();
  private readonly pictureWaits = new Map<string, Promise<void>>();
  private current: { turn: number; unit: number } | null = null;
  private readonly unitAt = new Map<string, number>();
  private slides: LessonSlides | null = null;
  private readonly canvasMarks = new Map<string, { slide: string; step: number }>();
  private notes: string[] = [];
  private spoken = 0;
  private holding: { unit: number; total: number } | null = null;
  private chipCount = 0;
  private personCount = 0;
  private noteCount = 0;
  private hintAsked = false;
  private glance: { at: number; picture: Promise<string | null> } | null = null;
  private answerInk: [number, number][][] = [];
  private readonly asked = new Set<number>();
  private readonly hinted = new Set<number>();
  private readonly wrapped = new Set<number>();
  private attempts = 0;
  private sent: string[] = [];
  private unhandled: Record<string, number> = {};
  private readonly listeners = new Set<() => void>();
  private depth = 0;
  private dirty = false;

  constructor(private readonly options: LessonControllerOptions) {
    this.prefs = new LessonPrefs(options.store ?? memoryStore());
    this.timers = new LessonTimers(options.clock);
    this.camera = new LessonCamera({
      board: options.board,
      words: () => this.f.words,
      reduceMotion: () => this.reduced(),
      slideNumber: (slide) => this.f.frames.find((frame) => frame.id === slide)?.n ?? null,
      ready: (unit) => {
        this.batch(() => {
          this.send({ type: "camera_ready", unit });
        });
      },
      cued: (label) => {
        this.batch(() => {
          this.set({ cue: label });
        });
      },
    });
    this.f = blank(this.prefs.words, this.prefs.captions, this.prefs.speed);
    this.state = this.build();
  }

  get running(): boolean {
    return this.f.kind !== null;
  }

  get live(): boolean {
    return this.running && this.f.endedHow === null;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(options: LessonStartOptions): boolean {
    if (this.live) return false;
    return this.batch(() => {
      this.quit();
      this.outcome = this.options.onEnded ? { skipped: [] } : null;
      const goal = options.plan?.goal as { title?: unknown } | null | undefined;
      this.set({
        words: this.prefs.words,
        kind: options.kind,
        concept: options.concept,
        goalTitle: typeof goal?.title === "string" ? goal.title : null,
      });
      const start: LessonStartWeb = {
        kind: options.kind,
        concept: options.concept,
        conceptual: options.conceptual,
        pace: this.pace,
        learner: options.learner ?? {},
        session_id: options.sessionId ?? crypto.randomUUID(),
        webgl: this.options.webgl ?? true,
        ...(options.plan ? { plan: options.plan } : {}),
      };
      this.slides = this.openSlides();
      const session = (this.options.open ?? ((deps) => new LessonHost(deps)))(this.hostDeps());
      this.session = session;
      try {
        session.start(start);
      } catch (error) {
        this.quit();
        throw error;
      }
      this.setSpeed(this.prefs.speed);
      this.options.board.following = defaultMode(options.kind, "setup") !== "free";
      this.send({ type: "camera_gate", on: true });
      return true;
    });
  }

  stop(): void {
    this.batch(() => {
      this.timers.stopAll();
      this.hush();
      if (this.f.listening) this.options.ears?.stop();
      const session = this.session;
      this.session = null;
      session?.dispose();
      this.dirty = true;
    });
  }

  quit(): void {
    this.batch(() => {
      this.stop();
      const { speaker } = this.options;
      if (speaker) speaker.speed = 1;
      this.slides?.reset();
      this.slides = null;
      this.camera.reset();
      this.canvasMarks.clear();
      this.units.clear();
      this.unitAt.clear();
      this.actions.clear();
      this.pictureWaits.clear();
      this.current = null;
      this.outcome = null;
      this.hintAsked = false;
      this.answerInk = [];
      this.asked.clear();
      this.hinted.clear();
      this.wrapped.clear();
      this.attempts = 0;
      this.notes = [];
      this.sent = [];
      this.unhandled = {};
      this.f = blank(this.f.words, this.f.captions, this.f.speed);
      this.dirty = true;
    });
  }

  submit(text: string): void {
    const said = text.trim();
    if (!this.running || !said) return;
    this.batch(() => {
      this.personSaid(said, "typed");
      this.send({ type: "says", text: said });
    });
  }

  pen(down: boolean): void {
    if (!this.running) return;
    this.batch(() => {
      this.camera.person = down ? "gesture" : "idle";
      this.send({ type: "pen", down });
    });
  }

  personEdit(diff: PersonDiff): void {
    if (!this.running) return;
    this.batch(() => {
      this.session?.personDid(diff);
      this.refresh();
      const slide = (id: string) => this.f.frames.some((frame) => frame.id === id);
      for (const id of diff.changed.filter(slide)) this.send({ type: "touched", record: id });
      for (const id of diff.removed.filter(slide)) this.send({ type: "slide_deleted", slide: id });
    });
  }

  sketch(put: Sketch[], diff: PersonDiff): void {
    if (!this.running) return;
    this.batch(() => {
      if (put.length > 0) this.session?.boardPut(put);
      if (diff.removed.length > 0) this.session?.boardRemove(diff.removed);
      this.personEdit(diff);
    });
  }

  redraw(slide: string, person: Pick<Slide, "ink" | "arranged">): void {
    if (!this.running) return;
    this.slides?.redraw(slide, person);
    if (person.arranged) this.personEdit({ added: [], changed: [slide], removed: [] });
  }

  stroke(slide: string, stroke: Stroke): void {
    if (!this.running) return;
    this.batch(() => {
      const drawing = this.f.drawQuestion;
      if (drawing) this.answerInk = [...this.answerInk, stroke.pts];
      if (!drawing && this.circled(slide, stroke)) {
        this.options.board.submitInk();
        return;
      }
      this.send({ type: "drew", strokes: [stroke] });
      if (!drawing) this.options.board.submitInk();
    });
  }

  finishDrawing(): void {
    if (!this.running || !this.f.drawQuestion) return;
    this.batch(() => {
      const said = this.f.heard;
      if (!this.session?.answerDrawing(said, this.options.board.drawnArea() !== null)) return;
      this.options.board.submitInk();
      const area = this.options.board.drawnArea();
      this.personSaid(said === "" ? "Drew an answer" : said, "drawing", {
        ink: this.answerInk,
        ...(area ? { area } : {}),
      });
      this.answerInk = [];
      this.refresh();
    });
  }

  answer(text: string): void {
    if (!this.running) return;
    this.batch(() => {
      this.personSaid(text, "choice");
      this.send({ type: "submit", answer: text, grade: null });
    });
  }

  run(name: ControlName): void {
    if (!this.running || (this.f.low && isHelp(name))) return;
    this.batch(() => {
      this.clearChips();
      this.send(controlEvent(name));
    });
  }

  lane(action: LaneAction): void {
    if (!this.running) return;
    this.batch(() => {
      this.clearChips();
      this.send({ type: LANE_EVENTS[action] });
    });
  }

  tap(chip: ChipItem): void {
    if (this.f.low && chip.help) return;
    this.batch(() => {
      this.set({ chips: this.f.chips.filter((item) => item.id !== chip.id) });
      if (chip.action?.type === "send") {
        this.clearChips();
        if (chip.action.event.type === "continue") this.showMe();
        this.send(chip.action.event);
      } else if (chip.action?.type === "voice") {
        this.choose("voice");
      }
    });
  }

  act(action: NoticeAction): void {
    switch (action.type) {
      case "lane":
        this.lane(action.lane);
        break;
      case "chip":
        this.tap(action.chip);
        break;
      case "speak":
        this.choose("voice");
        break;
      case "upgrade":
        this.options.onUpgrade?.();
        break;
    }
  }

  choose(next: Words): void {
    if (!this.running) return;
    this.batch(() => {
      this.prefs.words = next;
      if (next === this.f.words) return;
      this.set({ words: next });
      if (next === "quiet") this.hush();
      this.send({ type: "set_words", pace: this.pace });
    });
  }

  setSpeed(value: number): void {
    this.batch(() => {
      const nearest = speeds().reduce<number | null>(
        (best, speed) => (best === null || Math.abs(speed - value) < Math.abs(best - value) ? speed : best),
        null,
      );
      const speed = nearest ?? 1;
      this.prefs.speed = speed;
      if (this.options.speaker) this.options.speaker.speed = speed;
      this.set({ speed });
      this.send({ type: "speed", speed });
    });
  }

  show(slide: string, area?: Area): void {
    this.batch(() => {
      this.setFollowing(false);
      this.slides?.pick(slide);
      const target = area ?? this.options.board.slideArea([slide]);
      if (target) this.camera.personMove(target, null);
      if (area) this.options.board.ring(area, RING_MS, false);
    });
  }

  setFollowing(on: boolean): void {
    this.batch(() => {
      this.options.board.following = on;
      if (on) this.slides?.follow();
    });
  }

  personMoved(pan: number, zoomRatio: number): void {
    if (!this.running || !this.options.board.following) return;
    if (this.camera.drops(pan, zoomRatio)) this.setFollowing(false);
  }

  cueClicked(): void {
    if (!this.running) return;
    this.batch(() => {
      this.setFollowing(true);
      this.camera.cueClicked();
    });
  }

  refit(): void {
    const slide = this.f.activeSlide;
    if (!this.running || !this.options.board.following || slide === null) return;
    this.camera.refit(slide);
  }

  talk(): void {
    if (!this.running || !this.canListen) return;
    this.batch(() => {
      this.send({ type: this.f.listening ? "send_heard" : "interrupt" });
    });
  }

  hear(settled: string, pending: string): void {
    if (!this.running) return;
    this.batch(() => {
      this.send({ type: "heard", settled, pending });
    });
  }

  dropHeard(): void {
    if (!this.running) return;
    this.batch(() => {
      this.send({ type: "drop_heard" });
    });
  }

  typing(on: boolean): void {
    if (!this.running) return;
    this.batch(() => {
      this.send({ type: "typing", on });
    });
  }

  mute(on: boolean): void {
    if (!this.running) return;
    this.batch(() => {
      this.send({ type: "mute", on });
    });
  }

  useEars(ears: Ears): void {
    this.options.ears = ears;
    if (!this.running || !this.f.listening) return;
    this.batch(() => {
      this.set({ listening: false });
      this.setMic(true);
    });
  }

  alwaysListen(on: boolean): void {
    if (!this.running) return;
    this.batch(() => {
      this.send({ type: "always_listen", on });
    });
  }

  composing(): void {
    if (!this.running) return;
    this.batch(() => {
      this.send({ type: "composing" });
    });
  }

  setCaptions(on: boolean): void {
    this.prefs.captions = on;
    this.batch(() => {
      this.set({ captions: on });
    });
  }

  key(name: LessonKey, editing: boolean): boolean {
    if (!this.running) return false;
    return this.batch(() => {
      switch (name) {
        case "escape":
        case "stop":
          if (!laneWorking(this.f.lane)) return false;
          this.lane("stop");
          return true;
        case "playPause":
          if (editing) return false;
          if (laneHeld(this.f.lane)) this.lane("continue");
          else this.run("pause");
          return true;
        case "talk":
          if (!this.canListen || laneHeld(this.f.lane)) return this.key("playPause", editing);
          if (editing) return false;
          this.talk();
          return true;
      }
    });
  }

  network(online: boolean): void {
    if (!this.running) return;
    this.batch(() => {
      if (online) {
        this.set({
          chips: this.f.chips.filter(
            (item) => !(item.kind.type === "engine" && item.kind.chip.chip === "offline"),
          ),
        });
      }
      this.send({ type: online ? "online" : "offline" });
    });
  }

  showMe(): void {
    this.batch(() => {
      this.setFollowing(true);
      this.camera.showMe(this.f.activeSlide);
    });
  }

  debugState(): Record<string, unknown> {
    const { f } = this;
    const shown = this.state.notice;
    return {
      running: this.running,
      lane: f.lane,
      working: this.state.working,
      notice: shown?.text ?? null,
      session: f.kind ?? "none",
      stage: f.stage,
      caption: f.caption,
      transcript: f.transcript
        .slice(-4)
        .map((line) => `${line.who === "person" ? "you" : "nomi"}: ${line.text}`),
      chips: f.chips.map((chip) => chip.text),
      xp: f.xp,
      mode: f.words,
      captions: f.captions,
      follow: this.state.following,
      frames: f.frames.map((frame) => frame.id),
      active: f.activeSlide,
      listening: f.listening,
      heard: f.heard,
      question: f.questionOpen,
      low: f.low,
      helpOff: shown?.disabled ?? false,
      options: f.options,
      drawQuestion: f.drawQuestion,
      drawn: f.drawn,
      speed: f.speed,
      touched: f.touched,
      canUndoTurn: f.canUndoTurn,
      timers: this.timers.pending,
      events: this.sent,
      attempts: this.attempts,
      cue: f.cue,
      held: this.camera.holding,
      unhandled: this.unhandled,
      onCanvas: this.slides?.intended ?? null,
      notes: this.notes,
    };
  }

  private get canListen(): boolean {
    const { ears, speaker } = this.options;
    return ears !== undefined || speaker?.kind === "tavus";
  }

  private reduced(): boolean {
    if (this.options.reduceMotion) return this.options.reduceMotion();
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  private get pace(): "speech" | "quiet" {
    return this.f.words === "voice" ? "speech" : "quiet";
  }

  private hostDeps(): LessonHostDeps {
    const { clock, transport, prompt, board, onFatal } = this.options;
    return {
      clock,
      transport,
      ...(prompt ? { prompt } : {}),
      ...(onFatal ? { onFatal } : {}),
      view: () => {
        const { x, y, w, h } = board.view();
        return { view: [x, y, w, h], focus: null };
      },
      ...(board.look ? { look: () => this.looked() } : {}),
      onEffect: (effect) => {
        this.batch(() => {
          this.handle(effect);
        });
      },
      onAction: (action) => {
        this.received(action);
      },
      onStep: (step) => {
        this.upcoming(step);
      },
      onBatch: () => {
        this.batch(() => {
          this.refresh();
        });
      },
    };
  }

  private upcoming(step: Step): void {
    const { event } = step;
    if (step.from !== "model" || (event.type !== "first_block" && event.type !== "block_done")) return;
    const say = (event["unit"] as { say?: unknown } | undefined)?.say;
    if (typeof say === "string") this.options.speaker?.prefetch?.(say);
  }

  private received(action: Action): void {
    const at = key(action.turn, action.mark);
    this.actions.set(at, action.json);
    const wait = this.options.pictures?.want(action.json);
    if (wait) this.pictureWaits.set(at, wait);
  }

  private tagTurn(turn: number): void {
    if (this.hintAsked) this.hinted.add(turn);
    if (stepOf(this.f.stage) === "wrap") this.wrapped.add(turn);
    this.hintAsked = false;
  }

  private send(event: Event): void {
    if (!this.session) return;
    if (event.type === "hint") this.hintAsked = true;
    this.sent = [...this.sent, JSON.stringify(event).slice(0, 60)].slice(-16);
    this.session.send(event);
  }

  private handle(effect: Effect): void {
    if (!this.session) return;
    switch (effect.type) {
      case "skipped": {
        const stages = effect["stages"] as string[];
        this.outcome?.skipped.push(...stages);
        const steps = stages.map(stepOf).filter((step) => step !== null);
        this.set({ skippedSteps: [...new Set([...this.f.skippedSteps, ...steps])] });
        break;
      }
      case "ended":
        this.ended(effect);
        break;
      case "narrate":
        this.narrate(effect["turn"] as number, effect["unit"] as number, effect["text"] as string);
        break;
      case "frame":
        this.camera.frame(effect["unit"] as number, effect["slides"] as string[]);
        break;
      case "camera":
        this.camera.cueFor(effect["slide"] as string);
        break;
      case "caption":
        this.set({
          caption: this.units.get(key(effect["turn"] as number, effect["unit"] as number)) ?? null,
        });
        break;
      case "transcript":
        this.fill(effect["turn"] as number, effect["said"] as string[], effect["cut"] as boolean);
        break;
      case "show_chip": {
        const chip = effect["chip"] as { chip: string };
        if (chip.chip !== "quiet_because") this.chip({ type: "engine", chip: effect["chip"] as Chip });
        break;
      }
      case "hush":
        this.hush();
        break;
      case "mic":
        this.set({ heard: effect["heard"] as string });
        this.setMic(effect["on"] as boolean);
        break;
      case "spoke":
        this.personSaid(effect["text"] as string, "voice");
        break;
      case "apply": {
        const turn = effect["turn"] as number;
        const mark = effect["mark"] as string;
        const slide = effect["slide"] as string;
        const afterMs = effect["after_ms"] as number;
        if (afterMs <= 0) {
          this.draw(turn, mark, slide);
          break;
        }
        this.timers.start(`mark/${String(turn)}/${mark}`, afterMs, () => {
          this.batch(() => {
            this.draw(turn, mark, slide);
          });
        });
        break;
      }
      case "finish_mark": {
        const turn = effect["turn"] as number;
        const mark = effect["mark"] as string;
        this.timers.stop(`mark/${String(turn)}/${mark}`);
        const pen = this.canvasMarks.get(key(turn, mark));
        if (pen) this.slides?.finish(pen.slide, pen.step);
        break;
      }
      case "remove_mark":
        this.timers.stop(`mark/${String(effect["turn"])}/${String(effect["mark"])}`);
        break;
      case "revert_turn":
        this.revert(effect["turn"] as number);
        break;
      case "emit_attempt":
        this.attempts++;
        break;
      case "award_xp": {
        const amount = effect["amount"] as number;
        this.set({ xp: this.f.xp + amount });
        this.chip({ type: "xp", amount });
        break;
      }
      case "mark_stopped": {
        const slide = effect["slide"] as string;
        this.set({
          frames: this.f.frames.map((frame) => (frame.id === slide ? { ...frame, stopped: true } : frame)),
        });
        break;
      }
      case "check_mode":
        this.options.board.dim(
          this.f.frames.map((frame) => frame.id).filter((id) => id !== this.f.activeSlide),
          effect["on"] as boolean,
        );
        break;
      case "undo_person":
        this.options.board.undoPerson();
        break;
      default:
        if (!IGNORED.has(effect.type)) this.unhandled[effect.type] = (this.unhandled[effect.type] ?? 0) + 1;
    }
  }

  private circled(slide: string, stroke: Stroke): boolean {
    const ring = loopOf(stroke.pts);
    if (!ring) return false;
    const { board } = this.options;
    const origin = board.slideArea([slide]);
    const report = this.slides?.reportOf(slide) ?? null;
    const found = circle(ring, report);
    const area = origin ? inWorld(origin, toSlot(viewOf(report), found.area)) : null;
    if (area) board.ring(area, RING_MS, found.hit === null);
    this.personSaid(found.question, "circle", area ? { area } : {});
    this.glanceAtBoard();
    this.send({ type: "circled", text: found.question, near: found.near });
    return true;
  }

  private glanceAtBoard(): void {
    const { board, clock } = this.options;
    if (!board.look) return;
    this.glance = {
      at: clock.now(),
      picture: Promise.resolve()
        .then(() => board.look?.() ?? null)
        .catch(() => null),
    };
  }

  private looked(): Promise<string | null> {
    const { board, clock } = this.options;
    const glance = this.glance;
    this.glance = null;
    if (glance && clock.now() - glance.at <= GLANCE_MS) return glance.picture;
    return board.look?.() ?? Promise.resolve(null);
  }

  private openSlides(): LessonSlides {
    return new LessonSlides(this.options.stage, {
      reduceMotion: () => this.reduced(),
      speed: () => this.f.speed,
      onFault: (note) => {
        this.notes = [...this.notes, note];
      },
      onReport: (slide, json) => {
        this.session?.slideReport(slide, json);
      },
      onPenEnded: () => {
        this.batch(() => {
          this.letGo();
        });
      },
      onPlaced: () => {
        this.batch(() => {
          this.holdFor();
        });
      },
    });
  }

  private draw(turn: number, mark: string, slide: string): void {
    const json = this.actions.get(key(turn, mark)) ?? "{}";
    const op = playOf(json);
    if (op) {
      this.canvasDraw(op, turn, mark);
      return;
    }
    this.notes = [...this.notes, `${mark}: the ${opName(json)} op for ${slide} is not drawn`];
  }

  private canvasDraw(op: PlayOp, turn: number, mark: string): void {
    const at = this.f.frames.findIndex((frame) => frame.id === op.slide);
    const known = this.f.frames[at];
    const frame: LessonFrame = known
      ? { ...known, title: op.title || known.title }
      : { id: op.slide, n: this.f.frames.length + 1, title: op.title, stopped: false };
    this.set({
      frames: known
        ? this.f.frames.map((item) => (item === known ? frame : item))
        : [...this.f.frames, frame],
      activeSlide: op.slide,
    });
    if (!known || frame.title !== known.title) this.options.board.placeSlide(frame.id, frame.n, frame.title);
    this.canvasMarks.set(key(turn, mark), { slide: op.slide, step: op.step });
    this.slides?.play(op, this.pictureWaits.get(key(turn, mark)));
    this.holdFor();
    if (!known && this.camera.follow(op.slide)) this.setFollowing(true);
  }

  private revert(turn: number): void {
    this.timers.stopWhere((name) => name.startsWith(`mark/${String(turn)}/`));
    const gone = new Set(
      this.f.frames.filter((frame) => frame.id.startsWith(`t${String(turn)}s`)).map((frame) => frame.id),
    );
    if (gone.size === 0) return;
    const frames = this.f.frames
      .filter((frame) => !gone.has(frame.id))
      .map((frame, at) => ({ ...frame, n: at + 1 }));
    for (const [name] of this.canvasMarks)
      if (name.startsWith(`${String(turn)}/`)) this.canvasMarks.delete(name);
    const active = this.f.activeSlide;
    const hidden = this.current?.turn === turn;
    if (hidden) this.current = null;
    this.set({
      frames,
      transcript: this.f.transcript.filter((line) => !line.id.startsWith(`t${String(turn)}-`)),
      caption: hidden ? null : this.f.caption,
      activeSlide: active !== null && gone.has(active) ? (frames.at(-1)?.id ?? null) : active,
    });
    this.dirty = true;
    this.options.board.removeSlides([...gone]);
    this.restoreSlides();
  }

  private restoreSlides(): void {
    const { slides, session } = this;
    if (!slides || !session) return;
    const kept = new Map<string, Slide>();
    for (const drawn of session.slides()) {
      const slide = slideOf(drawn["slide"]);
      if (slide) kept.set(drawn.id, slide);
    }
    slides.replace(kept);
    const last = this.f.frames.at(-1);
    if (slides.intended === null && last) slides.display(last.id);
  }

  private ended(effect: Effect): void {
    const how = effect["how"] as EndHow | "paused";
    if (how === "paused") return;
    this.set({ endedHow: how });
    const outcome = this.outcome;
    if (!outcome) return;
    this.outcome = null;
    this.options.onEnded?.({
      how,
      needsMoreTime: effect["needs_more_time"] as MoreTime[],
      skipNext: effect["skip_next"] as string[],
      skipped: outcome.skipped,
      xp: this.f.xp,
    });
  }

  private narrate(turn: number, unit: number, text: string): void {
    const before = this.current;
    if (before?.turn !== turn) this.tagTurn(turn);
    if (before && before.turn === turn && before.unit !== unit) this.endUnit(before);
    this.units.set(key(turn, unit), text);
    this.current = { turn, unit };
    if (!this.unitAt.has(key(turn, unit))) this.unitAt.set(key(turn, unit), this.options.clock.now());
    this.dirty = true;
    this.set({ caption: text, said: 0 });
    if (this.f.words !== "voice") return;
    const { speaker } = this.options;
    if (!speaker) {
      this.send({ type: "pacer_reached", unit, word: wordCount(text) });
      return;
    }
    const token = ++this.spoken;
    speaker.say(text, {
      word: (at, length) => {
        this.batch(() => {
          if (this.spoken !== token) return;
          this.set({ said: at + length });
          this.send({ type: "pacer_reached", unit, word: wordIndex(text, at) });
        });
      },
      done: () => {
        this.batch(() => {
          if (this.spoken !== token) return;
          this.spoken++;
          this.set({ said: text.length });
          this.endSpeech(unit, wordCount(text));
        });
      },
      cut: () => {
        if (this.spoken === token) this.spoken++;
      },
    });
  }

  private endSpeech(unit: number, total: number): void {
    if (!this.slides?.penOpen) {
      this.send({ type: "pacer_reached", unit, word: total });
      return;
    }
    this.holding = { unit, total };
    this.holdFor();
  }

  private holdFor(): void {
    if (!this.holding || !this.slides) return;
    const unplaced = this.slides.unplaced;
    this.timers.start("pen", unplaced ? PLACE_WAIT_MS : PEN_WAIT_MS, () => {
      this.batch(() => {
        if (unplaced) this.notes = [...this.notes, "the board did not place the drawing in time"];
        this.letGo();
      });
    });
  }

  private letGo(): void {
    this.timers.stop("pen");
    const held = this.holding;
    if (!held) return;
    this.holding = null;
    this.send({ type: "pacer_reached", unit: held.unit, word: held.total });
  }

  private hush(): void {
    this.spoken++;
    this.options.speaker?.stop();
    this.timers.stop("pen");
    this.holding = null;
  }

  private setMic(on: boolean): void {
    if (on === this.f.listening) return;
    this.set({ listening: on });
    const { ears, speaker } = this.options;
    if (!on) {
      ears?.stop();
      return;
    }
    if (!ears) {
      if (speaker?.kind !== "tavus") this.send({ type: "send_heard" });
      return;
    }
    const started = ears.start({
      words: (settled, pending) => {
        this.hear(settled, pending);
      },
      ended: () => {
        this.batch(() => {
          if (this.f.listening) this.send({ type: "send_heard" });
        });
      },
    });
    if (!started) this.send({ type: "send_heard" });
  }

  private endUnit(unit: { turn: number; unit: number }): void {
    const id = lineId(unit.turn, unit.unit - 1);
    const text = this.units.get(key(unit.turn, unit.unit));
    if (text === undefined || this.f.transcript.some((line) => line.id === id)) return;
    this.set({ transcript: [...this.f.transcript, this.nomiLine(unit.turn, unit.unit - 1, text)] });
  }

  private fill(turn: number, said: string[], cut: boolean): void {
    const prefix = `t${String(turn)}-`;
    const at = this.f.transcript.findIndex((line) => line.id.startsWith(prefix));
    const before = new Map(this.f.transcript.map((line) => [line.id, line]));
    const rest = this.f.transcript.filter((line) => !line.id.startsWith(prefix));
    const lines = said.map((text, index): LessonLine => {
      const id = lineId(turn, index);
      const old = before.get(id);
      return {
        ...(old ? { ...old, text } : this.nomiLine(turn, index, text)),
        ...(cut && index === said.length - 1 ? { cut: true } : {}),
      };
    });
    rest.splice(Math.min(at < 0 ? rest.length : at, rest.length), 0, ...lines);
    this.set({ transcript: rest });
  }

  private nomiLine(turn: number, index: number, text: string): LessonLine {
    const at = this.unitAt.get(key(turn, index + 1)) ?? this.options.clock.now();
    return { id: lineId(turn, index), who: "nomi", text, at, slide: this.f.activeSlide };
  }

  private personSaid(
    text: string,
    via: PersonVia,
    more: Pick<LessonLine, "thing" | "ask" | "area" | "ink"> = {},
  ): void {
    this.clearChips();
    this.personCount++;
    const line: LessonLine = {
      id: `p${String(this.personCount)}`,
      who: "person",
      text,
      at: this.options.clock.now(),
      slide: this.f.activeSlide,
      via,
      ...more,
    };
    this.set({ transcript: [...this.f.transcript, line] });
  }

  private note(text: string): void {
    this.noteCount++;
    const line: LessonLine = {
      id: `n${String(this.noteCount)}`,
      who: "note",
      text,
      at: this.options.clock.now(),
      slide: this.f.activeSlide,
    };
    this.set({ transcript: [...this.f.transcript, line] });
  }

  private chip(kind: ChipKind): void {
    const item = chipItem(++this.chipCount, kind);
    const xp = kind.type === "xp";
    this.set({
      chips: [
        ...this.f.chips.filter((old) => old.text !== item.text && !(old.kind.type === "xp" && xp)),
        item,
      ],
    });
    if (item.fades) {
      this.timers.start(`chip/${String(item.id)}`, xp ? CHIP_FADE_MS : NOTE_FADE_MS, () => {
        this.batch(() => {
          this.set({ chips: this.f.chips.filter((old) => old.id !== item.id) });
        });
      });
    }
  }

  private clearChips(): void {
    this.set({ chips: this.f.chips.filter((item) => item.fades) });
  }

  private refresh(): void {
    if (!this.session) return;
    const snap = readSnapshot(this.session.snapshot());
    const { open } = snap;
    const drawQuestion = snap.lane === "waiting" && open?.format === "draw";
    if (open && !this.asked.has(open.turn)) {
      this.asked.add(open.turn);
      this.dirty = true;
    }
    const failed = FAILED_NOTES[snap.lane];
    if (failed && snap.lane !== this.f.lane) this.note(failed);
    this.set({
      lane: snap.lane,
      stage: snap.stage,
      questionOpen: open !== null,
      canUndoTurn: snap.canUndoTurn,
      touched: snap.touched,
      options: snap.lane === "waiting" ? (open?.options ?? []) : [],
      drawQuestion,
      drawn: drawQuestion && this.options.board.drawnArea() !== null,
      low: snap.low,
    });
  }

  private set(patch: Partial<Base>): void {
    const changed = (Object.keys(patch) as (keyof Base)[]).some((name) => !same(this.f[name], patch[name]));
    if (!changed) return;
    this.f = { ...this.f, ...patch };
    this.dirty = true;
  }

  private batch<T>(run: () => T): T {
    this.depth++;
    try {
      return run();
    } finally {
      if (--this.depth === 0) this.flush();
    }
  }

  private flush(): void {
    const following = this.options.board.following;
    if (!this.dirty && following === this.state.following) return;
    this.dirty = false;
    this.state = this.build();
    for (const listener of [...this.listeners]) listener();
  }

  private chat(): { visible: LessonLine[]; live: LessonLine | null } {
    const { current, f } = this;
    const tags = { asked: this.asked, hinted: this.hinted, wrapped: this.wrapped };
    if (f.caption === null || !current)
      return { visible: chatLines(f.transcript, f.frames, tags), live: null };
    const id = lineId(current.turn, current.unit - 1);
    const now = this.nomiLine(current.turn, current.unit - 1, f.caption);
    const lines = chatLines([...f.transcript.filter((line) => line.id !== id), now], f.frames, tags);
    return { visible: lines.slice(0, -1), live: lines.at(-1) ?? null };
  }

  private build(): LessonUi {
    const { f } = this;
    const chat = this.chat();
    return {
      ...f,
      running: f.kind !== null,
      step: stepOf(f.stage),
      working: laneWorking(f.lane),
      playing: lanePlaying(f.lane),
      captionShown: f.caption !== null && (f.words === "quiet" || f.captions),
      notice: notice(f.lane, f.chips, null, f.low),
      canListen: this.canListen,
      composerPrompt: f.listening ? "Listening… or type" : "Answer, or ask anything",
      following: this.options.board.following,
      visibleTranscript: chat.visible,
      liveLine: chat.live,
    };
  }
}
