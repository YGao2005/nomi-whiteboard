import type { TavusEvent } from "./events";

export type Modality = "camera" | "voice" | "board";

export interface Notice {
  tool: string;
  modality: Modality;
  text: string;
  at: number;
  priority: boolean;
}

export interface NoticeCall {
  subscribe(fn: (event: TavusEvent) => void): () => void;
}

export interface NoticeOptions {
  interrupt: () => void;
  raised?: (speaking: boolean) => void;
  stuck: () => void;
  markSeen: (text: string) => void;
  question: () => string;
  camera?: () => boolean;
  now?: () => number;
  windowMs?: number;
  penMs?: number;
  stuckAfterMs?: number;
}

const TOOLS: Record<string, { modality: Modality; field: string }> = {
  nomi_learner_cue: { modality: "camera", field: "cue" },
  nomi_voice_cue: { modality: "voice", field: "cue" },
  nomi_board_cue: { modality: "board", field: "change" },
};

const WINDOW_MS = 10_000;
const PEN_MS = 8_000;
const STUCK_AFTER_MS = 6_000;
const EXPIRE_MS = 60_000;
const KEPT = 5;
const SHOWN = 3;
const TEXT_MOST = 140;
const HAND_RAISED =
  /\brais(?:e|es|ed|ing)\b[^.]{0,40}\b(?:hands?|arms?)\b|\b(?:hands?|arms?)\b[^.]{0,20}\b(?:rais(?:e|es|ed|ing)|in the air)\b|\bhands?\s+up\b/i;
const HAND_NOT =
  /\b(?:lower\w*|drop\w*|down)\b|\bfrom\s+(?:being\s+)?(?:raised|up)\b|\b(?:to|near|on|at|against|covering|touching)\s+(?:their|his|her|the)?\s*(?:face|chin|mouth|head|cheek|forehead|nose|eyes?|ears?|temples?)\b|\bwav\w*|\bstretch\w*/i;
const HAND_CUES = 2;
const HAND_WITHIN_MS = 8_000;
const HAND_COOLDOWN_MS = 30_000;
export const RAISED_PHRASE = "You raised your hand";

export const isRaisedHand = (text: string): boolean => HAND_RAISED.test(text) && !HAND_NOT.test(text);
const HESITATION = /hesitat|trail|pause|unsure|uncertain/i;

const FILLERS = /\b(?:u+m+|u+h+|h+m+|e+r+m*|a+h+|i think)\b/g;

const answered = (text: string): boolean =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(FILLERS, " ")
    .trim() !== "";

const parsed = (args: string): unknown => {
  let value: unknown = args;
  for (let depth = 0; depth < 2 && typeof value === "string"; depth++) {
    try {
      value = JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
};

export const cueText = (args: string, field: string): string => {
  const value = parsed(args);
  const raw =
    typeof value === "string"
      ? value
      : typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)[field]
        : "";
  return typeof raw === "string" ? raw.trim().slice(0, TEXT_MOST).trim() : "";
};

export const observed = (notice: Notice): string | null => {
  if (notice.modality === "board") return "Saw your mark on the board";
  return null;
};

export const PAUSED_PHRASE = "You paused on the question";

export class NoticeLane {
  private readonly kept: Notice[] = [];
  private readonly lastAccepted = new Map<string, number>();
  private readonly listeners = new Set<(notice: Notice) => void>();
  private readonly off: () => void;
  private faceSpeaking = false;
  private learnerSpeaking = false;
  private handCues: number[] = [];
  private lastRaise = Number.NEGATIVE_INFINITY;
  private lastPen = Number.NEGATIVE_INFINITY;
  private lastActivity: number;
  private stuckFor = "";

  constructor(
    call: NoticeCall,
    private readonly options: NoticeOptions,
  ) {
    this.lastActivity = this.now();
    this.off = call.subscribe((event) => {
      this.receive(event);
    });
  }

  dispose(): void {
    this.off();
    this.listeners.clear();
  }

  onNotice(fn: (notice: Notice) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  penStroke(): void {
    this.lastPen = this.now();
    this.lastActivity = this.lastPen;
  }

  lines(at: number = this.now()): string[] {
    return this.kept
      .filter((notice) => at - notice.at <= EXPIRE_MS)
      .sort((a, b) => Number(b.priority) - Number(a.priority) || b.at - a.at)
      .slice(0, SHOWN)
      .map(
        (notice) =>
          `noticed: ${notice.modality}: ${notice.text} (${Math.max(0, Math.round((at - notice.at) / 1000)).toString()} s ago)`,
      );
  }

  private now(): number {
    return (this.options.now ?? (() => performance.now()))();
  }

  private receive(event: TavusEvent): void {
    if (event.kind === "pal_speaking") {
      this.faceSpeaking = event.on;
      if (!event.on) this.lastActivity = this.now();
      return;
    }
    if (event.kind === "user_speaking") {
      this.learnerSpeaking = event.on;
      if (event.on) this.handCues = [];
      return;
    }
    if (event.kind === "utterance" && event.role === "user") {
      if (answered(event.text)) this.lastActivity = this.now();
      return;
    }
    if (event.kind !== "perception") return;
    const tool = TOOLS[event.name];
    if (!tool) return;
    const text = cueText(event.args, tool.field);
    if (text === "") return;
    if (tool.modality === "camera" && !(this.options.camera?.() ?? true)) return;
    if (tool.modality === "voice") this.hesitating(text);
    if (tool.modality === "camera" && isRaisedHand(text)) this.handCue();
    this.accept(event.name, tool.modality, text);
  }

  private handCue(): void {
    const at = this.now();
    if (this.learnerSpeaking || at - this.lastRaise < HAND_COOLDOWN_MS) return;
    this.handCues = [...this.handCues.filter((t) => at - t <= HAND_WITHIN_MS), at];
    if (this.handCues.length < HAND_CUES) return;
    this.handCues = [];
    this.lastRaise = at;
    if (this.options.raised) this.options.raised(this.faceSpeaking);
    else if (this.faceSpeaking) this.options.interrupt();
  }

  private accept(name: string, modality: Modality, text: string): void {
    const at = this.now();
    const penned = modality === "board" && at - this.lastPen <= (this.options.penMs ?? PEN_MS);
    if (modality === "board" && !penned) return;
    const before = this.lastAccepted.get(name);
    if (before !== undefined && at - before < (this.options.windowMs ?? WINDOW_MS)) return;
    this.lastAccepted.set(name, at);
    const notice: Notice = { tool: name, modality, text, at, priority: penned };
    this.kept.push(notice);
    if (this.kept.length > KEPT) this.kept.shift();
    for (const fn of [...this.listeners]) fn(notice);
    if (penned) this.options.markSeen(text);
  }

  private hesitating(text: string): void {
    if (!HESITATION.test(text) || this.faceSpeaking) return;
    const question = this.options.question();
    if (question === "" || question === this.stuckFor) return;
    if (this.now() - this.lastActivity < (this.options.stuckAfterMs ?? STUCK_AFTER_MS)) return;
    this.stuckFor = question;
    this.options.stuck();
  }
}
