import "./dock.css";
import { el } from "../dom";
import { icon } from "../icons";
import { createComposer, type Composer } from "../panel/composer";
import { createTipLayer, watchTips } from "./coach-tip";
import { createStatusPill, type StatusPill } from "./status-pill";
import type { LessonStatus } from "./status";
import { createTimeline, type Timeline, type TimelineEvents } from "./timeline";
import type { TipName, Tips } from "./tips";

export interface DockNotice {
  text: string;
  button: string | null;
  disabled: boolean;
}

export interface DockState {
  running: boolean;
  caption: string | null;
  said: number;
  words: "voice" | "quiet";
  captionShown: boolean;
  questionOpen: boolean;
  options: readonly string[];
  drawQuestion: boolean;
  drawn: boolean;
  heard: string;
  notice: DockNotice | null;
  status: LessonStatus;
  hears: boolean;
  muted?: boolean;
  low: boolean;
  penOn?: boolean;
}

const isMuted = (state: DockState): boolean => state.muted ?? state.status === "muted";

export const IDLE_DOCK: DockState = {
  running: false,
  caption: null,
  said: 0,
  words: "voice",
  captionShown: false,
  questionOpen: false,
  options: [],
  drawQuestion: false,
  drawn: false,
  heard: "",
  notice: null,
  status: "none",
  hears: true,
  low: false,
};

export interface DockEvents {
  onSubmit: (text: string) => void;
  onAnswer: (option: string) => void;
  onHint: () => void;
  onMute: (on: boolean) => void;
  onTranscript: () => void;
  onDropHeard: () => void;
  onDraw: () => void;
  onDone: () => void;
  onNotice: () => void;
  onTyping: (on: boolean) => void;
  onFocusBoard: () => void;
}

export interface LessonDockProps extends DockEvents {
  tips: Tips;
  timeline?: Partial<TimelineEvents>;
}

export interface LessonDock {
  element: HTMLElement;
  slots: { timeline: HTMLElement };
  composer: Composer;
  timeline: Timeline;
  set: (state: Partial<DockState>) => void;
  state: () => DockState;
  focusChat: () => void;
  seeTip: (name: TipName) => void;
  destroy: () => void;
}

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA");

export const createLessonDock = ({
  tips,
  timeline: timelineEvents = {},
  ...events
}: LessonDockProps): LessonDock => {
  let state: DockState = IDLE_DOCK;

  const caption = el("p", { class: "nomi-dock-caption", attrs: { "aria-live": "off" } });
  const chips = el("div", {
    class: "nomi-dock-chips",
    attrs: { role: "group", "aria-label": "Answers to pick" },
  });
  const heardText = el("span", { class: "nomi-dock-heard-text" });
  const heard = el(
    "div",
    { class: "nomi-dock-heard" },
    heardText,
    el(
      "button",
      {
        class: "nomi-icon-button",
        attrs: { type: "button", "aria-label": "Drop what you said", title: "Drop what you said" },
        on: {
          click: () => {
            events.onDropHeard();
          },
        },
      },
      icon("close"),
    ),
  );
  const noticeText = el("span", { class: "nomi-dock-notice-text" });
  const noticeButton = el("button", {
    class: "nomi-ghost nomi-control",
    attrs: { type: "button" },
    on: {
      click: () => {
        events.onNotice();
      },
    },
  });
  const notice = el(
    "div",
    { class: "nomi-dock-notice", attrs: { role: "status" } },
    noticeText,
    noticeButton,
  );

  let typing = false;
  const setTyping = (on: boolean) => {
    if (on === typing) return;
    typing = on;
    events.onTyping(on);
  };
  const composer = createComposer({
    placeholder: "Answer, or ask anything",
    variant: "dock",
    maxLines: 3,
    onSend: (text) => {
      setTyping(false);
      watcher.dismiss();
      composer.input.blur();
      events.onSubmit(text);
    },
    onEscape: () => {
      composer.input.blur();
      events.onFocusBoard();
    },
  });
  composer.element.setAttribute("aria-label", "Message to Nomi");
  const syncTyping = () => {
    setTyping(document.activeElement === composer.input && composer.value() !== "");
  };
  composer.input.addEventListener("input", syncTyping);
  composer.input.addEventListener("focus", () => {
    tips.see("chat");
    syncTyping();
  });
  composer.input.addEventListener("blur", syncTyping);

  const status: StatusPill = createStatusPill({
    onMute: (on) => {
      tips.see("listening");
      events.onMute(on);
    },
  });
  const ears = el("div", { class: "nomi-dock-ears" }, status.element);

  const draw = el(
    "button",
    {
      class: "nomi-ghost nomi-control nomi-dock-draw",
      attrs: { type: "button", "aria-label": "Draw your answer", title: "Draw your answer" },
      on: {
        click: () => {
          events.onDraw();
        },
      },
    },
    icon("edit", { size: "s" }),
    el("span", { text: "Draw" }),
    el("kbd", { class: "nomi-inline-key", text: "P" }),
  );
  const done = el("button", {
    class: "nomi-primary-button nomi-control",
    text: "Done",
    attrs: { type: "button", "aria-label": "Send your drawing" },
    on: {
      click: () => {
        events.onDone();
      },
    },
  });
  const hint = el(
    "button",
    {
      class: "nomi-icon-button nomi-dock-hint",
      attrs: { type: "button", "aria-label": "Get a hint", title: "Get a hint" },
      on: {
        click: () => {
          tips.see("hint");
          events.onHint();
        },
      },
    },
    icon("hint", { size: "s" }),
  );
  const transcript = el(
    "button",
    {
      class: "nomi-secondary-button nomi-control nomi-dock-transcript",
      attrs: { type: "button", "aria-label": "Transcript", title: "Open the transcript" },
      on: {
        click: () => {
          tips.see("transcript");
          events.onTranscript();
        },
      },
    },
    icon("chat", { size: "s" }),
    el("span", { text: "Transcript" }),
  );
  const questionControls = el("div", { class: "nomi-dock-question" }, draw, done, hint);
  const controls = el(
    "div",
    { class: "nomi-dock-controls" },
    ears,
    el("span", { class: "nomi-dock-spacer" }),
    questionControls,
    transcript,
  );
  const timelineSlot = el("div", { class: "nomi-dock-timeline" });
  const none = () => undefined;
  const timeline = createTimeline({
    onPlayPause: none,
    onBack: none,
    onForward: none,
    onScrub: none,
    onRelease: none,
    onGoLive: none,
    onSpeed: none,
    onPeek: none,
    ...timelineEvents,
  });
  timelineSlot.append(timeline.element);
  const element = el(
    "section",
    { class: "nomi-dock", attrs: { "aria-label": "Nomi says" }, data: { open: "false" } },
    caption,
    chips,
    heard,
    notice,
    composer.element,
    controls,
    timelineSlot,
  );

  element.hidden = true;
  const layer = createTipLayer([
    {
      name: "listening",
      target: ears,
      side: "trailing",
      dismiss: () => {
        tips.see("listening");
      },
    },
    {
      name: "chat",
      target: composer.element,
      dismiss: () => {
        tips.see("chat");
      },
    },
    {
      name: "transcript",
      target: transcript,
      dismiss: () => {
        tips.see("transcript");
      },
    },
    {
      name: "circle",
      target: element,
      dismiss: () => {
        tips.see("circle");
      },
    },
    {
      name: "hint",
      target: hint,
      dismiss: () => {
        tips.see("hint");
      },
    },
  ]);
  const watcher = watchTips(tips, layer, () => ({
    running: state.running,
    questionOpen: state.questionOpen,
    hears: state.hears,
  }));

  const paintCaption = () => {
    const full = state.caption ?? "";
    caption.hidden = !(state.captionShown && state.caption !== null);
    if (state.words !== "voice") {
      caption.replaceChildren(el("span", { class: "nomi-spoken", text: full }));
      return;
    }
    const cut = Math.min(Math.max(state.said, 0), full.length);
    caption.replaceChildren(
      el("span", { class: "nomi-spoken", text: full.slice(0, cut) }),
      el("span", { class: "nomi-unspoken", text: full.slice(cut) }),
    );
  };

  const paintChips = () => {
    const shown = state.questionOpen && state.options.length > 0;
    chips.hidden = !shown;
    chips.replaceChildren(
      ...state.options.map((option) =>
        el("button", {
          class: "nomi-chip nomi-control",
          text: option,
          attrs: { type: "button" },
          on: {
            click: () => {
              watcher.dismiss();
              events.onAnswer(option);
            },
          },
        }),
      ),
    );
  };

  const paint = (previous: DockState) => {
    element.dataset["open"] = String(state.running);
    element.hidden = !state.running;
    element.dataset["question"] = String(state.questionOpen);
    paintCaption();
    if (previous.options !== state.options || previous.questionOpen !== state.questionOpen) paintChips();
    heard.hidden = state.heard === "";
    heardText.textContent = state.heard === "" ? "" : `You  ${state.heard}`;
    notice.hidden = state.notice === null;
    if (state.notice) {
      noticeText.textContent = state.notice.text;
      noticeButton.hidden = state.notice.button === null;
      noticeButton.textContent = state.notice.button;
      noticeButton.disabled = state.notice.disabled;
    }
    status.set(state.status, state.hears, isMuted(state));
    questionControls.hidden = !state.questionOpen;
    draw.hidden = !state.drawQuestion;
    draw.setAttribute("aria-pressed", String(state.penOn === true));
    draw.dataset["on"] = String(state.penOn === true);
    done.hidden = !state.drawQuestion;
    done.disabled = !state.drawn;
    done.title = state.drawn ? "Send your drawing" : "Draw your answer first";
    hint.disabled = state.low;
    if (
      previous.running !== state.running ||
      previous.questionOpen !== state.questionOpen ||
      previous.hears !== state.hears
    ) {
      watcher.render();
    }
  };

  const keydown = (event: KeyboardEvent) => {
    if (!state.running || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditable(event.target)) return;
    const key = event.key.toLowerCase();
    if (key === "m" && state.hears && state.status !== "none") {
      event.preventDefault();
      tips.see("listening");
      events.onMute(!isMuted(state));
    } else if (key === "/") {
      event.preventDefault();
      composer.focus();
    } else if (key === "b" && timeline.state().behind) {
      event.preventDefault();
      timelineEvents.onGoLive?.();
    } else if (key === "p" || key === "7") {
      event.preventDefault();
      events.onDraw();
    }
  };
  window.addEventListener("keydown", keydown);

  return {
    element,
    slots: { timeline: timelineSlot },
    composer,
    timeline,
    set: (next) => {
      const previous = state;
      state = { ...state, ...next };
      paint(previous);
    },
    state: () => state,
    focusChat: () => {
      composer.focus();
    },
    seeTip: (name) => {
      tips.see(name);
    },
    destroy: () => {
      window.removeEventListener("keydown", keydown);
      watcher.stop();
      timeline.destroy();
    },
  };
};
