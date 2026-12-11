export type Millis = number;

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CameraMode = "free" | "follow" | "present";

export type PersonState =
  "idle" | "gesture" | "text_edit" | "code_edit" | "html_active" | "panning" | "pointer_down" | "speaking";

export interface Signals {
  view: Area;
  zoom: number;
  target: Area;
  text_pt: number;
  unit_edge: boolean;
  voice: boolean;
  next_reveal: boolean;
  slide_step: boolean;
  reduce_motion: boolean;
  new_slide?: boolean;
  refit?: boolean;
}

export interface Move {
  target: Area;
  zoom: number;
  path: "pan" | "slide" | "long" | "fade";
  rho: number;
  ms: Millis;
  ease: "in_out" | "out";
  ring_ms: Millis;
  back_chip_ms: Millis;
}

export type Camera =
  { type: "move"; to: Move } | { type: "cue"; hold: boolean; pulse_after_ms: Millis } | { type: "stay" };

export interface Hit {
  thing: string;
  part: string | null;
  label: string | null;
  area: Area;
}

export interface Circle {
  hit: Hit | null;
  area: Area;
  question: string;
  near: string | null;
}

export interface Report {
  step?: number;
  view?: { x: number; y: number; w: number; h: number };
  ink?: unknown[];
  things?: unknown[];
  errors?: unknown[];
  checks?: { id: string; ok: boolean; step?: number | null; detail?: string | null }[];
  webgl?: boolean | null;
}

export interface PersonDiff {
  added: string[];
  changed: string[];
  removed: string[];
}

export type SketchKind = "pen" | "rect" | "ellipse" | "diamond" | "arrow" | "line" | "text" | "note";

export interface Sketch {
  id: string;
  kind: SketchKind;
  x: number;
  y: number;
  w: number;
  h: number;
  points?: [number, number][];
  text?: string;
  size?: number;
  color: number;
  width: number;
  dashed: boolean;
  fill?: number | null;
  from?: string | null;
  to?: string | null;
}

export interface FakeLearner {
  background?: string[];
  mastered?: string[];
  due?: string[];
  away_days?: number | null;
  weakest?: string[];
  placed?: string[];
}

export interface Plan {
  goal?: unknown;
  minutes?: number | null;
  mode?: string;
  module?: unknown;
  stages?: unknown[];
}

export interface Source {
  n: number;
  title: string;
  text: string;
}

export interface Brief {
  kind: string;
  [field: string]: unknown;
}

export interface ModelRequest {
  kind: string;
  lesson: string;
  board: string;
  did: string;
  sources: string;
  goal: string;
  module: string;
  minutes: string;
  memory: string;
  ink: boolean;
  look?: boolean;
}

export interface SlideDrawn {
  id: string;
  title: string;
  [field: string]: unknown;
}

export interface Event {
  type: string;
  [field: string]: unknown;
}

export interface Effect {
  type: string;
  [field: string]: unknown;
}

export type Lane = { lane: string; [field: string]: unknown };

export interface Snapshot {
  lane: Lane;
  session: { kind: string; [field: string]: unknown };
  session_id: string;
  [field: string]: unknown;
}

export type From = "person" | "model" | "timer";

export interface Step {
  event: Event;
  lane: Lane;
  session: string;
  t: Millis;
  from: From;
}

export interface Action {
  turn: number;
  mark: string;
  json: string;
}

export interface Chat {
  role: string;
  system: string;
  user: string;
  image?: string;
}

export interface ModelCall {
  turn: number;
  brief: Brief;
  request: ModelRequest;
  chat: Chat | null;
}

export type Out =
  { step: Omit<Step, "from"> } | { action: Action } | { call: ModelCall } | { effect: Effect };

export interface Repair {
  slide: string;
  step: number;
  turn: number;
  system: string;
  user: string;
  before: number;
}

export interface Reported {
  known: boolean;
  out: Out[];
  repair: { ask: Repair; chat: Chat } | null;
}

export interface Pushed {
  out: Out[];
  open: boolean;
}

export interface LessonStartWeb {
  kind: string;
  concept: string;
  conceptual?: boolean;
  pace: "now" | "quiet" | "speech";
  learner?: FakeLearner;
  sources?: Source[];
  plan?: Plan | undefined;
  session_id?: string;
  webgl?: boolean;
  reader?: "tags" | "sniff";
}

export interface PromptPack {
  id: string;
  topics: string[];
  prompt: string;
}

export interface PromptAssets {
  template: string;
  api: string;
  packs: PromptPack[];
}

export interface LessonView {
  view: [number, number, number, number];
  focus: [number, number, number, number] | null;
}

export interface TapeAt {
  clip: number;
  word: number;
}

export interface TapeSpot {
  turn: number;
  unit: number;
  mark: string;
  word: number;
}

export interface LogLine {
  t: Millis;
  from: From;
  event: Event;
  lane: Lane;
  session: string;
  effects: Effect[];
}

export type Fixtures = [kind: string, text: string][];
