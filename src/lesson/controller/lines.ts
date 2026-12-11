import type { Area } from "../types";

export type PersonVia = "typed" | "voice" | "choice" | "drawing" | "circle";

export type NomiTag = "question" | "hint" | "summary";

export interface LessonLine {
  id: string;
  who: "nomi" | "person" | "note";
  text: string;
  at: number;
  slide: string | null;
  cut?: boolean;
  via?: PersonVia;
  tag?: NomiTag;
  thing?: string;
  ask?: string;
  area?: Area;
  ink?: [number, number][][];
}

export interface TurnTags {
  asked: ReadonlySet<number>;
  hinted: ReadonlySet<number>;
  wrapped: ReadonlySet<number>;
}

const TURN = /^t(\d+)-(\d+)$/;

export const lineId = (turn: number, index: number): string => `t${String(turn)}-${String(index)}`;

const turnOf = (line: LessonLine): number | null => {
  const found = TURN.exec(line.id);
  return found ? Number(found[1]) : null;
};

const tagOf = (turn: number, last: boolean, tags: TurnTags): NomiTag | undefined => {
  if (tags.wrapped.has(turn)) return "summary";
  if (tags.hinted.has(turn)) return "hint";
  if (last && tags.asked.has(turn)) return "question";
  return undefined;
};

export const chatLines = (
  lines: readonly LessonLine[],
  frames: readonly { id: string }[],
  tags: TurnTags,
): LessonLine[] =>
  lines.map((line, at) => {
    const turn = turnOf(line);
    if (line.who !== "nomi" || turn === null) return line;
    const drawn = frames.find((frame) => frame.id.startsWith(`t${String(turn)}s`));
    const next = lines[at + 1];
    const last = !next || turnOf(next) !== turn;
    const tag = tagOf(turn, last, tags);
    return { ...line, slide: drawn?.id ?? line.slide, ...(tag ? { tag } : {}) };
  });
