import "./notices-ui.css";
import { el } from "../ui/dom";
import { icon, type IconName } from "../ui/icons";

export interface NoticeState {
  voice: boolean;
  board: boolean;
  face: boolean;
}

export type NoticeKind = keyof NoticeState;

export interface Notices {
  element: HTMLElement;
  selfView: HTMLElement;
  readonly state: NoticeState;
  set(state: NoticeState): void;
  setLocalVideo(track: MediaStreamTrack | null): void;
  noticed(text: string): void;
  recent(lines: string[]): void;
  onToggle(fn: (what: "board" | "face", on: boolean) => void): void;
}

export const NOTICED_MS = 3000;

const PARTS: { kind: NoticeKind; label: string; glyph: IconName }[] = [
  { kind: "voice", label: "Voice", glyph: "waveform" },
  { kind: "board", label: "Board", glyph: "desktop" },
  { kind: "face", label: "Face", glyph: "camera" },
];

const ROWS: { kind: NoticeKind; title: string; sub: string; glyph: IconName }[] = [
  { kind: "voice", title: "Your voice", sub: "Pace and pauses. Needed for the call", glyph: "waveform" },
  { kind: "board", title: "The board", sub: "What you write, draw and circle", glyph: "desktop" },
  { kind: "face", title: "Your face", sub: "Uses your camera", glyph: "camera" },
];

const word = (on: boolean): string => (on ? "on" : "off");

export const createNotices = (): Notices => {
  let state: NoticeState = { voice: true, board: true, face: false };
  let track: MediaStreamTrack | null = null;
  let open = false;
  let chipTimer: ReturnType<typeof setTimeout> | undefined;
  const handlers: ((what: "board" | "face", on: boolean) => void)[] = [];

  const glyphs = PARTS.map(({ kind, label, glyph }) =>
    el(
      "span",
      { class: "nomi-notices-glyph", data: { notice: kind }, attrs: { title: label } },
      icon(glyph, { size: "s" }),
    ),
  );
  const label = el("span", { class: "nomi-notices-label", text: "Nomi notices" });
  const pill = el(
    "button",
    {
      class: "nomi-notices-pill",
      attrs: { type: "button", "aria-haspopup": "dialog", "aria-expanded": "false" },
    },
    ...glyphs,
    label,
  );

  const switches = new Map<NoticeKind, HTMLButtonElement>();
  const rows = ROWS.map(({ kind, title, sub, glyph }) => {
    const locked = kind === "voice";
    const toggle = el("button", {
      class: "nomi-notices-switch",
      data: { notice: kind },
      attrs: {
        type: "button",
        role: "switch",
        "aria-label": title,
        ...(locked ? { "aria-disabled": "true" } : {}),
      },
    });
    switches.set(kind, toggle);
    if (kind !== "voice") {
      toggle.addEventListener("click", () => {
        const on = !state[kind];
        state = { ...state, [kind]: on };
        render();
        for (const fn of handlers) fn(kind, on);
      });
    }
    return el(
      "div",
      { class: "nomi-notices-row" },
      el("span", { class: "nomi-notices-glyph-box" }, icon(glyph)),
      el("span", { class: "nomi-notices-text" }, el("b", { text: title }), el("span", { text: sub })),
      toggle,
    );
  });

  const recentList = el("div", { class: "nomi-notices-recent" });
  recentList.hidden = true;
  const panel = el(
    "div",
    { class: "nomi-notices-panel", attrs: { role: "dialog", "aria-label": "What Nomi notices" } },
    el("div", { class: "nomi-notices-head", text: "What Nomi notices" }),
    ...rows,
    recentList,
    el(
      "p",
      { class: "nomi-notices-fine" },
      icon("info", { size: "s" }),
      el("span", {
        text: "Sent to Tavus, our video partner, only to teach. Nomi never talks about how you look.",
      }),
    ),
  );
  panel.hidden = true;

  const chip = el("div", { class: "nomi-notices-chip", attrs: { role: "status", "aria-live": "polite" } });
  const element = el("div", { class: "nomi-notices" }, pill, chip, panel);

  const video = el("video", { attrs: { autoplay: "", playsinline: "", muted: "" } });
  video.muted = true;
  const selfView = el("div", { class: "nomi-self", attrs: { "aria-label": "Your camera" } }, video);
  selfView.hidden = true;

  const render = () => {
    PARTS.forEach(({ kind, label: name }, index) => {
      const on = state[kind];
      glyphs[index]?.setAttribute("data-on", String(on));
      glyphs[index]?.setAttribute("title", `${name}: ${word(on)}`);
    });
    for (const [kind, toggle] of switches) toggle.setAttribute("aria-checked", String(state[kind]));
    pill.setAttribute(
      "aria-label",
      `What Nomi notices. Voice ${word(state.voice)}, board ${word(state.board)}, face ${word(state.face)}`,
    );
    const current = state.face ? track : null;
    const showing = current !== null;
    if (current && video.srcObject === null) {
      video.srcObject = new MediaStream([current]);
      void video.play().catch(() => undefined);
    }
    if (!showing) video.srcObject = null;
    selfView.hidden = !showing;
  };

  const close = () => {
    if (!open) return;
    open = false;
    panel.hidden = true;
    pill.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("pointerdown", onOutside, true);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    close();
    pill.focus();
  };
  const onOutside = (event: PointerEvent) => {
    if (event.target instanceof Node && !element.contains(event.target)) close();
  };
  pill.addEventListener("click", () => {
    if (open) {
      close();
      return;
    }
    open = true;
    panel.hidden = false;
    pill.setAttribute("aria-expanded", "true");
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside, true);
  });

  render();

  return {
    element,
    selfView,
    get state() {
      return state;
    },
    set(next) {
      state = { ...next };
      render();
    },
    setLocalVideo(next) {
      if (next !== track) video.srcObject = null;
      track = next;
      render();
    },
    noticed(text) {
      clearTimeout(chipTimer);
      chip.replaceChildren(
        el("span", { class: "nomi-notices-noticed" }, icon("desktop", { size: "s" }), text),
      );
      chipTimer = setTimeout(() => {
        chip.replaceChildren();
      }, NOTICED_MS);
    },
    recent(lines) {
      recentList.replaceChildren(
        el("div", { class: "nomi-notices-recent-head", text: "Just now" }),
        ...lines.map((line) => el("div", { text: line })),
      );
      recentList.hidden = lines.length === 0;
    },
    onToggle(fn) {
      handlers.push(fn);
    },
  };
};
