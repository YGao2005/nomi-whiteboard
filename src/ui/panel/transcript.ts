import { el } from "../dom";

export type Speaker = "nomi" | "person";

export interface TranscriptLine {
  id: string;
  who: Speaker;
  text: string;
  cut?: boolean;
}

export interface Transcript {
  element: HTMLElement;
  set: (lines: readonly TranscriptLine[], current?: string | null) => void;
  setCurrent: (id: string | null) => void;
  reveal: () => void;
  lines: () => readonly TranscriptLine[];
}

const STICK_PX = 48;

export const createTranscript = (label = "Transcript"): Transcript => {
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
  let current: string | null = null;
  let all: readonly TranscriptLine[] = [];
  let pinned = true;
  const rows = new Map<string, { row: HTMLElement; body: HTMLElement }>();

  scroller.addEventListener("scroll", () => {
    pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= STICK_PX;
  });

  const build = (line: TranscriptLine) => {
    const body = el("p", { class: "nomi-transcript-text" });
    const row = el("div", { class: "nomi-transcript-line", data: { who: line.who, id: line.id } }, body);
    rows.set(line.id, { row, body });
    return row;
  };

  const set: Transcript["set"] = (lines, now = current) => {
    all = lines;
    current = now;
    const keep = new Set(lines.map((line) => line.id));
    for (const [id, entry] of rows) {
      if (!keep.has(id)) {
        entry.row.remove();
        rows.delete(id);
      }
    }
    let previous: HTMLElement | null = null;
    lines.forEach((line, n) => {
      const entry = rows.get(line.id);
      const row = entry?.row ?? build(line);
      const body = rows.get(line.id)?.body;
      if (body) body.textContent = line.cut === true ? `${line.text} …` : line.text;
      const first = line.who === "nomi" && (n === 0 || lines[n - 1]?.who !== "nomi");
      row.dataset["first"] = String(first);
      row.toggleAttribute("data-current", line.id === current);
      if (line.id === current) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
      let caption = row.querySelector(".nomi-transcript-name");
      if (first && !caption) {
        caption = el("span", { class: "nomi-transcript-name", text: "Nomi" });
        row.prepend(caption);
      } else if (!first && caption) {
        caption.remove();
      }
      const expected: Element | null = previous ? previous.nextElementSibling : list.firstElementChild;
      if (expected !== row) list.insertBefore(row, expected);
      previous = row;
    });
    if (pinned) scroller.scrollTop = scroller.scrollHeight;
  };

  return {
    element: scroller,
    set,
    setCurrent: (id) => {
      set(all, id);
    },
    reveal: () => {
      if (pinned) scroller.scrollTop = scroller.scrollHeight;
    },
    lines: () => all,
  };
};
