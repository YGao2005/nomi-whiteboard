import "../toolbar/toolbar.css";
import { el } from "../dom";
import { icon, type IconName } from "../icons";
import { setTip } from "../tooltip";

export interface LessonBarState {
  paused: boolean;
  voice: boolean;
  captions: boolean;
  chat: boolean;
  ended: boolean;
}

export interface LessonBarEvents {
  onPause: () => void;
  onContinue: () => void;
  onVoice: (on: boolean) => void;
  onCaptions: (on: boolean) => void;
  onChat: () => void;
  onEnd: () => void;
}

export interface LessonBar {
  element: HTMLElement;
  set: (state: Partial<LessonBarState>) => void;
  confirming: () => boolean;
  destroy: () => void;
}

export const createLessonBar = (events: LessonBarEvents): LessonBar => {
  let state: LessonBarState = { paused: false, voice: true, captions: true, chat: false, ended: false };
  let asking = false;

  const tile = (label: string, action: () => void) =>
    el(
      "button",
      {
        class: "nomi-tool",
        attrs: { type: "button", "aria-label": label },
        on: { click: action },
      },
      el("span", { class: "nomi-tool-glyph" }),
    );
  const draw = (button: HTMLButtonElement, glyph: IconName, label: string, tip: string, on = false) => {
    button.querySelector(".nomi-tool-glyph")?.replaceChildren(icon(glyph, { size: "l" }));
    button.setAttribute("aria-label", label);
    button.dataset["on"] = String(on);
    setTip(button, tip);
  };

  const pause = tile("Pause", () => {
    if (state.paused) events.onContinue();
    else events.onPause();
  });
  const voice = tile("Mute Nomi's voice", () => {
    events.onVoice(!state.voice);
  });
  const captions = tile("Captions", () => {
    events.onCaptions(!state.captions);
  });
  const chat = tile("Chat", () => {
    events.onChat();
  });
  const end = tile("End lesson", () => {
    setAsking(!asking);
  });
  end.setAttribute("aria-haspopup", "dialog");

  const keep = el("button", {
    class: "nomi-ghost nomi-control",
    text: "Keep going",
    attrs: { type: "button" },
    on: {
      click: () => {
        setAsking(false);
      },
    },
  });
  const confirm = el(
    "div",
    { class: "nomi-lesson-confirm", attrs: { role: "alertdialog", "aria-label": "End the lesson?" } },
    el("p", { class: "nomi-lesson-confirm-question", text: "End the lesson?" }),
    el(
      "div",
      { class: "nomi-lesson-confirm-row" },
      keep,
      el("button", {
        class: "nomi-secondary-button nomi-control",
        text: "End",
        attrs: { type: "button" },
        on: {
          click: () => {
            setAsking(false);
            events.onEnd();
          },
        },
      }),
    ),
  );
  confirm.hidden = true;

  const bar = el(
    "div",
    { class: "nomi-bar-panel nomi-lesson-bar", attrs: { role: "toolbar", "aria-label": "Lesson" } },
    pause,
    voice,
    captions,
    el("span", { class: "nomi-bar-divider" }),
    chat,
    el("span", { class: "nomi-bar-divider" }),
    end,
  );
  const element = el("div", { class: "nomi-lesson-bar-wrap" }, bar, confirm);

  const paint = () => {
    draw(
      pause,
      state.paused ? "lessonPlay" : "lessonPause",
      state.paused ? "Continue" : "Pause",
      state.paused ? "Continue" : "Pause",
    );
    draw(
      voice,
      state.voice ? "volumeHigh" : "volumeMuted",
      state.voice ? "Mute Nomi's voice" : "Unmute Nomi's voice",
      state.voice ? "Mute Nomi's voice" : "Unmute Nomi's voice",
    );
    draw(
      captions,
      "captions",
      "Captions",
      state.voice ? (state.captions ? "Hide captions" : "Show captions") : "Words show while Nomi is muted",
      state.voice && state.captions,
    );
    captions.setAttribute("aria-pressed", String(state.voice && state.captions));
    draw(chat, "chat", "Chat", "Chat", state.chat);
    chat.setAttribute("aria-pressed", String(state.chat));
    draw(end, "stopCircle", "End lesson", "End lesson", asking);
    pause.disabled = state.ended;
    voice.disabled = state.ended;
    captions.disabled = state.ended || !state.voice;
    end.disabled = state.ended;
  };

  const setAsking = (on: boolean) => {
    asking = on && !state.ended;
    confirm.hidden = !asking;
    end.setAttribute("aria-expanded", String(asking));
    paint();
  };

  const outside = (event: PointerEvent) => {
    if (asking && event.target instanceof Node && !element.contains(event.target)) setAsking(false);
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !asking) return;
    event.stopImmediatePropagation();
    setAsking(false);
  };
  window.addEventListener("pointerdown", outside);
  window.addEventListener("keydown", escape, true);
  setAsking(false);

  return {
    element,
    set: (next) => {
      state = { ...state, ...next };
      paint();
    },
    confirming: () => asking,
    destroy: () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape, true);
    },
  };
};
