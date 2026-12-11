import "./sketch.css";
import type { Viewport } from "../canvas/viewport";
import { INK_VARIABLES } from "../ui/toolbar/catalog";
import type { SketchBoard } from "./board";
import {
  boundsOf,
  boxBetween,
  isBoxed,
  isLine,
  moved,
  targetAt,
  TEXT_SIZE,
  topmostAt,
  unionOf,
  WIDTHS,
  type Look,
  type Point,
  type Shape,
  type ShapeKind,
} from "./shapes";

const SVG = "http://www.w3.org/2000/svg";
const DRAG_START = 3;
const CLICK_SIZE: Record<string, [number, number]> = {
  rect: [160, 96],
  ellipse: [160, 96],
  diamond: [160, 112],
  note: [200, 160],
};
const CLICK_LENGTH = 160;
const HEAD = 14;
const SELECT_PAD = 6;
const MOVE_BAND = 14;
const FILL_SHARE = 22;
const NOTE_FILL = 2;

export const TOOL_KINDS: Readonly<Record<string, ShapeKind>> = {
  rectangle: "rect",
  ellipse: "ellipse",
  diamond: "diamond",
  arrow: "arrow",
  line: "line",
  text: "text",
  sticky: "note",
};

type Gesture =
  | { kind: "make"; pointer: number; shape: ShapeKind; from: Point; to: Point; moving: boolean }
  | { kind: "move"; pointer: number; from: Point; by: Point; moving: boolean }
  | { kind: "erase"; pointer: number; from: Point; hit: Set<string> };

const ink = (index: number): string => `var(${INK_VARIABLES[index] ?? INK_VARIABLES[0]})`;

const tint = (index: number): string =>
  `color-mix(in srgb, ${ink(index)} ${FILL_SHARE.toString()}%, transparent)`;

const svg = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
};

const headOf = (from: Point, to: Point, size: number): string => {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const wing = (turn: number): string =>
    `${(to[0] - size * Math.cos(angle + turn)).toFixed(1)},${(to[1] - size * Math.sin(angle + turn)).toFixed(1)}`;
  return `M${wing(0.45)} L${to[0].toFixed(1)},${to[1].toFixed(1)} L${wing(-0.45)}`;
};

export class SketchLayer {
  readonly element: HTMLDivElement;
  private readonly outlines: SVGSVGElement;
  private readonly texts: HTMLDivElement;
  private tool = "selection";
  private gesture: Gesture | null = null;
  private editing: { id: string | null; node: HTMLDivElement; at: Point; label: boolean } | null = null;
  selected: string[] = [];
  look: Look = { color: 0, width: 1, dashed: false, fill: null };
  onSelect: ((ids: string[]) => void) | null = null;
  onPen: ((down: boolean) => void) | null = null;
  onMade: (() => void) | null = null;
  findThing: ((at: Point) => Shape | null) | null = null;

  constructor(
    private readonly viewport: Viewport,
    private readonly board: SketchBoard,
  ) {
    this.element = document.createElement("div");
    this.element.className = "nomi-sketch-layer";
    this.outlines = svg("svg", { class: "nomi-sketch-outlines", width: 1, height: 1 });
    this.texts = document.createElement("div");
    this.element.append(this.outlines, this.texts);
    const surface = viewport.element;
    surface.addEventListener(
      "pointerdown",
      (event) => {
        this.down(event);
      },
      true,
    );
    surface.addEventListener(
      "pointermove",
      (event) => {
        this.drag(event);
      },
      true,
    );
    surface.addEventListener(
      "pointerup",
      (event) => {
        this.up(event);
      },
      true,
    );
    surface.addEventListener(
      "pointercancel",
      (event) => {
        this.up(event);
      },
      true,
    );
    surface.addEventListener("dblclick", (event) => {
      this.doubleClick(event);
    });
    window.addEventListener("keydown", (event) => {
      this.key(event);
    });
    board.subscribe(() => {
      const kept = this.selected.filter((id) => board.get(id));
      if (kept.length !== this.selected.length) {
        this.selected = kept;
        this.onSelect?.(kept);
      }
      this.render();
    });
    this.render();
  }

  get kind(): ShapeKind | null {
    return TOOL_KINDS[this.tool] ?? null;
  }

  setTool(tool: string): void {
    this.commitText();
    this.tool = tool;
    if (tool !== "selection") this.select([]);
  }

  select(ids: string[]): void {
    const kept = ids.filter((id) => this.board.get(id));
    if (kept.join() === this.selected.join()) return;
    this.selected = kept;
    this.render();
    this.onSelect?.(kept);
  }

  restyle(change: Partial<Look>): void {
    this.look = { ...this.look, ...change };
    const shapes = this.selected.flatMap((id) => {
      const shape = this.board.get(id);
      return shape && shape.kind !== "thing" ? [{ ...shape, ...change }] : [];
    });
    if (shapes.length > 0) this.board.put(shapes);
  }

  deleteSelected(): void {
    if (this.selected.length === 0) return;
    const ids = this.selected;
    this.select([]);
    this.board.remove(ids);
  }

  selectedLook(): Look | null {
    const first = this.selected.length > 0 ? this.board.get(this.selected[0] ?? "") : undefined;
    return first ? { color: first.color, width: first.width, dashed: first.dashed, fill: first.fill } : null;
  }

  render(): void {
    const drag = this.gesture?.kind === "move" && this.gesture.moving ? this.gesture.by : null;
    const lifted = new Set(drag ? this.selected : []);
    const shapes = this.board
      .list()
      .map((shape) => (drag && lifted.has(shape.id) ? moved(shape, drag[0], drag[1]) : shape));
    const draft = this.draft();
    const outlines: SVGElement[] = [];
    const texts: HTMLElement[] = [];
    const erasing = this.gesture?.kind === "erase" ? this.gesture.hit : new Set<string>();
    for (const shape of draft ? [...shapes, draft] : shapes) {
      const outline = this.outline(shape);
      if (erasing.has(shape.id)) outline.classList.add("nomi-sketch-erasing");
      if (lifted.has(shape.id)) outline.classList.add("nomi-sketch-lifted");
      outlines.push(outline);
      const text = this.text(shape);
      if (text) texts.push(text);
    }
    const chosen = unionOf(shapes.filter((shape) => this.selected.includes(shape.id)).map(boundsOf));
    if (chosen) {
      const pad = SELECT_PAD / this.viewport.view.zoom;
      outlines.push(
        svg("rect", {
          class: "nomi-sketch-selection",
          x: chosen.x - pad,
          y: chosen.y - pad,
          width: chosen.w + pad * 2,
          height: chosen.h + pad * 2,
          "vector-effect": "non-scaling-stroke",
        }),
      );
    }
    this.outlines.replaceChildren(...outlines);
    this.texts.replaceChildren(...texts);
    if (this.editing) this.texts.append(this.editing.node);
    this.element.dataset["shapes"] = String(this.board.list().length);
    this.element.dataset["selected"] = this.selected.join(" ");
  }

  private outline(shape: Shape): SVGElement {
    const width = WIDTHS[shape.width] ?? WIDTHS[1];
    const look: Record<string, string | number> = {
      stroke: ink(shape.color),
      "stroke-width": width,
      fill: shape.fill === null ? "none" : tint(shape.fill),
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      ...(shape.dashed
        ? { "stroke-dasharray": `${(width * 3).toString()} ${(width * 2.5).toString()}` }
        : {}),
    };
    const group = svg("g", { "data-id": shape.id, "data-kind": shape.kind });
    const { x, y, w, h } = shape;
    if (shape.kind === "thing") {
      group.append(svg("rect", { class: "nomi-sketch-thing", x, y, width: w, height: h }));
      return group;
    }
    if (shape.kind === "pen") {
      group.append(
        svg("polyline", { class: "nomi-sketch-pen", points: shape.points.map((p) => p.join(",")).join(" ") }),
      );
      return group;
    }
    if (shape.kind === "rect") group.append(svg("rect", { x, y, width: w, height: h, rx: 8, ...look }));
    if (shape.kind === "note") {
      group.append(
        svg("rect", {
          x,
          y,
          width: w,
          height: h,
          rx: 4,
          ...look,
          stroke: "none",
          fill: tint(shape.fill ?? NOTE_FILL),
        }),
      );
    }
    if (shape.kind === "ellipse")
      group.append(svg("ellipse", { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2, ...look }));
    if (shape.kind === "diamond") {
      const points = [
        [x + w / 2, y],
        [x + w, y + h / 2],
        [x + w / 2, y + h],
        [x, y + h / 2],
      ]
        .map((p) => p.join(","))
        .join(" ");
      group.append(svg("polygon", { points, ...look }));
    }
    if (isLine(shape)) {
      group.append(
        svg("polyline", { points: shape.points.map((p) => p.join(",")).join(" "), ...look, fill: "none" }),
      );
      const last = shape.points.at(-1);
      const before = shape.points.at(-2);
      if (shape.kind === "arrow" && last && before) {
        group.append(
          svg("path", {
            d: headOf(before, last, HEAD + width * 2),
            ...look,
            fill: "none",
            "stroke-dasharray": "none",
          }),
        );
      }
    }
    return group;
  }

  private text(shape: Shape): HTMLElement | null {
    if (shape.text === "" || shape.kind === "thing" || this.editing?.id === shape.id || isLine(shape))
      return null;
    const node = document.createElement("div");
    node.className = shape.kind === "text" ? "nomi-sketch-text" : "nomi-sketch-label";
    node.dataset["id"] = shape.id;
    node.textContent = shape.text;
    Object.assign(node.style, {
      left: `${shape.x.toString()}px`,
      top: `${shape.y.toString()}px`,
      color: ink(shape.color),
      fontSize: `${TEXT_SIZE.toString()}px`,
      ...(shape.kind === "text"
        ? {}
        : { width: `${shape.w.toString()}px`, height: `${shape.h.toString()}px` }),
    });
    return node;
  }

  private draft(): Shape | null {
    const gesture = this.gesture;
    if (gesture?.kind !== "make" || !gesture.moving) return null;
    return this.shapeOf(gesture.shape, gesture.from, gesture.to, "draft");
  }

  private shapeOf(kind: ShapeKind, from: Point, to: Point, id: string): Shape {
    const line = kind === "arrow" || kind === "line";
    return {
      id,
      kind,
      ...boxBetween(from, to),
      ...this.look,
      fill: kind === "note" ? (this.look.fill ?? NOTE_FILL) : line ? null : this.look.fill,
      text: "",
      points: line ? [from, to] : [],
      from: null,
      to: null,
    };
  }

  private point(event: MouseEvent): Point {
    const rect = this.viewport.element.getBoundingClientRect();
    const { x, y, zoom } = this.viewport.view;
    return [(event.clientX - rect.left - x) / zoom, (event.clientY - rect.top - y) / zoom];
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0 || this.gesture || this.inChrome(event)) return;
    if (this.editing && event.target instanceof Node && this.editing.node.contains(event.target)) return;
    this.commitText();
    const at = this.point(event);
    const kind = this.kind;
    if (kind === "text") {
      this.claim(event, false);
      const shape = topmostAt(this.own(), at, this.viewport.view.zoom);
      if (shape && (isBoxed(shape) || shape.kind === "text")) this.edit(shape);
      else this.write(at);
      return;
    }
    if (kind) {
      this.claim(event, true);
      this.gesture = { kind: "make", pointer: event.pointerId, shape: kind, from: at, to: at, moving: false };
      this.onPen?.(true);
      return;
    }
    if (this.tool === "eraser") {
      this.claim(event, true);
      this.gesture = { kind: "erase", pointer: event.pointerId, from: at, hit: new Set() };
      this.erase(at);
      return;
    }
    if (this.tool !== "selection") return;
    const zoom = this.viewport.view.zoom;
    const hit =
      topmostAt(this.own(), at, zoom) ??
      topmostAt(
        this.board.list().filter((shape) => shape.kind === "thing"),
        at,
        zoom,
      ) ??
      this.findThing?.(at) ??
      null;
    if (!hit) {
      this.select([]);
      return;
    }
    this.claim(event, true);
    if (event.shiftKey) {
      this.select(
        this.selected.includes(hit.id)
          ? this.selected.filter((id) => id !== hit.id)
          : [...this.selected, hit.id],
      );
    } else if (!this.selected.includes(hit.id)) {
      this.select([hit.id]);
    }
    if (this.selected.length > 0)
      this.gesture = { kind: "move", pointer: event.pointerId, from: at, by: [0, 0], moving: false };
  }

  private own(): Shape[] {
    return this.board.list().filter((shape) => shape.kind !== "pen" && shape.kind !== "thing");
  }

  claims(at: Point): boolean {
    const zoom = this.viewport.view.zoom;
    if (topmostAt(this.own(), at, zoom)) return true;
    const band = MOVE_BAND / zoom;
    return this.selected.some((id) => {
      const shape = this.board.get(id);
      if (shape?.kind !== "thing") return false;
      const inBox = (pad: number) =>
        at[0] >= shape.x + pad &&
        at[0] <= shape.x + shape.w - pad &&
        at[1] >= shape.y + pad &&
        at[1] <= shape.y + shape.h - pad;
      return inBox(-band) && !inBox(band);
    });
  }

  pick(at: Point): void {
    const hit = this.findThing?.(at);
    if (hit) this.select([hit.id]);
  }

  private erase(at: Point): void {
    if (this.gesture?.kind !== "erase") return;
    const mine = this.board.list().filter((shape) => shape.kind !== "thing");
    const hit = topmostAt(mine, at, this.viewport.view.zoom);
    if (!hit || this.gesture.hit.has(hit.id)) return;
    this.gesture.hit.add(hit.id);
    this.render();
  }

  private claim(event: PointerEvent, capture: boolean): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (capture) this.viewport.element.setPointerCapture(event.pointerId);
  }

  private inChrome(event: Event): boolean {
    const target = event.target;
    return target instanceof Element && target.closest("button, input, textarea, [contenteditable]") !== null;
  }

  private drag(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    const at = this.point(event);
    const zoom = this.viewport.view.zoom;
    const far = Math.hypot(at[0] - gesture.from[0], at[1] - gesture.from[1]) * zoom >= DRAG_START;
    if (gesture.kind === "erase") {
      this.erase(at);
      return;
    }
    if (gesture.kind === "make") {
      this.gesture = { ...gesture, to: at, moving: gesture.moving || far };
    } else {
      this.gesture = {
        ...gesture,
        by: [at[0] - gesture.from[0], at[1] - gesture.from[1]],
        moving: gesture.moving || far,
      };
    }
    this.render();
  }

  private up(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    this.gesture = null;
    if (gesture.kind === "erase") {
      if (gesture.hit.size > 0) this.board.remove([...gesture.hit]);
      this.render();
      return;
    }
    if (gesture.kind === "move") {
      if (gesture.moving) this.board.move(this.selected, gesture.by[0], gesture.by[1]);
      this.render();
      return;
    }
    this.onPen?.(false);
    this.make(
      gesture.shape,
      gesture.from,
      gesture.moving ? gesture.to : this.clickEnd(gesture.shape, gesture.from),
    );
  }

  private clickEnd(kind: ShapeKind, at: Point): Point {
    if (kind === "arrow" || kind === "line") return [at[0] + CLICK_LENGTH, at[1]];
    const [w, h] = CLICK_SIZE[kind] ?? [160, 96];
    return [at[0] + w, at[1] + h];
  }

  private make(kind: ShapeKind, from: Point, to: Point): void {
    const zoom = this.viewport.view.zoom;
    const shapes = this.own();
    let shape = this.shapeOf(kind, from, to, this.board.nextId());
    if (kind === "arrow") {
      shape = {
        ...shape,
        from: targetAt(shapes, from, zoom, shape.id)?.id ?? null,
        to: targetAt(shapes, to, zoom, shape.id)?.id ?? null,
      };
    }
    this.board.put([shape]);
    this.select([shape.id]);
    this.onMade?.();
    if (kind === "note") this.edit(shape);
  }

  private doubleClick(event: MouseEvent): void {
    if (this.tool !== "selection" || this.inChrome(event)) return;
    const at = this.point(event);
    const shape = topmostAt(this.own(), at, this.viewport.view.zoom);
    if (shape && isLine(shape)) return;
    if (!shape && this.selected.some((id) => this.board.get(id)?.kind === "thing")) return;
    event.preventDefault();
    if (shape) this.edit(shape);
    else this.write(at);
  }

  private key(event: KeyboardEvent): void {
    if (this.editing || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
    )
      return;
    if ((event.key === "Delete" || event.key === "Backspace") && this.selected.length > 0) {
      event.preventDefault();
      this.deleteSelected();
    } else if (event.key === "Escape" && this.selected.length > 0) {
      this.select([]);
    }
  }

  private write(at: Point): void {
    this.open(null, at, false, "");
  }

  private edit(shape: Shape): void {
    this.select([shape.id]);
    this.open(shape.id, [shape.x, shape.y], shape.kind !== "text", shape.text);
  }

  private open(id: string | null, at: Point, label: boolean, text: string): void {
    const shape = id === null ? undefined : this.board.get(id);
    const node = document.createElement("div");
    node.className = label ? "nomi-sketch-label nomi-sketch-editor" : "nomi-sketch-text nomi-sketch-editor";
    node.contentEditable = "plaintext-only";
    node.spellcheck = false;
    node.setAttribute("role", "textbox");
    node.setAttribute("aria-label", label ? "Label" : "Text");
    node.textContent = text;
    Object.assign(node.style, {
      left: `${at[0].toString()}px`,
      top: `${at[1].toString()}px`,
      color: ink(shape?.color ?? this.look.color),
      fontSize: `${TEXT_SIZE.toString()}px`,
      ...(label && shape ? { width: `${shape.w.toString()}px`, height: `${shape.h.toString()}px` } : {}),
    });
    node.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Escape") {
        event.preventDefault();
        this.commitText();
      }
    });
    node.addEventListener("blur", () => {
      this.commitText();
    });
    this.editing = { id, node, at, label };
    this.render();
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }

  private commitText(): void {
    const editing = this.editing;
    if (!editing) return;
    this.editing = null;
    const text = (editing.node.innerText || "").replace(/\n+$/, "");
    const width = editing.node.offsetWidth;
    const height = editing.node.offsetHeight;
    editing.node.remove();
    const shape = editing.id === null ? undefined : this.board.get(editing.id);
    if (!shape) {
      if (text.trim() !== "") {
        const made: Shape = {
          ...this.shapeOf("text", editing.at, editing.at, this.board.nextId()),
          text,
          w: width,
          h: height,
          fill: null,
        };
        this.board.put([made]);
        this.select([made.id]);
        this.onMade?.();
      }
      this.render();
      return;
    }
    if (shape.kind === "text" && text.trim() === "") {
      this.select([]);
      this.board.remove([shape.id]);
      return;
    }
    if (text === shape.text) {
      this.render();
      return;
    }
    this.board.put([{ ...shape, text, ...(shape.kind === "text" ? { w: width, h: height } : {}) }]);
  }
}
