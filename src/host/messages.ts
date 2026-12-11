export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Stroke {
  id: string;
  before: number;
  pts: [number, number][];
}

export interface Arranged {
  moved: Record<string, [number, number]>;
  gone: string[];
}

export interface Slide {
  v: 1;
  parts: string[];
  packs: string[];
  seed: number;
  before?: string[];
  ink?: Stroke[];
  arranged?: Arranged;
}

export interface Size {
  w: number;
  h: number;
}

export interface Turn {
  dx: number;
  dy: number;
  px: number;
  py: number;
  dz: number;
}

export type ToPage =
  | { cmd: "load"; id: number; slide: Slide; floorPt: number; viewPt: Size; backing: number; motion: boolean }
  | { cmd: "add"; id: number; parts?: string[]; ink?: Stroke[] }
  | { cmd: "play"; id: number; step: number; speed?: number; within?: number }
  | { cmd: "show"; id: number; step: number; keep?: boolean }
  | { cmd: "snapshot"; id: number }
  | ({ cmd: "orbit"; id: number; end?: boolean; reset?: boolean } & Partial<Turn>);

export interface ReportError {
  step: number;
  kind: "throw" | "unknown-asset" | "runaway" | "crash" | "no-webgl" | "blocked" | "capped" | "skipped";
  message: string;
}

export interface ReportCheck {
  id: string;
  ok: boolean;
  step?: number;
  detail?: string;
}

export interface ReportThing {
  name: string;
  kind: "ink" | "icon" | "image" | "3d";
  step: number;
  box: Box;
  turnable?: boolean;
}

export interface Report {
  v: 1;
  step: number;
  size: Size;
  view: Box;
  views: Box[];
  things: ReportThing[];
  errors: ReportError[];
  checks: ReportCheck[];
  webgl: boolean;
}

export type ToHost =
  | { cmd: "ready"; webgl: boolean }
  | { cmd: "report"; id: number; report: Report }
  | { cmd: "played"; id: number; step: number }
  | { cmd: "snapshot"; id: number; png: string };

export interface BoardPage {
  receive(message: ToPage): void;
  onmessage: ((message: ToHost) => void) | null;
  stats: { starts: number };
  pixels(): Promise<{ data: Uint8ClampedArray; width: number; height: number }>;
  test: {
    paths(): Promise<{ things: { name: string; step: number; paths: unknown[] }[]; ink: unknown[] }>;
  };
}
