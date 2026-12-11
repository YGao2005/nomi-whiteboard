const BASE = { w: 1280, h: 720 };
const GAP = 80;
const SIDE = 40;
const TITLE = 86;
const TOP = 108;
const BOTTOM = 60;
const BOTTOM_ROOM = 75;

export interface Frame {
  w: number;
  h: number;
  things: number;
  cols: number;
  rows: number;
  room: { w: number; h: number };
}

export const namesOf = (brief: string): string[] =>
  [...brief.matchAll(/^- ([a-z0-9_-]+) \|/gm)].map((m) => m[1] ?? "");

export const frameFor = (things: number): Frame => {
  const n = Math.max(1, things);
  const w = n >= 5 ? 1920 : n === 4 ? 1600 : BASE.w;
  const h = (w * BASE.h) / BASE.w;
  const s = w / BASE.w;
  const usableW = w - 2 * Math.round(SIDE * s);
  const usableH = h - Math.round(TOP * s) - Math.round(BOTTOM_ROOM * s);
  const cols = Math.ceil(Math.sqrt((n * 16) / 9));
  const rows = Math.ceil(n / cols);
  return {
    w,
    h,
    things: n,
    cols,
    rows,
    room: {
      w: Math.floor((usableW - (cols - 1) * GAP) / cols),
      h: Math.floor((usableH - (rows - 1) * GAP) / rows),
    },
  };
};

const openBoard =
  "Your parts join PREVIOUS SLIDE, so the board keeps the size that its `slide(` call gave (1280 × 720 when it gave no `{ w, h }`). The board writes the slide title at the top left, in the top 86 px of the screen. Leave generous space between things.";

export const boardText = (brief: string): string => {
  if (/<brief\b[^>]*\bframe="open"/.test(brief)) return openBoard;
  const f = frameFor(namesOf(brief).length);
  const s = f.w / BASE.w;
  const start =
    f.w === BASE.w
      ? "The first block starts the slide with `slide(title, T, draw)`."
      : `The first block starts the slide with \`slide(title, T, draw, { w: ${f.w.toString()}, h: ${f.h.toString()} })\`. The screen shows the whole board scaled to ${(BASE.w / f.w).toFixed(2)}; tags keep their size on screen.`;
  return [
    `The board is ${f.w.toString()} × ${f.h.toString()} with background #fbfbf8.`,
    start,
    `The board writes the slide title at the top left, above y ${Math.round(TITLE * s).toString()}; the bottom ${Math.round(BOTTOM * s).toString()} px sits under the app's controls.`,
    `You will place ${f.things.toString()} things: each has about ${f.room.w.toString()} × ${f.room.h.toString()} px with ${GAP.toString()} px gaps (a grid of ${f.cols.toString()} × ${f.rows.toString()}; you need not use a grid).`,
    `Leave generous space between things: at least ${GAP.toString()} px, and draw each thing as large as its room allows.`,
  ].join(" ");
};
