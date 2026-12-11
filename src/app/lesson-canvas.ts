import { SceneOrbit, type Scene } from "../canvas/orbit";
import type { Camera, Room, Viewport } from "../canvas/viewport";
import { BOARD_SIZE, SLOT_W } from "../canvas/slots";
import { shrink } from "../lesson/controller/look";
import type { BoardHost, Played } from "../host/board-host";
import type { Arranged, Report, ReportThing, Slide, Stroke } from "../host/messages";
import { toFrame } from "../lesson/controller/circle";
import type { Cue, LessonBoard, SlideStage } from "../lesson/controller/ports";
import type { Area, Move } from "../lesson/types";
import { SketchBoard, type Change } from "../sketch/board";
import { boundsOf, boxOfPoints, unionOf, type Box, type Point, type Shape } from "../sketch/shapes";
import { SketchLayer } from "../sketch/layer";

export const LABEL_H = 56;
const CUE_MARGIN = 12;
const FIT_SHARE = 5 / 6;
const SETTLED_PX = 8;
const GRID = 20;
const GRID_SMALLEST = 12;

interface Slot {
  id: string;
  n: number;
  title: string;
  index: number;
  label: HTMLElement;
  frame: HTMLElement;
  picture: HTMLImageElement | null;
  strokes: Stroke[];
  sent: Set<string>;
  report: Report | null;
}

const OPEN_ROOM: Room = { top: -Infinity, bottom: Infinity, avoid: [] };

export type ZoomMove = "out" | "in" | "actual" | "fit" | "selection";

export class LessonCanvas implements LessonBoard, SlideStage {
  following = true;
  onUserMove: (() => void) | null = null;
  onDrift: ((pan: number, zoomRatio: number) => void) | null = null;
  onCue: (() => void) | null = null;
  onZoom: ((zoom: number) => void) | null = null;
  room: () => Room = () => OPEN_ROOM;
  private readonly slots = new Map<string, Slot>();
  private readonly frame: HTMLIFrameElement;
  private shown: string | null = null;
  private mounted = false;
  private fittedWith: Room = OPEN_ROOM;
  private rings = new Set<HTMLElement>();
  private cue: { button: HTMLButtonElement; target: Area } | null = null;
  private pulse: ReturnType<typeof setTimeout> | undefined;
  private revealTimer: ReturnType<typeof setTimeout> | undefined;
  private lastStep = -1;
  private holding = false;
  private title: HTMLElement | null = null;
  private slideView: Area = { x: 0, y: 0, w: BOARD_SIZE.w, h: BOARD_SIZE.h };
  private ink: {
    svg: SVGSVGElement;
    line: SVGPolylineElement;
    points: [number, number][];
    pointer: number;
  } | null = null;
  private strokeCount = 0;
  pen = false;
  private mode = "select";
  private readonly orbit: SceneOrbit;
  readonly sketches = new SketchBoard();
  readonly sketch: SketchLayer;
  private readonly things = new Map<string, { slide: string; name: string; origin: Box }>();
  onPen: ((down: boolean) => void) | null = null;
  onStroke: ((slide: string, stroke: Stroke) => void) | null = null;
  onRedraw: ((slide: string, person: Pick<Slide, "ink" | "arranged">) => void) | null = null;
  onDrawing: ((what: "started" | "inked") => void) | null = null;

  constructor(
    private readonly viewport: Viewport,
    private readonly host: BoardHost,
  ) {
    this.frame = host.element;
    Object.assign(this.frame.style, {
      position: "absolute",
      top: "0",
      left: "0",
      pointerEvents: "none",
      visibility: "hidden",
    });
    let sized = viewport.element.getBoundingClientRect();
    new ResizeObserver(() => {
      const next = viewport.element.getBoundingClientRect();
      if (next.width === sized.width && next.height === sized.height) return;
      sized = next;
      if (this.following) this.refit();
    }).observe(viewport.element);
    viewport.panOnDrag = true;
    viewport.element.dataset["drag"] = "select";
    this.orbit = new SceneOrbit(viewport, host, {
      scenes: () => this.scenes(),
      claims: (at) => this.sketch.claims(at),
      listening: () => this.mode === "select",
      clicked: (at) => {
        this.sketch.pick(at);
      },
      settled: (report) => {
        this.noted(report);
      },
    });
    this.sketch = new SketchLayer(viewport, this.sketches);
    this.sketch.onPen = (down) => {
      this.onPen?.(down);
    };
    viewport.world.append(this.sketch.element);
    this.sketches.subscribe((change) => {
      this.syncInk(change);
      this.syncThings(change);
    });
    this.sketch.findThing = (at) => this.thingAt(at);
    viewport.element.classList.add("nomi-grid");
    this.paintGrid();
    viewport.element.addEventListener("pointerdown", (event) => {
      this.inkDown(event);
    });
    viewport.element.addEventListener("pointermove", (event) => {
      this.inkMove(event);
    });
    viewport.element.addEventListener("pointerup", (event) => {
      this.inkUp(event);
    });
    viewport.element.addEventListener("pointercancel", (event) => {
      this.inkUp(event);
    });
    viewport.onDrift = (pan, zoomRatio) => {
      this.onDrift?.(pan, zoomRatio);
    };
    new MutationObserver(() => {
      this.onZoom?.(viewport.view.zoom);
      this.paintGrid();
      this.placeCue();
      this.orbit.place();
    }).observe(viewport.element, { attributes: true, attributeFilter: ["data-zoom", "data-x", "data-y"] });
  }

  private paintGrid(): void {
    const { x, y, zoom } = this.viewport.view;
    let gap = GRID;
    while (gap * zoom < GRID_SMALLEST) gap *= 2;
    const size = gap * zoom;
    const style = this.viewport.element.style;
    style.backgroundSize = `${size.toString()}px ${size.toString()}px`;
    style.backgroundPosition = `${(x % size).toString()}px ${(y % size).toString()}px`;
  }

  async ready(): Promise<void> {
    if (!this.mounted) {
      this.viewport.world.append(this.frame);
      this.mounted = true;
    }
    await this.host.ready();
  }

  get webgl(): boolean {
    return this.host.webgl;
  }

  view(): Area {
    const { x, y, zoom } = this.viewport.view;
    const clear = this.clear(this.room());
    return { x: (clear.x - x) / zoom, y: (clear.y - y) / zoom, w: clear.w / zoom, h: clear.h / zoom };
  }

  zoom(): number {
    return this.viewport.view.zoom;
  }

  slideArea(slides: string[]): Area | null {
    const boxes = slides.flatMap((id) => {
      const slot = this.slots.get(id);
      return slot ? [this.box(slot.index)] : [];
    });
    return boxes.reduce<Area | null>((all, box) => (all ? union(all, box) : box), null);
  }

  showTitle(text: string): void {
    if (this.title || this.slots.size > 0 || text === "") return;
    const card = document.createElement("div");
    card.className = "slot-title";
    card.textContent = text;
    Object.assign(card.style, {
      width: `${BOARD_SIZE.w.toString()}px`,
      height: `${BOARD_SIZE.h.toString()}px`,
    });
    this.viewport.world.append(card);
    this.title = card;
    this.flyTo(this.box(0));
  }

  placeSlide(id: string, n: number, title: string): void {
    const known = this.slots.get(id);
    if (known) {
      known.n = n;
      known.title = title;
      known.label.textContent = `${n.toString()}. ${title}`;
      return;
    }
    const index = this.slots.size;
    const label = document.createElement("div");
    label.className = "slot-label";
    label.textContent = `${n.toString()}. ${title}`;
    label.style.left = `${(index * SLOT_W).toString()}px`;
    const frame = document.createElement("div");
    frame.className = "slot-frame";
    Object.assign(frame.style, {
      left: `${(index * SLOT_W).toString()}px`,
      width: `${BOARD_SIZE.w.toString()}px`,
      height: `${BOARD_SIZE.h.toString()}px`,
    });
    this.viewport.world.append(label, frame);
    this.slots.set(id, {
      id,
      n,
      title,
      index,
      label,
      frame,
      picture: null,
      strokes: [],
      sent: new Set(),
      report: null,
    });
  }

  run(move: Move): Promise<void> {
    const goal = this.camera(move.target);
    const now = this.viewport.view;
    if (Math.hypot(goal.x - now.x, goal.y - now.y) < 1 && Math.abs(goal.zoom - now.zoom) < 0.001) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.viewport.flyTo(goal, resolve);
    });
  }

  showCue(cue: Cue | null): void {
    this.viewport.element.dataset["cue"] = cue ? cue.label : "";
    clearTimeout(this.pulse);
    if (!cue) {
      this.cue?.button.remove();
      this.cue = null;
      return;
    }
    const button = this.cue?.button ?? this.cueButton();
    button.textContent = cue.label;
    button.dataset["hold"] = String(cue.hold);
    button.classList.remove("nomi-cue-pulse");
    this.cue = { button, target: cue.target };
    this.placeCue();
    this.pulse = setTimeout(() => {
      button.classList.add("nomi-cue-pulse");
    }, cue.pulseAfterMs);
  }

  private cueButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "nomi-cue";
    button.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    button.addEventListener("click", () => {
      this.onCue?.();
    });
    this.viewport.element.append(button);
    return button;
  }

  private placeCue(): void {
    if (!this.cue) return;
    const { button, target } = this.cue;
    const { x, y, zoom } = this.viewport.view;
    const clear = this.clear(this.room());
    const centre = { x: clear.x + clear.w / 2, y: clear.y + clear.h / 2 };
    const dx = x + (target.x + target.w / 2) * zoom - centre.x;
    const dy = y + (target.y + target.h / 2) * zoom - centre.y;
    button.dataset["side"] =
      Math.abs(dx) * clear.h > Math.abs(dy) * clear.w ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down";
    const reachX = clear.w / 2 - button.offsetWidth / 2 - CUE_MARGIN;
    const reachY = clear.h / 2 - button.offsetHeight / 2 - CUE_MARGIN;
    const along = Math.min(reachX / Math.max(Math.abs(dx), 1e-6), reachY / Math.max(Math.abs(dy), 1e-6), 1);
    button.style.left = `${(centre.x + dx * along - button.offsetWidth / 2).toString()}px`;
    button.style.top = `${(centre.y + dy * along - button.offsetHeight / 2).toString()}px`;
  }

  ring(area: Area, ms: number, muted: boolean): void {
    const ring = document.createElement("div");
    ring.className = muted ? "nomi-ring nomi-ring-muted" : "nomi-ring";
    Object.assign(ring.style, {
      left: `${area.x.toString()}px`,
      top: `${area.y.toString()}px`,
      width: `${area.w.toString()}px`,
      height: `${area.h.toString()}px`,
    });
    this.viewport.world.append(ring);
    this.rings.add(ring);
    setTimeout(() => {
      ring.remove();
      this.rings.delete(ring);
    }, ms);
  }

  dim(slides: string[], on: boolean): void {
    for (const id of slides) this.slots.get(id)?.label.classList.toggle("slot-dim", on);
  }

  removeSlides(ids: string[]): void {
    for (const id of ids) {
      const slot = this.slots.get(id);
      if (!slot) continue;
      slot.label.remove();
      slot.frame.remove();
      slot.picture?.remove();
      this.slots.delete(id);
      if (this.shown === id) this.shown = null;
    }
  }

  undoPerson(): void {
    return;
  }

  drawnArea(): Area | null {
    const slot = this.shown === null ? undefined : this.slots.get(this.shown);
    const fresh = slot?.strokes.filter((stroke) => !slot.sent.has(stroke.id)) ?? [];
    if (!slot || fresh.length === 0) return null;
    const points = fresh.flatMap((stroke) => stroke.pts);
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return {
      x: slot.index * SLOT_W + left,
      y: top,
      w: Math.max(...xs) - left,
      h: Math.max(...ys) - top,
    };
  }

  liveInk(): [number, number][][] {
    return this.ink ? [this.ink.points] : [];
  }

  async look(): Promise<string | null> {
    if (this.shown === null) return null;
    return shrink(await this.host.snapshot());
  }

  submitInk(): void {
    const slot = this.shown === null ? undefined : this.slots.get(this.shown);
    if (slot) for (const stroke of slot.strokes) slot.sent.add(stroke.id);
  }

  setTool(tool: string): void {
    this.pen = tool === "draw";
    this.sketch.setTool(tool);
    const kind = this.sketch.kind;
    const mode = this.pen
      ? "pen"
      : tool === "eraser"
        ? "erase"
        : kind === "text"
          ? "text"
          : kind
            ? "shape"
            : tool === "hand"
              ? "pan"
              : "select";
    this.mode = mode;
    this.viewport.panOnDrag = mode === "pan" || mode === "select";
    this.viewport.element.dataset["drag"] = mode;
  }

  private scenes(): Scene[] {
    const slot = this.shown === null ? undefined : this.slots.get(this.shown);
    if (!slot?.report || this.frame.style.visibility === "hidden") return [];
    const left = slot.index * SLOT_W;
    return slot.report.things
      .filter((thing) => thing.kind === "3d" && thing.turnable === true && !thing.name.startsWith("#"))
      .map((thing) => ({ x: left + thing.box.x, y: thing.box.y, w: thing.box.w, h: thing.box.h }));
  }

  private slidePoint(event: PointerEvent, index: number): [number, number] | null {
    const rect = this.viewport.element.getBoundingClientRect();
    const { x, y, zoom } = this.viewport.view;
    const px = (event.clientX - rect.left - x) / zoom - index * SLOT_W;
    const py = (event.clientY - rect.top - y) / zoom;
    if (px < 0 || py < 0 || px > BOARD_SIZE.w || py > BOARD_SIZE.h) return null;
    return [Math.round(px * 10) / 10, Math.round(py * 10) / 10];
  }

  private inkDown(event: PointerEvent): void {
    if (!this.pen || event.button !== 0 || this.ink || this.shown === null) return;
    const slot = this.slots.get(this.shown);
    if (!slot) return;
    const point = this.slidePoint(event, slot.index);
    if (!point) return;
    event.preventDefault();
    this.viewport.element.setPointerCapture(event.pointerId);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${BOARD_SIZE.w.toString()} ${BOARD_SIZE.h.toString()}`);
    svg.setAttribute("class", "nomi-ink");
    Object.assign(svg.style, {
      position: "absolute",
      left: `${(slot.index * SLOT_W).toString()}px`,
      top: "0",
      width: `${BOARD_SIZE.w.toString()}px`,
      height: `${BOARD_SIZE.h.toString()}px`,
      pointerEvents: "none",
      overflow: "visible",
    });
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "#1d2330");
    line.setAttribute("stroke-width", "3");
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("stroke-linejoin", "round");
    svg.append(line);
    this.viewport.world.append(svg);
    this.ink = { svg, line, points: [point], pointer: event.pointerId };
    line.setAttribute("points", point.join(","));
    this.onPen?.(true);
  }

  private inkMove(event: PointerEvent): void {
    const ink = this.ink;
    if (!ink || ink.pointer !== event.pointerId || this.shown === null) return;
    const slot = this.slots.get(this.shown);
    if (!slot) return;
    const point = this.slidePoint(event, slot.index);
    if (!point) return;
    const last = ink.points[ink.points.length - 1];
    if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) < 1.5) return;
    ink.points.push(point);
    ink.line.setAttribute("points", ink.points.map((p) => p.join(",")).join(" "));
  }

  private inkUp(event: PointerEvent): void {
    const ink = this.ink;
    if (!ink || ink.pointer !== event.pointerId) return;
    this.ink = null;
    this.onPen?.(false);
    const id = this.shown;
    const slot = id === null ? undefined : this.slots.get(id);
    if (!slot || id === null || ink.points.length < 2) {
      ink.svg.remove();
      return;
    }
    const pts = decimate(ink.points, 300);
    const stroke: Stroke = {
      id: `L${(++this.strokeCount).toString()}`,
      before: Math.max(this.lastStep + 1, 0),
      pts,
    };
    slot.strokes.push(stroke);
    const framed = { ...stroke, pts: toFrame(this.slideView, pts) };
    this.host.addInk([framed]);
    this.sketches.put([this.penShape(slot, stroke)]);
    this.onStroke?.(id, framed);
    this.host
      .show(Math.max(this.lastStep, 0), { keep: true })
      .then(() => {
        ink.svg.remove();
      })
      .catch(() => undefined);
  }

  private penShape(slot: Slot, stroke: Stroke): Shape {
    const points = stroke.pts.map(([x, y]): Point => [slot.index * SLOT_W + x, y]);
    return {
      id: stroke.id,
      kind: "pen",
      ...boxOfPoints(points),
      color: 0,
      width: 1,
      dashed: false,
      fill: null,
      text: "",
      points,
      from: null,
      to: null,
      ink: { slide: slot.id, before: stroke.before },
    };
  }

  private noted<T extends Report>(report: T): T {
    this.slideView = report.view;
    const slot = this.shown === null ? undefined : this.slots.get(this.shown);
    if (slot) slot.report = report;
    return report;
  }

  private thingAt(at: Point): Shape | null {
    const slot = this.shown === null ? undefined : this.slots.get(this.shown);
    if (!slot?.report) return null;
    const left = slot.index * SLOT_W;
    const found = [...slot.report.things]
      .reverse()
      .find(
        (thing) =>
          !thing.name.startsWith("#") &&
          at[0] >= left + thing.box.x &&
          at[0] <= left + thing.box.x + thing.box.w &&
          at[1] >= thing.box.y &&
          at[1] <= thing.box.y + thing.box.h,
      );
    if (!found) return null;
    const box = { x: left + found.box.x, y: found.box.y, w: found.box.w, h: found.box.h };
    const id = `thing:${slot.id}:${found.name}`;
    if (!this.things.has(id)) this.things.set(id, { slide: slot.id, name: found.name, origin: box });
    return this.sketches.adopt({
      id,
      kind: "thing",
      ...box,
      color: 0,
      width: 1,
      dashed: false,
      fill: null,
      text: found.name,
      points: [],
      from: null,
      to: null,
      thing: { slide: slot.id, name: found.name, origin: box },
    });
  }

  private syncThings(change: Change): void {
    const slides = new Set<string>();
    for (const [id, shape] of change.after) {
      const thing = (shape ?? change.before.get(id) ?? null)?.thing;
      if (thing) slides.add(thing.slide);
    }
    for (const slide of slides) {
      const arranged: Arranged = { moved: {}, gone: [] };
      for (const [id, origin] of this.things) {
        if (origin.slide !== slide) continue;
        const now = this.sketches.get(id);
        if (!now) arranged.gone.push(origin.name);
        else if (now.x !== origin.origin.x || now.y !== origin.origin.y) {
          arranged.moved[origin.name] = [now.x - origin.origin.x, now.y - origin.origin.y];
        }
      }
      this.onRedraw?.(slide, { arranged });
    }
  }

  private syncInk(change: Change): void {
    const touched = new Set<string>();
    for (const [id, shape] of change.after) {
      const pen = shape ?? change.before.get(id) ?? null;
      if (pen?.kind !== "pen" || !pen.ink) continue;
      const slot = this.slots.get(pen.ink.slide);
      if (!slot) continue;
      const has = slot.strokes.some((stroke) => stroke.id === id);
      if (shape && !has) {
        slot.strokes.push({
          id,
          before: pen.ink.before,
          pts: shape.points.map(([x, y]): [number, number] => [x - slot.index * SLOT_W, y]),
        });
        touched.add(slot.id);
      } else if (!shape && has) {
        slot.strokes = slot.strokes.filter((stroke) => stroke.id !== id);
        touched.add(slot.id);
      }
    }
    for (const id of touched)
      this.onRedraw?.(id, {
        ink: (this.slots.get(id)?.strokes ?? []).map((stroke) => ({
          ...stroke,
          pts: toFrame(this.slideView, stroke.pts),
        })),
      });
  }

  async load(slide: Slide, options: { motion?: boolean; id?: string } = {}): Promise<Report> {
    this.onDrawing?.("started");
    const id = options.id ?? `slide-${(this.slots.size + 1).toString()}`;
    if (!this.slots.has(id)) this.placeSlide(id, this.slots.size + 1, "");
    await this.keepPicture();
    this.cover();
    this.lastStep = -1;
    const slot = this.slots.get(id);
    if (slot) {
      this.frame.style.left = `${(slot.index * SLOT_W).toString()}px`;
    }
    this.orbit.forget();
    this.holding = this.shown === id;
    this.shown = id;
    this.sketches.seal(
      this.sketches
        .list()
        .filter(
          (shape) => (shape.ink ?? shape.thing) !== undefined && (shape.ink ?? shape.thing)?.slide !== id,
        )
        .map((shape) => shape.id),
    );
    for (const [thing, at] of this.things) if (at.slide !== id) this.things.delete(thing);
    for (const other of this.slots.values()) other.frame.dataset["current"] = String(other.id === id);
    return this.noted(
      await this.host.load(slide, options.motion === undefined ? {} : { motion: options.motion }),
    );
  }

  private cover(): void {
    this.frame.style.visibility = "hidden";
    clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => {
      this.reveal();
    }, 2500);
  }

  private reveal(): void {
    this.title?.remove();
    this.title = null;
    this.holding = false;
    clearTimeout(this.revealTimer);
    this.frame.style.visibility = "visible";
  }

  add(parts: string[]): void {
    this.onDrawing?.("started");
    this.host.add(parts);
  }

  async play(
    step: number,
    options: { speed?: number; within?: number; onPlaced?: () => void } = {},
  ): Promise<Played> {
    if (!this.holding) this.reveal();
    const { onPlaced, ...pen } = options;
    const placed = () => {
      this.onDrawing?.("inked");
      requestAnimationFrame(() => {
        this.reveal();
        onPlaced?.();
      });
    };
    this.orbit.forget();
    const played = await this.host.play(step, { ...pen, onPlaced: placed });
    this.noted(played.report);
    this.reveal();
    this.lastStep = step;
    return played;
  }

  async show(step: number): Promise<Report> {
    this.orbit.forget();
    const report = this.noted(await this.host.show(step));
    this.onDrawing?.("inked");
    this.lastStep = step;
    this.reveal();
    return report;
  }

  get shownThings(): readonly ReportThing[] {
    const slot = this.shown === null ? undefined : this.slots.get(this.shown);
    return slot?.report?.things ?? [];
  }

  async picture(): Promise<Blob | null> {
    await this.keepPicture();
    const kept = [...this.slots.values()]
      .sort((a, b) => a.index - b.index)
      .flatMap((slot) => (slot.picture ? [{ slot, picture: slot.picture }] : []));
    if (kept.length === 0) return null;
    const pad = 48;
    const canvas = document.createElement("canvas");
    canvas.width = pad * 2 + kept.length * BOARD_SIZE.w + (kept.length - 1) * (SLOT_W - BOARD_SIZE.w);
    canvas.height = pad * 2 + LABEL_H + BOARD_SIZE.h;
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.font = "500 24px Inter, sans-serif";
    for (const [k, { slot, picture }] of kept.entries()) {
      const x = pad + k * SLOT_W;
      g.fillStyle = "#65645e";
      g.fillText(slot.label.textContent, x, pad + 28);
      g.drawImage(picture, x, pad + LABEL_H, BOARD_SIZE.w, BOARD_SIZE.h);
    }
    return new Promise((resolve) => {
      canvas.toBlob(resolve, "image/png");
    });
  }

  zoomBy(move: ZoomMove): void {
    const rect = this.viewport.element.getBoundingClientRect();
    const x = rect.width / 2;
    const y = rect.height / 2;
    if (move === "fit" || move === "selection") {
      this.viewport.flyTo(this.camera(this.everything(move === "selection")));
    } else if (move === "actual") {
      this.viewport.zoomAt(1 / this.viewport.view.zoom, x, y);
    } else {
      this.viewport.zoomAt(move === "in" ? 1.25 : 0.8, x, y);
    }
    if (move === "in" || move === "out" || move === "actual") this.dropFollow();
  }

  follow(on: boolean): void {
    this.following = on;
    if (on) this.refit();
  }

  refit(): void {
    const current = this.shown === null ? undefined : this.slots.get(this.shown);
    if (current) this.flyTo(this.box(current.index));
  }

  private dropFollow(): void {
    this.following = false;
    this.onUserMove?.();
  }

  private everything(onlyCurrent: boolean): Area {
    const current = this.shown === null ? undefined : this.slots.get(this.shown);
    const chosen = unionOf(
      this.sketch.selected.flatMap((id) => {
        const shape = this.sketches.get(id);
        return shape ? [boundsOf(shape)] : [];
      }),
    );
    if (onlyCurrent && chosen) return chosen;
    if (onlyCurrent && current) return this.box(current.index);
    const last = Math.max(this.slots.size - 1, 0);
    return { x: 0, y: -LABEL_H, w: last * SLOT_W + BOARD_SIZE.w, h: BOARD_SIZE.h + LABEL_H };
  }

  private box(index: number): Area {
    return { x: index * SLOT_W, y: 0, w: BOARD_SIZE.w, h: BOARD_SIZE.h };
  }

  private flyTo(box: Area): void {
    this.viewport.flyTo(this.camera(box));
  }

  roomMoved(): boolean {
    const now = this.room();
    const used = this.fittedWith;
    const near = (a: number, b: number) => Math.abs(a - b) < SETTLED_PX;
    return !(
      near(now.top, used.top) &&
      now.avoid.length === used.avoid.length &&
      now.avoid.every((area, i) => {
        const was = used.avoid[i];
        return (
          was !== undefined &&
          near(area.x, was.x) &&
          near(area.y, was.y) &&
          near(area.w, was.w) &&
          near(area.h, was.h)
        );
      })
    );
  }

  private clear(room: Room): Area {
    const rect = this.viewport.element.getBoundingClientRect();
    const top = Math.min(Math.max(room.top - rect.top, 0), rect.height - 1);
    const bottom = Math.max(Math.min(room.bottom - rect.top, rect.height), top + 1);
    return { x: 0, y: top, w: Math.max(rect.width, 1), h: bottom - top };
  }

  private camera(box: Area): Camera {
    const room = this.room();
    this.fittedWith = room;
    const clear = this.clear(room);
    const rect = this.viewport.element.getBoundingClientRect();
    const centre = { x: clear.x + clear.w / 2, y: clear.y + clear.h / 2 };
    const avoid = room.avoid.map((area) => ({ ...area, x: area.x - rect.left, y: area.y - rect.top }));
    const zoom = avoid.reduce(
      (most, area) => clearOf(area, centre, box, most),
      Math.min((clear.w * FIT_SHARE) / box.w, (clear.h * FIT_SHARE) / box.h, 1),
    );
    return {
      zoom,
      x: centre.x - (box.x + box.w / 2) * zoom,
      y: centre.y - (box.y + box.h / 2) * zoom,
    };
  }

  private async keepPicture(): Promise<void> {
    const id = this.shown;
    if (id === null) return;
    const slot = this.slots.get(id);
    if (!slot) return;
    const picture = document.createElement("img");
    picture.src = await this.host.snapshot();
    picture.alt = slot.title;
    picture.className = "slot-picture";
    Object.assign(picture.style, {
      left: `${(slot.index * SLOT_W).toString()}px`,
      width: `${BOARD_SIZE.w.toString()}px`,
      height: `${BOARD_SIZE.h.toString()}px`,
    });
    await picture.decode().catch(() => undefined);
    this.viewport.world.insertBefore(picture, this.frame);
    slot.picture?.remove();
    slot.picture = picture;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
  }
}

const decimate = (points: [number, number][], most: number): [number, number][] => {
  if (points.length <= most) return points;
  const step = (points.length - 1) / (most - 1);
  return Array.from({ length: most }, (_, n) => points[Math.round(n * step)] as [number, number]);
};

const union = (a: Area, b: Area): Area => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

const clearOf = (area: Area, centre: { x: number; y: number }, box: Area, zoom: number): number => {
  const halfW = (box.w * zoom) / 2;
  const halfH = (box.h * zoom) / 2;
  const apart =
    centre.x + halfW <= area.x ||
    centre.x - halfW >= area.x + area.w ||
    centre.y + halfH <= area.y ||
    centre.y - halfH >= area.y + area.h;
  if (apart) return zoom;
  const fits = [
    (2 * (area.x - centre.x)) / box.w,
    (2 * (centre.x - area.x - area.w)) / box.w,
    (2 * (area.y - centre.y)) / box.h,
    (2 * (centre.y - area.y - area.h)) / box.h,
  ].filter((fit) => fit > 0);
  return fits.length === 0 ? zoom : Math.min(zoom, Math.max(...fits));
};
