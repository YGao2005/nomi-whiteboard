import type { DockEvents, DockNotice, DockState } from "./lesson-dock";
import type { LessonStatus } from "./status";

export type LaneLike =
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

export interface LessonUiLike {
  running: boolean;
  lane: LaneLike;
  caption: string | null;
  said: number;
  words: "voice" | "quiet";
  captionShown: boolean;
  questionOpen: boolean;
  options: readonly string[];
  drawQuestion: boolean;
  drawn: boolean;
  heard: string;
  low: boolean;
  listening: boolean;
  following?: boolean;
  notice: { text: string; button: string | null; disabled: boolean; action: unknown } | null;
}

export interface LessonControllerLike {
  state: LessonUiLike;
  subscribe: (listener: () => void) => () => void;
  submit: (text: string) => void;
  answer: (text: string) => void;
  run: (name: "hint" | "stuck") => void;
  finishDrawing: () => void;
  dropHeard: () => void;
  act: (action: never) => void;
  typing?: (on: boolean) => void;
  composing?: () => void;
  key?: (key: string, editing: boolean) => boolean;
}

export interface EarsFlags {
  hears: boolean;
  muted: boolean;
  speaking: boolean;
}

export const statusOf = (lane: LaneLike, flags: EarsFlags, listening: boolean): LessonStatus => {
  switch (lane) {
    case "thinking":
    case "checking":
      return "thinking";
    case "writing":
      return flags.speaking ? "talking" : "drawing";
    case "paused":
    case "stopped":
      return "paused";
    case "off":
    case "failed_offline":
    case "failed_limit":
    case "failed_model":
      return "none";
    case "waiting":
    case "ready":
      break;
  }
  if (flags.muted) return "muted";
  if (listening) return "listening";
  return flags.hears ? "waiting" : "yourTurn";
};

export interface Asked {
  question: string | null;
  hinted: boolean;
}

export const withHint = (state: DockState, asked: Asked): DockState => {
  const { question } = asked;
  if (!state.questionOpen || !asked.hinted || question === null || state.caption === question) return state;
  return { ...state, caption: question, said: question.length, captionShown: true, hint: state.caption };
};

const isHintAction = (action: unknown): boolean =>
  (action as { chip?: { action?: { event?: { type?: unknown } } | null } } | null)?.chip?.action?.event
    ?.type === "hint";

export const dockStateOf = (ui: LessonUiLike, flags: EarsFlags, karaoke = true): DockState => {
  const notice: DockNotice | null = ui.notice
    ? {
        text: ui.notice.text,
        button: ui.notice.button,
        disabled: ui.notice.disabled,
        fault: ui.lane === "failed_offline" ? "offline" : ui.lane.startsWith("failed_") ? "error" : null,
        hint: isHintAction(ui.notice.action),
      }
    : null;
  return {
    running: ui.running,
    caption: ui.caption,
    said: ui.said,
    words: karaoke ? ui.words : "quiet",
    captionShown: ui.captionShown,
    questionOpen: ui.questionOpen,
    options: ui.options,
    drawQuestion: ui.drawQuestion,
    drawn: ui.drawn,
    heard: ui.heard,
    hint: null,
    notice,
    status: statusOf(ui.lane, flags, ui.listening),
    hears: flags.hears,
    muted: flags.muted,
    low: ui.low,
    away: ui.following === false,
  };
};

export interface BindOptions {
  controller: LessonControllerLike;
  setDock: (state: DockState) => void;
  hears?: boolean;
  speaking?: () => boolean;
  listening?: () => boolean;
  karaoke?: boolean;
  onMute?: (on: boolean) => void;
  onDraw?: () => void;
  onFocusBoard?: () => void;
  onCatchUp?: () => void;
}

export interface Binding {
  events: DockEvents;
  refresh: () => void;
  setMuted: (on: boolean) => void;
  destroy: () => void;
}

export const bindLessonUi = ({
  controller,
  setDock,
  hears = true,
  speaking = () => false,
  listening,
  karaoke = true,
  onMute,
  onDraw,
  onFocusBoard,
  onCatchUp,
}: BindOptions): Binding => {
  let muted = false;
  const asked: Asked = { question: null, hinted: false };
  const refresh = () => {
    const ui =
      listening && !controller.state.listening
        ? { ...controller.state, listening: listening() }
        : controller.state;
    if (!ui.questionOpen) {
      asked.question = null;
      asked.hinted = false;
    } else if (!asked.hinted) {
      asked.question = ui.caption;
    }
    setDock(withHint(dockStateOf(ui, { hears, muted, speaking: speaking() }, karaoke), asked));
  };
  const events: DockEvents = {
    onSubmit: (text) => {
      controller.submit(text);
    },
    onAnswer: (option) => {
      controller.answer(option);
    },
    onHint: () => {
      asked.hinted = true;
      controller.run("hint");
    },
    onMute: (on) => {
      muted = on;
      onMute?.(on);
      refresh();
    },
    onDropHeard: () => {
      controller.dropHeard();
    },
    onDraw: () => {
      onDraw?.();
    },
    onDone: () => {
      controller.finishDrawing();
    },
    onNotice: () => {
      const action = controller.state.notice?.action;
      if (isHintAction(action)) asked.hinted = true;
      if (action !== undefined && action !== null) controller.act(action as never);
    },
    onTyping: (on) => {
      controller.typing?.(on);
      if (on) controller.composing?.();
    },
    onFocusBoard: () => {
      onFocusBoard?.();
    },
    onCatchUp: () => {
      onCatchUp?.();
    },
    onLost: () => {
      controller.run("stuck");
    },
  };
  const stop = controller.subscribe(refresh);
  refresh();
  return {
    events,
    refresh,
    setMuted: (on) => {
      muted = on;
      refresh();
    },
    destroy: stop,
  };
};
