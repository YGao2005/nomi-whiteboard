import "./dock.css";
import { el } from "../dom";
import { setTip } from "../tooltip";
import { icon } from "../icons";
import { createComposer, type Composer } from "../panel/composer";
import { createTipLayer, watchTips } from "./coach-tip";
import { STATUS_LABELS, type LessonStatus } from "./status";
import { createTimeline, type Timeline, type TimelineEvents } from "./timeline";
import type { TipName, Tips } from "./tips";

export interface DockNotice {
  text: string;
  button: string | null;
  disabled: boolean;
  fault?: "offline" | "error" | null;
  hint?: boolean;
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
  hint?: string | null;
  notice: DockNotice | null;
  status: LessonStatus;
  hears: boolean;
  muted?: boolean;
  low: boolean;
  penOn?: boolean;
  away?: boolean;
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
  hint: null,
  notice: null,
  status: "none",
  hears: true,
  low: false,
};

export const ANSWER_PLACEHOLDER = "Type your answer…";
export const ASK_PLACEHOLDER = "Ask Nomi…";
export const DOCK_WIDTH = 640;
export const NUDGE_MS = 12_000;
export const HINT_OFFER_MS = 6000;
export const DOCK_REST_HEIGHT = 106;
export const DOCK_TIMELINE_HEIGHT = 30;

export interface DockEvents {
  onSubmit: (text: string) => void;
  onAnswer: (option: string) => void;
  onHint: () => void;
  onMute: (on: boolean) => void;
  onDropHeard: () => void;
  onDraw: () => void;
  onDone: () => void;
  onNotice: () => void;
  onTyping: (on: boolean) => void;
  onFocusBoard: () => void;
  onCatchUp: () => void;
  onLost: () => void;
}

export interface LessonDockProps extends DockEvents {
  tips: Tips;
  timeline?: Partial<TimelineEvents>;
  level?: () => number | null;
}

export interface LessonDock {
  element: HTMLElement;
  slots: { timeline: HTMLElement };
  composer: Composer;
  timeline: Timeline;
  set: (state: Partial<DockState>) => void;
  state: () => DockState;
  restHeight: () => number;
  focusChat: () => void;
  seeTip: (name: TipName) => void;
  destroy: () => void;
}

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA");

type MicLook = "rest" | "turn" | "live" | "muted" | "quiet";

const MIC_WAIT_MS = 500;

const micLook = (state: DockState, live: boolean): MicLook => {
  if (state.status === "none") return "quiet";
  if (state.hears && isMuted(state)) return "muted";
  if (live) return "live";
  if (state.status === "listening") return "live";
  if (state.status === "yourTurn" || (state.questionOpen && state.status === "waiting")) return "turn";
  return "rest";
};

const workingLine = (state: DockState): string | null => {
  if (state.status === "thinking") return STATUS_LABELS.thinking;
  if (state.captionShown && state.caption !== null) return null;
  if (state.status === "talking" || state.status === "drawing") return STATUS_LABELS[state.status];
  return null;
};

const BAR_WEIGHTS = [0.7, 1, 0.85, 0.55];
const BAR_REST = 3;
const BAR_PEAK = 16;
const BAR_FALL = 0.85;

export const createLessonDock = ({
  tips,
  timeline: timelineEvents = {},
  level = () => null,
  ...events
}: LessonDockProps): LessonDock => {
  let state: DockState = IDLE_DOCK;
  let picked: string | null = null;

  const caption = el("p", { class: "nomi-dock-caption", attrs: { "aria-live": "off" } });
  const working = el("p", { class: "nomi-dock-working" });
  const hintText = el("span");
  const hintLine = el("p", { class: "nomi-dock-hint-line" }, icon("hint", { size: "s" }), hintText);
  const options = el("div", {
    class: "nomi-dock-options",
    attrs: { role: "group", "aria-label": "Answers to pick" },
  });
  options.hidden = true;
  const heardText = el("span", { class: "nomi-dock-heard-text" });
  const heard = el(
    "div",
    { class: "nomi-dock-heard" },
    heardText,
    el(
      "button",
      {
        class: "nomi-icon-button",
        attrs: { type: "button", "aria-label": "Drop what you said" },
        tip: "Drop what you said",
        on: {
          click: () => {
            events.onDropHeard();
          },
        },
      },
      icon("close", { size: "s" }),
    ),
  );
  const noticeText = el("span", { class: "nomi-dock-notice-text" });
  const noticeButton = el("button", {
    class: "nomi-ghost nomi-control nomi-dock-notice-button",
    attrs: { type: "button" },
    on: {
      click: () => {
        events.onNotice();
      },
    },
  });
  const noticeIcon = el("span", { class: "nomi-dock-notice-icon" });
  const notice = el("div", { class: "nomi-dock-notice", attrs: { role: "status" } }, noticeIcon, noticeText);

  let typing = false;
  const setTyping = (on: boolean) => {
    if (on === typing) return;
    typing = on;
    events.onTyping(on);
  };
  const composer = createComposer({
    placeholder: ASK_PLACEHOLDER,
    variant: "dock",
    maxLines: 4,
    onSend: (text) => {
      hideNudge();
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

  const micGlyph = el("span", { class: "nomi-dock-mic-glyph" });
  const mic = el(
    "button",
    {
      class: "nomi-dock-mic",
      attrs: { type: "button" },
      on: {
        click: () => {
          if (!state.hears) return;
          events.onMute(!isMuted(state));
        },
      },
    },
    micGlyph,
  );

  const draw = el(
    "button",
    {
      class: "nomi-ghost nomi-control nomi-dock-draw",
      attrs: { type: "button", "aria-label": "Draw your answer" },
      tip: "Draw your answer — P",
      on: {
        click: () => {
          events.onDraw();
        },
      },
    },
    icon("toolDraw", { size: "m", weight: "s" }),
    el("kbd", { class: "nomi-inline-key", text: "P" }),
  );
  const done = el("button", {
    class: "nomi-primary-button nomi-control nomi-dock-done",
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
      attrs: { type: "button", "aria-label": "Get a hint" },
      tip: "Get a hint",
      on: {
        click: () => {
          events.onHint();
        },
      },
    },
    icon("hint", { size: "m", weight: "s" }),
  );
  const offerText = el("span", { class: "nomi-dock-offer-text" });
  const offer = el(
    "span",
    { class: "nomi-dock-offer", attrs: { role: "status" } },
    offerText,
    el("span", { class: "nomi-dock-offer-caret" }),
  );
  offer.hidden = true;
  hint.append(offer);
  let offered: string | null = null;
  let offerTimer: ReturnType<typeof setTimeout> | undefined;
  const closeOffer = () => {
    clearTimeout(offerTimer);
    offer.hidden = true;
  };
  const paintOffer = () => {
    const nudge = state.notice?.hint === true && state.questionOpen && !state.low ? state.notice.text : null;
    if (nudge === null) {
      offered = null;
      closeOffer();
      return;
    }
    if (offered === nudge) return;
    offered = nudge;
    offerText.textContent = nudge;
    offer.hidden = false;
    clearTimeout(offerTimer);
    offerTimer = setTimeout(closeOffer, HINT_OFFER_MS);
  };
  const keys = el("div", { class: "nomi-dock-keys" }, hint, draw, done, noticeButton);
  const say = el("div", { class: "nomi-dock-say" }, caption, working, hintLine, options, heard, notice);
  const main = el("div", { class: "nomi-dock-main" }, mic, say, keys);

  const back = el(
    "button",
    {
      class: "nomi-dock-back",
      attrs: { type: "button", "aria-label": "Back to Nomi" },
      tip: "Back to Nomi — B",
      on: {
        click: () => {
          catchUp();
        },
      },
    },
    el("span", { class: "nomi-dock-back-dot" }),
    el("span", { text: "Back to Nomi" }),
    el("kbd", { class: "nomi-inline-key", text: "B" }),
  );
  const nudge = el(
    "button",
    {
      class: "nomi-dock-nudge",
      attrs: { type: "button", "aria-label": "Lost? Explain it again" },
      tip: "Slow down and explain it again — ?",
      on: {
        click: () => {
          lost();
        },
      },
    },
    icon("lost", { size: "s", weight: "s" }),
    el("span", { text: "Lost? Explain it again" }),
  );
  nudge.hidden = true;
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  const hideNudge = () => {
    clearTimeout(nudgeTimer);
    nudge.hidden = true;
  };
  const offerNudge = () => {
    clearTimeout(nudgeTimer);
    nudge.hidden = false;
    nudgeTimer = setTimeout(hideNudge, NUDGE_MS);
  };
  const lost = () => {
    hideNudge();
    events.onLost();
  };
  const timelineSlot = el("div", { class: "nomi-dock-timeline" });
  const none = () => undefined;
  const tape = createTimeline({
    onBack: none,
    onForward: none,
    onScrub: none,
    onRelease: none,
    onGoLive: none,
    onSpeed: none,
    onPeek: none,
    ...timelineEvents,
  });
  timelineSlot.append(tape.element);
  const timeline: Timeline = {
    ...tape,
    set: (next) => {
      tape.set(next);
      paintBack();
    },
  };
  const element = el(
    "section",
    { class: "nomi-dock", attrs: { "aria-label": "Nomi says" }, data: { open: "false" } },
    back,
    nudge,
    main,
    timelineSlot,
    composer.element,
  );

  element.hidden = true;
  const layer = createTipLayer([
    {
      name: "chat",
      target: element,
      dismiss: () => {
        tips.see("chat");
      },
    },
    {
      name: "circle",
      target: element,
      dismiss: () => {
        tips.see("circle");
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
    caption.hidden =
      !(state.captionShown && state.caption !== null) ||
      state.status === "thinking" ||
      (state.notice?.fault ?? null) !== null;
    if (state.words !== "voice" || state.hint) {
      caption.replaceChildren(el("span", { class: "nomi-spoken", text: full }));
      return;
    }
    const cut = Math.min(Math.max(state.said, 0), full.length);
    caption.replaceChildren(
      el("span", { class: "nomi-spoken", text: full.slice(0, cut) }),
      el("span", { class: "nomi-unspoken", text: full.slice(cut) }),
    );
  };

  const choose = (option: string) => {
    if (picked !== null) return;
    picked = option;
    paintOptions();
    watcher.dismiss();
    events.onAnswer(option);
  };

  const paintOptions = () => {
    const shown = state.questionOpen && state.options.length > 0;
    options.hidden = !shown;
    options.replaceChildren(
      ...state.options.map((option, n) =>
        el(
          "button",
          {
            class: "nomi-option nomi-control",
            attrs: {
              type: "button",
              "aria-pressed": String(picked === option),
            },
            data: { picked: String(picked === option) },
            ...(n < 9 ? { tip: `Pick this — ${(n + 1).toString()}` } : {}),
            on: {
              click: () => {
                choose(option);
              },
            },
          },
          el("span", { class: "nomi-option-text", text: option }),
          icon("check", { size: "s", weight: "s" }),
        ),
      ),
    );
  };

  let meterFrame = 0;
  const stopMeter = () => {
    cancelAnimationFrame(meterFrame);
    meterFrame = 0;
  };
  const meter = () => {
    const bars = BAR_WEIGHTS.map(() => el("span", { class: "nomi-wave-bar" }));
    let shown = 0;
    const tick = () => {
      const input = level();
      if (input === null) {
        paintMic();
        return;
      }
      shown = Math.max(input, shown * BAR_FALL);
      bars.forEach((bar, n) => {
        bar.style.height = `${(BAR_REST + (BAR_PEAK - BAR_REST) * shown * (BAR_WEIGHTS[n] ?? 1)).toFixed(1)}px`;
      });
      meterFrame = requestAnimationFrame(tick);
    };
    tick();
    return el("span", { class: "nomi-wave" }, ...bars);
  };

  let micWait = 0;
  const paintMic = () => {
    clearTimeout(micWait);
    const hearing = state.hears && level() !== null;
    if (state.hears && !hearing) micWait = window.setTimeout(paintMic, MIC_WAIT_MS);
    const look = micLook(state, hearing);
    mic.dataset["state"] = look;
    mic.disabled = !state.hears;
    stopMeter();
    micGlyph.replaceChildren(
      hearing && look === "live"
        ? meter()
        : icon(look === "muted" || !state.hears ? "microphoneOff" : "microphone", { weight: "s" }),
    );
    const label = state.hears ? (isMuted(state) ? "Unmute" : "Mute") : "Your turn";
    mic.setAttribute("aria-label", label);
    setTip(mic, state.hears ? `${label} — M` : "Voice is off. Type your answer below.");
    mic.setAttribute("aria-description", STATUS_LABELS[state.status]);
  };

  const behind = () => state.away === true || tape.state().behind;
  const paintBack = () => {
    back.hidden = !behind();
  };
  const catchUp = () => {
    if (tape.state().behind) timelineEvents.onGoLive?.();
    if (state.away === true) events.onCatchUp();
  };

  const paint = (previous: DockState) => {
    element.dataset["open"] = String(state.running);
    element.hidden = !state.running;
    element.dataset["question"] = String(state.questionOpen);
    if (previous.options !== state.options || previous.questionOpen !== state.questionOpen) {
      picked = null;
      paintOptions();
    }
    paintCaption();
    paintMic();
    paintBack();
    const busy = (status: LessonStatus) =>
      status === "talking" || status === "drawing" || status === "thinking";
    if (!state.running || busy(state.status)) hideNudge();
    else if (busy(previous.status)) offerNudge();
    const line = workingLine(state);
    working.hidden = line === null;
    working.replaceChildren(
      ...(line === null ? [] : [el("span", { class: "nomi-dock-pulse" }), el("span", { text: line })]),
    );
    hintLine.hidden = !state.questionOpen || !state.hint;
    hintText.textContent = state.hint ?? "";
    hint.dataset["on"] = String(Boolean(state.hint));
    heard.hidden = state.heard === "";
    heardText.textContent = state.heard === "" ? "" : `You  ${state.heard}`;
    notice.hidden = state.notice === null;
    noticeButton.hidden = state.notice?.button === null || state.notice === null;
    const fault = state.notice?.fault ?? null;
    noticeIcon.hidden = fault === null;
    if (state.notice?.hint === true) {
      notice.hidden = true;
      noticeButton.hidden = true;
    }
    paintOffer();
    if (fault !== null && noticeIcon.dataset["fault"] !== fault) {
      noticeIcon.dataset["fault"] = fault;
      noticeIcon.replaceChildren(icon(fault === "offline" ? "alert" : "warning", { weight: "s" }));
    }
    if (state.notice) {
      noticeText.textContent = state.notice.text;
      noticeButton.textContent = state.notice.button;
      noticeButton.disabled = state.notice.disabled;
    }
    hint.hidden = !state.questionOpen;
    draw.hidden = !(state.questionOpen && state.drawQuestion);
    draw.setAttribute("aria-pressed", String(state.penOn === true));
    draw.dataset["on"] = String(state.penOn === true);
    done.hidden = !(state.questionOpen && state.drawQuestion);
    done.disabled = !state.drawn;
    setTip(done, state.drawn ? "Send your drawing" : "Draw your answer first");
    hint.disabled = state.low;
    composer.setPlaceholder(state.questionOpen ? ANSWER_PLACEHOLDER : ASK_PLACEHOLDER);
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
    const number = /^[1-9]$/.test(key) ? Number(key) : 0;
    if (number > 0 && state.questionOpen && number <= state.options.length) {
      event.preventDefault();
      const option = state.options[number - 1];
      if (option !== undefined) choose(option);
    } else if (key === "m" && state.hears && state.status !== "none") {
      event.preventDefault();
      events.onMute(!isMuted(state));
    } else if (event.key === "?") {
      event.preventDefault();
      lost();
    } else if (key === "/" || key === "c") {
      event.preventDefault();
      composer.focus();
    } else if (key === "b" && behind()) {
      event.preventDefault();
      catchUp();
    } else if (key === "p" || key === "7") {
      event.preventDefault();
      events.onDraw();
    }
  };
  window.addEventListener("keydown", keydown);
  const anyAction = () => {
    if (!offer.hidden) closeOffer();
  };
  window.addEventListener("pointerdown", anyAction, true);
  window.addEventListener("keydown", anyAction, true);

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
    restHeight: () => DOCK_REST_HEIGHT + (tape.element.hidden ? 0 : DOCK_TIMELINE_HEIGHT),
    focusChat: () => {
      composer.focus();
    },
    seeTip: (name) => {
      tips.see(name);
    },
    destroy: () => {
      clearTimeout(micWait);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("pointerdown", anyAction, true);
      window.removeEventListener("keydown", anyAction, true);
      clearTimeout(offerTimer);
      clearTimeout(nudgeTimer);
      stopMeter();
      watcher.stop();
      tape.destroy();
    },
  };
};
