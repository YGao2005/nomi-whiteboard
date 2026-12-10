import type { Area, Hit } from "../types";

export const RING_MS = 1600;
export const SLIDE_W = 1280;

const LOOP_MIN_PT = 24;
const LOOP_MIN_POINTS = 8;
const LOOP_GAP = 0.35;

export const boxOf = (points: [number, number][]): Area => {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

export const loopOf = (points: [number, number][]): [number, number][] | null => {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < LOOP_MIN_POINTS) return null;
  const box = boxOf(points);
  const size = Math.max(box.w, box.h);
  if (size < LOOP_MIN_PT) return null;
  return Math.hypot(last[0] - first[0], last[1] - first[1]) <= size * LOOP_GAP ? points : null;
};

export const circleWords = (hit: Hit): { thing: string; ask: string } => {
  if (hit.label !== null)
    return { thing: `the label "${hit.label}" of the ${hit.thing}`, ask: "What does it mean?" };
  return {
    thing: hit.part === null ? `the ${hit.thing}` : `the ${hit.part} of the ${hit.thing}`,
    ask: "What is it?",
  };
};

export const circleQuestion = (hit: Hit): string => {
  const { thing, ask } = circleWords(hit);
  return `I circled ${thing}. ${ask}`;
};

export const inWorld = (slide: Area, area: Area): Area => {
  const scale = slide.w / SLIDE_W;
  return { x: slide.x + area.x * scale, y: slide.y + area.y * scale, w: area.w * scale, h: area.h * scale };
};
