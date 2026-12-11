import type { PersonDiff, Sketch } from "../lesson/types";
import { boxOfPoints, isLine, TEXT_SIZE, WIDTHS, type Shape } from "./shapes";

export const CORE_COLORS = [0x000000, 0xd1242f, 0xbf8700, 0x0b5cd5] as const;

export const labelId = (id: string): string => `${id}-label`;

export const toSketches = (shape: Shape): Sketch[] => {
  if (shape.kind === "thing") return [];
  const look = {
    color: CORE_COLORS[shape.color] ?? 0,
    width: WIDTHS[shape.width] ?? WIDTHS[1],
    dashed: shape.dashed,
    fill: shape.fill === null ? null : (CORE_COLORS[shape.fill] ?? null),
  };
  if (isLine(shape)) {
    const box = boxOfPoints(shape.points);
    return [
      {
        id: shape.id,
        kind: shape.kind,
        ...box,
        points: shape.points,
        ...look,
        ...(shape.kind === "arrow" ? { from: shape.from, to: shape.to } : {}),
      },
    ];
  }
  const box = { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
  if (shape.kind === "text" || shape.kind === "note") {
    return [{ id: shape.id, kind: shape.kind, ...box, text: shape.text, size: TEXT_SIZE, ...look }];
  }
  const main: Sketch = { id: shape.id, kind: shape.kind, ...box, ...look };
  if (shape.text.trim() === "") return [main];
  return [
    main,
    { id: labelId(shape.id), kind: "text", ...box, text: shape.text, size: TEXT_SIZE, ...look, fill: null },
  ];
};

export interface CoreChange {
  put: Sketch[];
  diff: PersonDiff;
}

export const coreChange = (
  before: ReadonlyMap<string, Shape | null>,
  after: ReadonlyMap<string, Shape | null>,
): CoreChange => {
  const put: Sketch[] = [];
  const diff: PersonDiff = { added: [], changed: [], removed: [] };
  const ids = new Set([...before.keys(), ...after.keys()]);
  const rank = (id: string): number => {
    const shape = after.get(id) ?? before.get(id);
    return shape && isLine(shape) ? 1 : 0;
  };
  for (const id of [...ids].sort((a, b) => rank(a) - rank(b))) {
    const was = before.get(id) ?? null;
    const now = after.get(id) ?? null;
    const wasIds = was ? toSketches(was).map((sketch) => sketch.id) : [];
    const sketches = now ? toSketches(now) : [];
    put.push(...sketches);
    for (const sketch of sketches) (wasIds.includes(sketch.id) ? diff.changed : diff.added).push(sketch.id);
    for (const gone of wasIds) if (!sketches.some((sketch) => sketch.id === gone)) diff.removed.push(gone);
  }
  return { put, diff };
};
