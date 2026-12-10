import type { Event, Snapshot } from "../types";

export type Words = "quiet" | "voice";

export type QuietWhy = "muted" | "in_call" | "public_route";

export type LessonLane =
  | "off"
  | "ready"
  | "thinking"
  | "writing"
  | "waiting"
  | "checking"
  | "paused"
  | "stopped"
  | "failed_offline"
  | "failed_limit"
  | "failed_model";

export type LessonKind = "free" | "lesson" | "lecture" | "interview" | "brainstorm";

export type LaneAction = "stop" | "undo_turn" | "retry" | "continue";

export type Chip =
  | { chip: "nudge" }
  | { chip: "pick_up_at"; frame: number }
  | { chip: "still_there" }
  | { chip: "predict" }
  | { chip: "one_minute_left" }
  | { chip: "next_stage" }
  | { chip: "time_up" }
  | { chip: "retry_from_here"; slide: string | null }
  | { chip: "offline" }
  | { chip: "limit" }
  | { chip: "moved_to_new_slide" }
  | { chip: "fix_dropped" }
  | { chip: "preview_ready" }
  | { chip: "quiet_because"; why: QuietWhy }
  | { chip: "voice_offer" }
  | { chip: "check_this_step" };

export type ChipKind =
  | { type: "engine"; chip: Chip }
  | { type: "xp"; amount: number }
  | { type: "circle_missed" }
  | { type: "back"; label: string };

export type ChipAction = { type: "send"; event: Event } | { type: "voice" };

export interface ChipItem {
  id: number;
  kind: ChipKind;
  text: string;
  button: string | null;
  action: ChipAction | null;
  fades: boolean;
  showsAsNotice: boolean;
  help: boolean;
}

export type NoticeAction =
  | { type: "lane"; lane: LaneAction }
  | { type: "chip"; chip: ChipItem }
  | { type: "speak" }
  | { type: "upgrade" };

export interface Notice {
  text: string;
  button: string | null;
  action: NoticeAction | null;
  disabled: boolean;
}

export const CONTROL_NAMES = [
  "skip",
  "know",
  "simpler",
  "deeper",
  "repeat",
  "stuck",
  "pause",
  "resume",
  "end",
  "hint",
  "answer",
  "no-idea",
  "example",
] as const;

export type ControlName = (typeof CONTROL_NAMES)[number];

const CONTROL_EVENTS: Record<ControlName, string> = {
  skip: "skip",
  know: "know_this",
  simpler: "simpler",
  deeper: "deeper",
  repeat: "repeat",
  stuck: "stuck",
  pause: "pause",
  resume: "resume",
  end: "end",
  hint: "hint",
  answer: "show_answer",
  "no-idea": "no_idea",
  example: "example_first",
};

const HELP: ControlName[] = ["hint", "answer", "stuck", "simpler", "deeper", "repeat", "example"];

export const controlEvent = (name: ControlName): Event => ({ type: CONTROL_EVENTS[name] });

export const isHelp = (name: ControlName): boolean => HELP.includes(name);

export const LANE_EVENTS: Record<LaneAction, string> = {
  stop: "stop",
  undo_turn: "undo_nomi_turn",
  retry: "retry",
  continue: "continue",
};

const PLAYING: LessonLane[] = ["ready", "thinking", "writing", "waiting", "checking"];

const WORKING: LessonLane[] = ["thinking", "writing", "checking"];

export const lanePlaying = (lane: LessonLane): boolean => PLAYING.includes(lane);

export const laneWorking = (lane: LessonLane): boolean => WORKING.includes(lane);

export const laneHeld = (lane: LessonLane): boolean => lane === "paused" || lane === "stopped";

export type LessonStep = "warmup" | "prime" | "learn" | "teach" | "practice" | "check" | "wrap";

const STEPS: string[] = ["warmup", "prime", "learn", "teach", "practice", "check", "wrap"];

export const stepOf = (stage: string): LessonStep | null => {
  const name = stage === "try_first" || stage === "learn_first" ? "learn" : stage;
  return STEPS.includes(name) ? (name as LessonStep) : null;
};

export const chipText = (chip: Chip): string => {
  switch (chip.chip) {
    case "nudge":
      return "Want a hint?";
    case "pick_up_at":
      return `Pick up at slide ${String(chip.frame)}`;
    case "still_there":
      return "Still there?";
    case "predict":
      return "Make a guess";
    case "one_minute_left":
      return "One minute left";
    case "next_stage":
      return "Next stage";
    case "time_up":
      return "Time is up";
    case "retry_from_here":
      return "Nomi stopped here.";
    case "offline":
      return "Offline. Your board still works.";
    case "limit":
      return "You used today's lessons.";
    case "moved_to_new_slide":
      return "Moved to a new slide";
    case "fix_dropped":
      return "The slide is gone, so Nomi dropped the fix";
    case "preview_ready":
      return "Preview ready";
    case "quiet_because":
      return {
        muted: "Quiet: Nomi's sound is off.",
        in_call: "Quiet: you seem to be in a call.",
        public_route: "Quiet: sound moved to the speakers.",
      }[chip.why];
    case "voice_offer":
      return "Headphones on. Listen?";
    case "check_this_step":
      return "Check this step";
  }
};

const chipButton = (chip: Chip): string | null => {
  switch (chip.chip) {
    case "nudge":
      return "Hint";
    case "pick_up_at":
    case "still_there":
      return "Continue";
    case "retry_from_here":
      return "Try again";
    case "preview_ready":
      return "Accept";
    case "voice_offer":
      return "Listen";
    case "next_stage":
    case "time_up":
      return "Next";
    default:
      return null;
  }
};

const chipAction = (chip: Chip): ChipAction | null => {
  switch (chip.chip) {
    case "next_stage":
    case "time_up":
      return { type: "send", event: { type: "next" } };
    case "nudge":
      return { type: "send", event: { type: "hint" } };
    case "pick_up_at":
      return { type: "send", event: { type: "continue" } };
    case "still_there":
      return { type: "send", event: { type: "resume" } };
    case "retry_from_here":
      return { type: "send", event: { type: "retry" } };
    case "preview_ready":
      return { type: "send", event: { type: "accept_preview" } };
    case "voice_offer":
      return { type: "voice" };
    default:
      return null;
  }
};

export const chipItem = (id: number, kind: ChipKind): ChipItem => {
  if (kind.type === "back") {
    return {
      id,
      kind,
      text: "Side sketch",
      button: kind.label,
      action: { type: "send", event: { type: "back" } },
      fades: false,
      showsAsNotice: true,
      help: false,
    };
  }
  const engine = kind.type === "engine" ? kind.chip : null;
  return {
    id,
    kind,
    text:
      kind.type === "xp"
        ? `+${String(kind.amount)} XP`
        : engine
          ? chipText(engine)
          : "I can't tell what you circled. Circle one thing or type it.",
    button: engine ? chipButton(engine) : null,
    action: engine ? chipAction(engine) : null,
    fades: kind.type !== "engine",
    showsAsNotice: kind.type !== "xp",
    help: engine?.chip === "nudge",
  };
};

const lane_ = (lane: LaneAction): NoticeAction => ({ type: "lane", lane });

export const notice = (
  lane: LessonLane,
  chips: ChipItem[],
  quiet: QuietWhy | null,
  low: boolean,
): Notice | null => {
  switch (lane) {
    case "failed_model":
      return { text: "Nomi could not answer.", button: "Try again", action: lane_("retry"), disabled: false };
    case "failed_offline":
      return { text: "Offline. Your board still works.", button: null, action: null, disabled: false };
    case "failed_limit":
      return {
        text: chipText({ chip: "limit" }),
        button: "Upgrade",
        action: { type: "upgrade" },
        disabled: false,
      };
    case "paused":
      return { text: "Paused.", button: "Continue", action: lane_("continue"), disabled: false };
    case "stopped":
      return { text: "Nomi stopped.", button: "Continue", action: lane_("continue"), disabled: false };
    default:
      break;
  }
  const chip = chips.findLast((item) => item.showsAsNotice);
  if (chip) {
    return {
      text: chip.text,
      button: chip.button,
      action: chip.action ? { type: "chip", chip } : null,
      disabled: low && chip.help,
    };
  }
  return quiet
    ? {
        text: chipText({ chip: "quiet_because", why: quiet }),
        button: "Speak",
        action: { type: "speak" },
        disabled: false,
      }
    : null;
};

export interface Open {
  item: string;
  format: string;
  turn: number;
  options: string[] | null;
}

export interface SideView {
  n: number;
  from: string | null;
  page: boolean;
}

export interface SnapView {
  lane: LessonLane;
  stage: string;
  side: SideView | null;
  open: Open | null;
  canUndoTurn: boolean;
  touched: string[];
  low: boolean;
}

const LANES: LessonLane[] = ["ready", "thinking", "writing", "waiting", "checking", "paused", "stopped"];

const laneOf = (lane: string, why: unknown): LessonLane => {
  if (lane === "failed")
    return why === "offline" ? "failed_offline" : why === "limit" ? "failed_limit" : "failed_model";
  return LANES.find((name) => name === lane) ?? "off";
};

export const readSnapshot = (raw: Snapshot): SnapView => {
  const session = raw.session as { stage?: string; phase?: string; kind: string };
  const open = raw["open"] as {
    item: string;
    format: string;
    turn: number;
    options?: string[] | null;
  } | null;
  const side = raw["side"] as { n: number; from: string | null; page: boolean } | null | undefined;
  return {
    lane: laneOf(raw.lane.lane, raw.lane["why"]),
    stage: session.stage ?? session.phase ?? session.kind,
    side: side ? { n: side.n, from: side.from, page: side.page } : null,
    open: open && { item: open.item, format: open.format, turn: open.turn, options: open.options ?? null },
    canUndoTurn: raw["turn"] != null || raw["last_turn"] != null,
    touched: (raw["touched"] as string[] | undefined) ?? [],
    low: raw["low"] != null,
  };
};

export type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const memoryStore = (): KeyValue => {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
};

const WORDS_KEY = "lessonWords.shared";
const CAPTIONS_KEY = "lessonCaptionsOff";
const SPEED_KEY = "lessonSpeed";

export class LessonPrefs {
  constructor(private readonly store: KeyValue) {}

  get words(): Words {
    return this.store.getItem(WORDS_KEY) === "quiet" ? "quiet" : "voice";
  }

  set words(value: Words) {
    this.store.setItem(WORDS_KEY, value);
  }

  get captions(): boolean {
    return this.store.getItem(CAPTIONS_KEY) !== "1";
  }

  set captions(on: boolean) {
    if (on) this.store.removeItem(CAPTIONS_KEY);
    else this.store.setItem(CAPTIONS_KEY, "1");
  }

  get speed(): number {
    const value = Number(this.store.getItem(SPEED_KEY));
    return Number.isFinite(value) && value > 0 ? value : 1;
  }

  set speed(value: number) {
    this.store.setItem(SPEED_KEY, String(value));
  }
}

export type LessonKey = "escape" | "stop" | "playPause" | "talk";

export type EndHow = "wrap" | "ended_early";

export interface MoreTime {
  concept: string;
  minutes: number;
}
