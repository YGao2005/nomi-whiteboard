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
  raised?: () => void;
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
export const RAISED_HAND =
  /\b(?:hands?|arms?)\b[^.]*\b(?:rais(?:e|es|ed|ing)|up|lifted|waving)\b|\brais(?:e|es|ed|ing)\b[^.]*\b(?:hands?|arms?)\b/i;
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
  if (notice.modality === "camera" && RAISED_HAND.test(notice.text)) return "Saw your hand up";
  return null;
};

export const PAUSED_PHRASE = "You paused on the question";

export class NoticeLane {
  private readonly kept: Notice[] = [];
  private readonly lastAccepted = new Map<string, number>();
  private readonly listeners = new Set<(notice: Notice) => void>();
  private readonly off: () => void;
  private faceSpeaking = false;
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
    this.accept(event.name, tool.modality, text);
  }

  private accept(name: string, modality: Modality, text: string): void {
    const at = this.now();
    const penned = modality === "board" && at - this.lastPen <= (this.options.penMs ?? PEN_MS);
    if (modality === "board" && !penned) return;
    const hand = modality === "camera" && RAISED_HAND.test(text);
    const slot = hand ? `${name}:hand` : name;
    const before = this.lastAccepted.get(slot);
    if (before !== undefined && at - before < (this.options.windowMs ?? WINDOW_MS)) return;
    this.lastAccepted.set(slot, at);
    const notice: Notice = { tool: name, modality, text, at, priority: penned };
    this.kept.push(notice);
    if (this.kept.length > KEPT) this.kept.shift();
    for (const fn of [...this.listeners]) fn(notice);
    if (penned) this.options.markSeen(text);
    if (!hand) return;
    if (this.options.raised) this.options.raised();
    else if (this.faceSpeaking) this.options.interrupt();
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
