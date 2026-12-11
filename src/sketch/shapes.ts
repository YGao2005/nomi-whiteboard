export type ShapeKind = "thing" | "pen" | "rect" | "ellipse" | "diamond" | "arrow" | "line" | "text" | "note";

export type Point = [number, number];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Look {
  color: number;
  width: number;
  dashed: boolean;
  fill: number | null;
}

export interface Shape extends Box, Look {
  id: string;
  kind: ShapeKind;
  text: string;
  points: Point[];
  from: string | null;
  to: string | null;
  ink?: { slide: string; before: number };
  thing?: { slide: string; name: string; origin: Box };
}

export const WIDTHS = [1.5, 3, 5] as const;

export const TEXT_SIZE = 20;

export const LINE_KINDS: readonly ShapeKind[] = ["pen", "arrow", "line"];

export const BOXED_KINDS: readonly ShapeKind[] = ["rect", "ellipse", "diamond", "note"];

const GAP = 6;
const ARROW_REACH = 12;
const LINE_REACH = 8;

export const isLine = (shape: Pick<Shape, "kind">): boolean => LINE_KINDS.includes(shape.kind);

export const isBoxed = (shape: Pick<Shape, "kind">): boolean => BOXED_KINDS.includes(shape.kind);

export const boxOfPoints = (points: readonly Point[]): Box => {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

export const boxBetween = (a: Point, b: Point): Box => boxOfPoints([a, b]);

export const boundsOf = (shape: Shape): Box => (isLine(shape) ? boxOfPoints(shape.points) : shape);

export const unionOf = (boxes: readonly Box[]): Box | null => {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { x, y, w: right - x, h: bottom - y };
};

const centre = (box: Box): Point => [box.x + box.w / 2, box.y + box.h / 2];

const segmentDistance = (p: Point, a: Point, b: Point): number => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

const inside = (box: Box, p: Point, reach: number): boolean =>
  p[0] >= box.x - reach &&
  p[0] <= box.x + box.w + reach &&
  p[1] >= box.y - reach &&
  p[1] <= box.y + box.h + reach;

export const hits = (shape: Shape, p: Point, reach: number): boolean => {
  if (!isLine(shape)) return inside(shape, p, reach);
  return shape.points.some((point, n) => {
    const next = shape.points[n + 1];
    return next !== undefined && segmentDistance(p, point, next) <= reach + shape.width / 2;
  });
};

export const topmostAt = (shapes: readonly Shape[], p: Point, zoom: number): Shape | null => {
  const reach = LINE_REACH / zoom;
  for (let n = shapes.length - 1; n >= 0; n--) {
    const shape = shapes[n];
    if (shape && hits(shape, p, reach)) return shape;
  }
  return null;
};

export const targetAt = (shapes: readonly Shape[], p: Point, zoom: number, not: string): Shape | null => {
  const reach = ARROW_REACH / zoom;
  for (let n = shapes.length - 1; n >= 0; n--) {
    const shape = shapes[n];
    if (shape && shape.id !== not && !isLine(shape) && inside(shape, p, reach)) return shape;
  }
  return null;
};

const edgeToward = (shape: Shape, toward: Point): Point => {
  const [cx, cy] = centre(shape);
  const dx = toward[0] - cx;
  const dy = toward[1] - cy;
  if (dx === 0 && dy === 0) return [cx, cy];
  const rx = shape.w / 2 + GAP;
  const ry = shape.h / 2 + GAP;
  const scale =
    shape.kind === "ellipse"
      ? 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry))
      : shape.kind === "diamond"
        ? 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry)
        : Math.min(rx / Math.max(Math.abs(dx), 1e-9), ry / Math.max(Math.abs(dy), 1e-9));
  return [cx + dx * scale, cy + dy * scale];
};

export const attach = (arrow: Shape, byId: ReadonlyMap<string, Shape>): Shape => {
  const from = arrow.from === null ? undefined : byId.get(arrow.from);
  const to = arrow.to === null ? undefined : byId.get(arrow.to);
  const first = arrow.points[0];
  const last = arrow.points.at(-1);
  if (!first || !last || (!from && !to))
    return { ...arrow, from: from ? arrow.from : null, to: to ? arrow.to : null };
  const aim = (other: Shape | undefined, end: Point): Point => (other ? centre(other) : end);
  const start = from ? edgeToward(from, aim(to, last)) : first;
  const end = to ? edgeToward(to, aim(from, first)) : last;
  return { ...arrow, points: [start, end], from: from ? arrow.from : null, to: to ? arrow.to : null };
};

export const moved = (shape: Shape, dx: number, dy: number): Shape => ({
  ...shape,
  x: shape.x + dx,
  y: shape.y + dy,
  points: shape.points.map(([x, y]): Point => [x + dx, y + dy]),
});
