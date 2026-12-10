import "./transcript.css";
import { el } from "../dom";
import { icon, type IconName } from "../icons";

export type Speaker = "nomi" | "person" | "note";

export interface TranscriptArea {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TranscriptSlide {
  id: string;
  n: number;
  title: string;
}

export interface TranscriptTarget {
  slide: string;
  area?: TranscriptArea;
}

export interface TranscriptLine {
  id: string;
  who: Speaker;
  text: string;
  cut?: boolean;
  live?: boolean;
  at?: number;
  slide?: TranscriptSlide;
  via?: "typed" | "voice" | "choice" | "drawing" | "circle";
  tag?: "question" | "hint" | "summary";
  thing?: string;
  ask?: string;
  ink?: [number, number][][];
  target?: TranscriptTarget;
}

export interface Transcript {
  element: HTMLElement;
  set: (lines: readonly TranscriptLine[], current?: string | null) => void;
  setCurrent: (id: string | null) => void;
  reveal: () => void;
  lines: () => readonly TranscriptLine[];
  onGo: (handler: ((target: TranscriptTarget) => void) | null) => void;
}

const STICK_PX = 48;
const INK_W = 1280;
const INK_H = 720;
const SVG = "http://www.w3.org/2000/svg";
const TAGS = {
  question: { glyph: "help", text: "Question" },
  hint: { glyph: "hint", text: "Hint" },
  summary: { glyph: "tasks", text: "What you learned" },
} as const;

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const timeOf = (at: number | undefined): HTMLElement | null =>
  at === undefined
    ? null
    : el("time", {
        class: "nomi-transcript-time",
        text: clockTime.format(at),
        attrs: { datetime: new Date(at).toISOString(), "aria-hidden": "true" },
      });

const glyph = (name: IconName) => icon(name, { size: "s", weight: "s" });

const inkPicture = (strokes: [number, number][][]): SVGSVGElement => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(INK_W)} ${String(INK_H)}`);
  svg.setAttribute("class", "nomi-transcript-ink");
  svg.setAttribute("aria-hidden", "true");
  for (const points of strokes) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute(
      "d",
      points.map(([x, y], at) => `${at === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" "),
    );
    svg.append(path);
  }
  return svg;
};

export const createTranscript = (label = "Transcript"): Transcript => {
  let onGo: ((target: TranscriptTarget) => void) | null = null;
  const list = el("div", { class: "nomi-transcript-list" });
  const scroller = el(
    "div",
    {
      class: "nomi-transcript",
      data: { thread: label.toLowerCase() },
      attrs: { role: "log", "aria-live": "polite", "aria-label": label },
    },
    list,
  );
  const fresh = el("span", { class: "nomi-transcript-fresh", attrs: { "aria-hidden": "true" } });
  const jump = el(
    "button",
    {
      class: "nomi-transcript-jump",
      attrs: { type: "button", tabindex: "-1" },
      data: { shown: "false" },
    },
    glyph("chevronDown"),
    el("span", { text: "Jump to latest" }),
    fresh,
  );
  const element = el("div", { class: "nomi-transcript-frame" }, scroller, jump);
  let current: string | null = null;
  let all: readonly TranscriptLine[] = [];
  let pinned = true;
  const rows = new Map<string, { row: HTMLElement; sign: string }>();

  const go = (target: TranscriptTarget | undefined) => (event: Event) => {
    event.stopPropagation();
    if (target) onGo?.(target);
  };

  const showPill = () => {
    jump.dataset["shown"] = String(!pinned);
    jump.tabIndex = pinned ? -1 : 0;
    if (pinned) fresh.dataset["on"] = "false";
  };

  const toEnd = (smooth: boolean) => {
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: smooth && !reduce ? "smooth" : "instant" });
  };

  scroller.addEventListener("scroll", () => {
    pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= STICK_PX;
    showPill();
  });
  jump.addEventListener("click", () => {
    pinned = true;
    showPill();
    toEnd(true);
  });

  const marker = (slide: TranscriptSlide, at: number | undefined) =>
    el(
      "button",
      {
        class: "nomi-transcript-slide",
        attrs: { type: "button", "aria-label": `Go to slide ${String(slide.n)}: ${slide.title}` },
        data: { slide: slide.id },
        tip: "Go to this slide",
        on: { click: go({ slide: slide.id }) },
      },
      el("span", { class: "nomi-transcript-slide-n", text: String(slide.n) }),
      el("span", { class: "nomi-transcript-slide-title", text: slide.title }),
      timeOf(at),
      el("span", { class: "nomi-transcript-slide-go" }, glyph("arrowUpRight")),
    );

  const tagOf = (line: TranscriptLine, first: boolean) => {
    if (!line.tag || (line.tag === "summary" && !first)) return null;
    const tag = TAGS[line.tag];
    return el("span", { class: "nomi-transcript-tag" }, glyph(tag.glyph), tag.text);
  };

  const nomiBody = (line: TranscriptLine, first: boolean) => {
    const text = el("p", { class: "nomi-transcript-text", text: line.text });
    if (line.cut === true) {
      text.append(
        el("span", { class: "nomi-transcript-cut-dots", text: " …", attrs: { "aria-hidden": "true" } }),
        el("span", { class: "nomi-transcript-cut", text: "Stopped" }),
      );
    }
    return [tagOf(line, first), text, timeOf(line.at)];
  };

  const bubbleBody = (line: TranscriptLine): (Node | string)[] => {
    switch (line.via) {
      case "voice":
        return [
          el(
            "span",
            { class: "nomi-transcript-via", attrs: { title: "Said out loud" } },
            glyph("microphone"),
          ),
          line.text,
        ];
      case "choice":
        return [el("span", { class: "nomi-transcript-via" }, glyph("check")), line.text];
      case "circle":
        return [
          el(
            "button",
            {
              class: "nomi-transcript-chip",
              attrs: { type: "button", "aria-label": `Show ${line.thing ?? "it"} on the board` },
              tip: "Show it on the board",
              on: { click: go(line.target) },
            },
            glyph("circleSelect"),
            el("span", { text: line.thing ?? "" }),
          ),
          el("span", { class: "nomi-transcript-ask", text: line.ask ?? line.text }),
        ];
      case "drawing":
        return [
          el(
            "button",
            {
              class: "nomi-transcript-drawing",
              attrs: { type: "button", "aria-label": "Show your drawing on the board" },
              tip: "Show it on the board",
              on: { click: go(line.target) },
            },
            inkPicture(line.ink ?? []),
          ),
          el("span", {
            class: "nomi-transcript-caption",
            text: line.text === "Drew an answer" ? "Your drawing" : line.text,
          }),
        ];
      default:
        return [line.text];
    }
  };

  const personBody = (line: TranscriptLine) => [
    line.via === "choice" ? el("span", { class: "nomi-transcript-label", text: "Your answer" }) : null,
    el(
      "div",
      { class: "nomi-transcript-row" },
      timeOf(line.at),
      el("div", { class: "nomi-transcript-text nomi-transcript-bubble" }, ...bubbleBody(line)),
    ),
  ];

  const noteBody = (line: TranscriptLine) => [
    el("p", { class: "nomi-transcript-note" }, glyph("warning"), el("span", { text: line.text })),
  ];

  const fill = (row: HTMLElement, line: TranscriptLine, first: boolean) => {
    const body: (Node | null)[] =
      line.who === "nomi" ? nomiBody(line, first) : line.who === "person" ? personBody(line) : noteBody(line);
    row.replaceChildren(...body.filter((node): node is Node => node !== null));
  };

  const set: Transcript["set"] = (lines, now = current) => {
    const grew = lines.length !== all.length || lines.at(-1)?.text !== all.at(-1)?.text;
    all = lines;
    current = now;
    const wanted: HTMLElement[] = [];
    const keep = new Set<string>();
    let slide: string | null = null;
    lines.forEach((line, n) => {
      if (line.slide && line.slide.id !== slide) {
        slide = line.slide.id;
        const id = `slide:${line.slide.id}`;
        const sign = JSON.stringify([line.slide, line.at]);
        const known = rows.get(id);
        const row = known?.sign === sign ? known.row : marker(line.slide, line.at);
        if (known?.row !== row) known?.row.remove();
        rows.set(id, { row, sign });
        keep.add(id);
        wanted.push(row);
      }
      const prev = lines[n - 1];
      const first = !prev || prev.who !== line.who || prev.tag !== line.tag;
      const sign = JSON.stringify([line, first]);
      const known = rows.get(line.id);
      const row =
        known?.row ??
        el("div", {
          class: "nomi-transcript-line",
          data: { who: line.who, id: line.id },
        });
      if (known?.sign !== sign) {
        row.dataset["who"] = line.who;
        row.dataset["kind"] = line.tag ?? line.via ?? line.who;
        row.dataset["first"] = String(first);
        if (line.live === true) row.setAttribute("aria-hidden", "true");
        else row.removeAttribute("aria-hidden");
        row.toggleAttribute("data-live", line.live === true);
        fill(row, line, first);
      }
      row.toggleAttribute("data-current", line.id === current);
      if (line.id === current) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
      rows.set(line.id, { row, sign });
      keep.add(line.id);
      wanted.push(row);
    });
    for (const [id, entry] of rows) {
      if (!keep.has(id)) {
        entry.row.remove();
        rows.delete(id);
      }
    }
    let previous: HTMLElement | null = null;
    for (const row of wanted) {
      const expected: Element | null = previous ? previous.nextElementSibling : list.firstElementChild;
      if (expected !== row) list.insertBefore(row, expected);
      previous = row;
    }
    list.dataset["empty"] = String(lines.length === 0);
    if (pinned) toEnd(false);
    else if (grew) fresh.dataset["on"] = "true";
    showPill();
  };

  return {
    element,
    set,
    setCurrent: (id) => {
      set(all, id);
    },
    reveal: () => {
      if (pinned) toEnd(false);
    },
    lines: () => all,
    onGo: (handler) => {
      onGo = handler;
    },
  };
};
