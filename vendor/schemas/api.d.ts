type Point = [number, number];
type Box = { x: number; y: number; w: number; h: number };
type Draw = (g: CanvasRenderingContext2D, t: number) => void;
type Side = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

type Frame = { w: number; h: number };

declare function slide(title: string, T: number, draw?: Draw, frame?: Frame): void;
declare function slide(title: string, T: number, frame: Frame): void;
declare function part(T: number, draw: Draw): void;
declare function thing(name: string, T: number, draw: Draw): void;
declare function remove(...names: string[]): void;
declare function keep(...names: string[]): void;
declare function clear(): void;
declare function view(box?: Box, T?: number, at?: number): void;
declare function view(target: "new" | "joined" | string | string[], pad?: number, T?: number, at?: number): void;

interface Picture extends Box {
  at(part: string): Point;
}

type Vec3 = [number, number, number];
type Shot = { at: Vec3; look: Vec3 };
type TagOptions = { color?: string; size?: number; side?: Side; id?: string; group?: string; chip?: boolean };
type Look = { transparent?: boolean; opacity?: number; flat?: boolean };

interface Place {
  (x: number, y: number, z: number): Point;
  tag(g: CanvasRenderingContext2D, text: string, at: Vec3 | Mesh3, opts?: TagOptions & { r?: number; own?: number; through?: boolean }): void;
  hidden(x: number, y: number, z: number, r?: number): boolean;
  box(x: number, y: number, z: number, r: number): Box;
  camera: unknown;
}

interface Mesh3 {
  position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
  rotation: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
  scale: { x: number; y: number; z: number; set(x: number, y: number, z: number): void; setScalar(s: number): void };
  visible: boolean;
  material: { opacity: number; color: { setHex(hex: number): void } };
}

interface Rod3 extends Mesh3 {
  aim(from: Vec3, to: Vec3): Rod3;
}

interface Stroke {
  readonly id: string;
  readonly kind: "dot" | "line" | "curve" | "polyline" | "circle" | "ellipse" | "triangle" | "rect" | "quad" | "polygon" | "loop";
  readonly closed: boolean;
  readonly len: number;
  readonly box: Box;
  readonly start: Point;
  readonly end: Point;
  readonly centre: Point;
  readonly fit: { a?: Point; b?: Point; angle?: number; length?: number; chord?: number; sag?: number; c?: Point; r?: number; rx?: number; ry?: number; area?: number; corners?: Point[] };
  at(u: number): Point;
  angle(u: number): number;
  offset(u: number, away: number): Point;
  near(p: Point): { u: number; p: Point; d: number };
  contains(p: Point): boolean;
  meet(points: Point[]): { p: Point; u: number } | null;
  path(g: CanvasRenderingContext2D, u0?: number, u1?: number, away?: number): void;
}

declare const K: {
  clamp(x: number): number;
  ease(s: number): number;
  lerp(a: number, b: number, s: number): number;
  seg(t: number, a: number, b: number): number;
  tag(g: CanvasRenderingContext2D, text: string, target: Point | Box, opts?: TagOptions): void;
  poly(g: CanvasRenderingContext2D, points: Point[]): void;
  head(g: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number): void;
  icon(g: CanvasRenderingContext2D | null, words: string, cx: number, cy: number, size?: "s" | "m" | "l", color?: string): Box;
  image(g: CanvasRenderingContext2D | null, name: string, cx: number, cy: number, h: number): Picture;
  picture(g: CanvasRenderingContext2D | null, what: string, parts: string[], cx: number, cy: number, h: number): Picture;
  readonly ink: readonly Stroke[] & { nearest(p: Point): { stroke: Stroke; u: number; p: Point; d: number } | null };
  scene: unknown;
  light: unknown;
  ambient: { intensity: number };
  ball(r: number, color: number, opts?: Look): Mesh3;
  rod(from: Vec3, to: Vec3, r: number, color: number, opts?: Look): Rod3;
  path(points: Vec3[], r: number, color: number, opts?: Look & { closed?: boolean }): Mesh3;
  arrow(from: Vec3, to: Vec3, color: number, r?: number, opts?: Look): Rod3;
  box(w: number, h: number, d: number, color: number, opts?: Look & { round?: number; edge?: number }): Mesh3;
  group(...parts: Mesh3[]): Mesh3;
  fly(camera: unknown, from: Shot, to: Shot, s: number): void;
  view3d(g: CanvasRenderingContext2D, camera: unknown, box: Box, opts?: { fixed?: boolean }): Place;
};

declare const THREE: unknown;
