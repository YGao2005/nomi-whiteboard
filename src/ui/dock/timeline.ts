import "./timeline.css";
import { el } from "../dom";
import { icon } from "../icons";
import { setTip } from "../tooltip";

export interface TapeAt {
  clip: number;
  word: number;
}

export interface TimelineClip {
  words: number;
  ms: number;
  text?: string;
}

export interface TimelineChapter {
  id: number;
  start: number;
  end: number;
  asks: readonly number[];
}

export interface TimelineState {
  clips: readonly TimelineClip[];
  chapters: readonly TimelineChapter[];
  ahead: number;
  head: TapeAt | null;
  caretWord: number;
  behind: boolean;
  playing: boolean;
  speed: number;
}

export const IDLE_TIMELINE: TimelineState = {
  clips: [],
  chapters: [],
  ahead: 0,
  head: null,
  caretWord: 0,
  behind: false,
  playing: true,
  speed: 1,
};

export interface TimelineEvents {
  onPlayPause: () => void;
  onBack: () => void;
  onForward: () => void;
  onScrub: (at: TapeAt) => void;
  onRelease: () => void;
  onGoLive: () => void;
  onSpeed: (speed: number) => void;
  onPeek: (at: TapeAt | null) => void;
}

export interface Timeline {
  element: HTMLElement;
  set: (state: Partial<TimelineState>) => void;
  state: () => TimelineState;
  destroy: () => void;
}

export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const GAP = 4;
const BAR = 5;
const BAR_HOT = 8;

export const speedName = (speed: number): string => `${Number(speed.toFixed(2)).toString()}×`;

export const clockOf = (state: TimelineState, at: TapeAt): string => {
  const clip = Math.min(at.clip, state.clips.length);
  let before = 0;
  for (let n = 0; n < clip; n += 1) before += state.clips[n]?.ms ?? 0;
  const own = state.clips[clip];
  const inside = own ? Math.floor((own.ms * at.word) / Math.max(own.words, 1)) : 0;
  const seconds = Math.floor((before + inside) / 1000);
  return `${Math.floor(seconds / 60).toString()}:${(seconds % 60).toString().padStart(2, "0")}`;
};

interface Geometry {
  unit: number;
  words: number[];
  chapterOf: (clip: number) => number | null;
  left: (clip: number, chapter: number) => number;
}

export const createTimeline = (events: TimelineEvents): Timeline => {
  let state: TimelineState = IDLE_TIMELINE;
  let peek: TapeAt | null = null;
  let dragX: number | null = null;
  let dragging = false;

  const play = el("button", {
    class: "nomi-icon-button",
    attrs: { type: "button" },
    on: {
      click: () => {
        events.onPlayPause();
      },
    },
  });
  const back = el(
    "button",
    {
      class: "nomi-icon-button",
      attrs: { type: "button", "aria-label": "Back one sentence" },
      tip: "Back one sentence",
      on: {
        click: () => {
          events.onBack();
        },
      },
    },
    icon("undo", { size: "s" }),
  );
  const track = el("div", {
    class: "nomi-track",
    attrs: { role: "slider", tabindex: "0", "aria-label": "Lesson timeline", "aria-valuemin": "0" },
  });
  const tip = el("div", { class: "nomi-track-tip", attrs: { role: "tooltip" } });
  const speedLabel = el("span");
  const speed = el(
    "button",
    {
      class: "nomi-ghost nomi-control nomi-speed",
      attrs: {
        type: "button",
        "aria-label": "Speed",
        "aria-haspopup": "menu",
      },
      tip: "Speed of Nomi's voice, reading and pen",
    },
    speedLabel,
    icon("chevronDown", { size: "s" }),
  );
  const menu = el("div", { class: "nomi-speed-menu", attrs: { role: "menu" } });
  const speedWrap = el("div", { class: "nomi-speed-wrap" }, speed, menu);
  const live = el(
    "button",
    {
      class: "nomi-secondary-button nomi-control",
      attrs: { type: "button" },
      tip: "Back to live (B)",
      on: {
        click: () => {
          events.onGoLive();
        },
      },
    },
    el("span", { class: "nomi-live-dot" }),
    el("span", { text: "Back to live" }),
  );
  const where = el("span", { class: "nomi-timeline-where" });
  const element = el(
    "div",
    { class: "nomi-timeline", attrs: { role: "group", "aria-label": "Lesson playback" } },
    play,
    back,
    el("div", { class: "nomi-track-wrap" }, track, tip),
    speedWrap,
    live,
    where,
  );

  const wordsOf = () => state.clips.map((clip) => Math.max(clip.words, 1));
  const geometry = (width: number): Geometry => {
    const words = wordsOf();
    const aheadWords = words.length === 0 ? 1 : Math.floor(words.reduce((a, b) => a + b, 0) / words.length);
    const total = words.reduce((a, b) => a + b, 0) + state.ahead * aheadWords;
    const gaps = GAP * Math.max(state.chapters.length - (state.ahead > 0 ? 0 : 1), 0);
    const unit = Math.max(width - gaps, 1) / Math.max(total, 1);
    const chapterOf = (clip: number) =>
      state.chapters.find((chapter) => clip >= chapter.start && clip < chapter.end)?.id ?? null;
    const left = (clip: number, chapter: number) =>
      words.slice(0, clip).reduce((a, b) => a + b, 0) * unit + chapter * GAP;
    return { unit, words, chapterOf, left };
  };

  const headAt = (): TapeAt => {
    if (state.head) return state.head;
    return { clip: Math.max(state.clips.length - 1, 0), word: state.caretWord };
  };

  const positionOf = (geo: Geometry, at: TapeAt): number => {
    const chapter = geo.chapterOf(at.clip);
    if (at.clip >= geo.words.length || chapter === null)
      return geo.left(geo.words.length, state.chapters.length);
    return geo.left(at.clip, chapter) + Math.min(at.word, geo.words[at.clip] ?? 0) * geo.unit;
  };

  const atX = (geo: Geometry, x: number): TapeAt | null => {
    for (const chapter of state.chapters) {
      for (let clip = chapter.start; clip < chapter.end; clip += 1) {
        const start = geo.left(clip, chapter.id);
        const count = geo.words[clip] ?? 1;
        const end = start + count * geo.unit;
        if (x < end + GAP / 2) {
          const word = Math.max(Math.min(Math.floor((x - start) / geo.unit), count - 1), 0);
          return { clip, word };
        }
      }
    }
    return null;
  };

  const chapterIndex = (at: TapeAt): number | null => {
    const found = state.chapters.findIndex((chapter) => at.clip >= chapter.start && at.clip < chapter.end);
    return found < 0 ? null : found;
  };

  const paint = () => {
    const empty = state.clips.length === 0;
    element.hidden = empty;
    if (empty) return;
    const width = track.clientWidth;
    const geo = geometry(width);
    const middle = track.clientHeight / 2;
    const knobX = dragX ?? positionOf(geo, headAt());
    const parts: HTMLElement[] = [];
    for (const chapter of state.chapters) {
      const x = geo.left(chapter.start, chapter.id);
      let count = 0;
      for (let clip = chapter.start; clip < chapter.end; clip += 1) count += geo.words[clip] ?? 1;
      const w = count * geo.unit;
      const filled = Math.max(Math.min(knobX - x, w), 0);
      const hot = peek !== null && peek.clip >= chapter.start && peek.clip < chapter.end;
      const size = hot ? BAR_HOT : BAR;
      parts.push(
        el("span", {
          class: "nomi-track-bar",
          attrs: {
            style: `left:${x.toString()}px;width:${w.toString()}px;height:${size.toString()}px;top:${(middle - size / 2).toString()}px`,
          },
        }),
        el("span", {
          class: "nomi-track-fill",
          attrs: {
            style: `left:${x.toString()}px;width:${filled.toString()}px;height:${size.toString()}px;top:${(middle - size / 2).toString()}px`,
          },
        }),
      );
      for (const ask of chapter.asks) {
        const at = geo.left(ask + 1, chapter.id) - 1;
        parts.push(
          el("span", {
            class: "nomi-track-ask",
            attrs: { style: `left:${(at - 4).toString()}px;top:${(middle - 4).toString()}px` },
          }),
        );
      }
    }
    if (state.ahead > 0) {
      const words = geo.words;
      const aheadWords = words.length === 0 ? 1 : Math.floor(words.reduce((a, b) => a + b, 0) / words.length);
      const x = geo.left(words.length, state.chapters.length);
      const w = state.ahead * aheadWords * geo.unit;
      parts.push(
        el("span", {
          class: "nomi-track-ahead",
          attrs: {
            style: `left:${x.toString()}px;width:${w.toString()}px;top:${(middle - BAR / 2).toString()}px`,
          },
        }),
      );
    }
    if (state.behind) {
      const x = positionOf(geo, { clip: Math.max(state.clips.length - 1, 0), word: 0 });
      parts.push(
        el("span", {
          class: "nomi-track-live",
          attrs: { style: `left:${(x - 3.5).toString()}px;top:${(middle - 3.5).toString()}px` },
        }),
      );
    }
    parts.push(
      el("span", {
        class: "nomi-track-knob",
        attrs: { style: `left:${(knobX - 7).toString()}px;top:${(middle - 7).toString()}px` },
      }),
    );
    track.replaceChildren(...parts);

    const head = headAt();
    const chapter = chapterIndex(head);
    const slide =
      chapter === null ? "" : `Slide ${(chapter + 1).toString()} of ${state.chapters.length.toString()}`;
    track.setAttribute("aria-valuetext", slide);
    track.dataset["behind"] = String(state.behind);
    play.setAttribute("aria-label", state.playing ? "Pause" : "Play");
    setTip(play, state.playing ? "Pause" : "Play");
    play.replaceChildren(icon(state.playing ? "pause" : "play", { size: "s" }));
    speedLabel.textContent = speedName(state.speed);
    live.hidden = !state.behind;
    where.hidden = state.behind || slide === "";
    where.textContent = slide;

    const clipText = peek ? state.clips[peek.clip]?.text : undefined;
    tip.hidden = !(peek && clipText);
    if (peek && clipText) {
      tip.replaceChildren(
        el("span", { class: "nomi-track-tip-text", text: clipText }),
        el("span", { class: "nomi-track-tip-time", text: clockOf(state, peek) }),
      );
      const half = 100 + 8;
      const x = Math.min(Math.max(positionOf(geo, peek), half), Math.max(width - half, half));
      tip.style.left = `${x.toString()}px`;
    }
  };

  const localX = (event: PointerEvent): number => {
    const rect = track.getBoundingClientRect();
    return Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
  };

  track.addEventListener("pointerdown", (event) => {
    if (state.clips.length === 0) return;
    track.setPointerCapture(event.pointerId);
    dragging = true;
    dragX = localX(event);
    const at = atX(geometry(track.clientWidth), dragX);
    if (at) events.onScrub(at);
    paint();
  });
  track.addEventListener("pointermove", (event) => {
    const x = localX(event);
    const at = atX(geometry(track.clientWidth), x);
    if (dragging) {
      dragX = x;
      if (at) events.onScrub(at);
    } else if (!sameAt(at, peek)) {
      peek = at;
      events.onPeek(at);
    }
    paint();
  });
  const finish = (event: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    const at = atX(geometry(track.clientWidth), localX(event));
    dragX = null;
    if (at) events.onRelease();
    else events.onGoLive();
    paint();
  };
  track.addEventListener("pointerup", finish);
  track.addEventListener("pointercancel", finish);
  track.addEventListener("pointerleave", () => {
    if (dragging || peek === null) return;
    peek = null;
    events.onPeek(null);
    paint();
  });
  track.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      events.onBack();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      events.onForward();
    }
  });

  const closeMenu = () => {
    menu.hidden = true;
    speed.setAttribute("aria-expanded", "false");
  };
  const buildMenu = () => {
    menu.replaceChildren(
      ...SPEEDS.map((value) =>
        el(
          "button",
          {
            class: "nomi-menu-item nomi-control",
            attrs: { type: "button", role: "menuitemradio", "aria-checked": String(value === state.speed) },
            on: {
              click: () => {
                closeMenu();
                events.onSpeed(value);
              },
            },
          },
          el("span", { text: speedName(value) }),
          value === state.speed ? icon("check", { size: "s" }) : null,
        ),
      ),
    );
  };
  closeMenu();
  speed.addEventListener("click", () => {
    if (menu.hidden) {
      buildMenu();
      menu.hidden = false;
      speed.setAttribute("aria-expanded", "true");
    } else {
      closeMenu();
    }
  });
  const outside = (event: PointerEvent) => {
    if (!menu.hidden && event.target instanceof Node && !speedWrap.contains(event.target)) closeMenu();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !menu.hidden) closeMenu();
  };
  window.addEventListener("pointerdown", outside);
  window.addEventListener("keydown", escape);

  const observer = new ResizeObserver(paint);
  observer.observe(track);
  paint();

  return {
    element,
    set: (next) => {
      state = { ...state, ...next };
      paint();
    },
    state: () => state,
    destroy: () => {
      observer.disconnect();
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    },
  };
};

const sameAt = (a: TapeAt | null, b: TapeAt | null): boolean =>
  a === b || (a !== null && b !== null && a.clip === b.clip && a.word === b.word);
