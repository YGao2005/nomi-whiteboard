import type { BoardHost } from "../host/board-host";
import type { Report, Turn } from "../host/messages";
import { el } from "../ui/dom";
import { icon } from "../ui/icons";
import type { Viewport } from "./viewport";

export interface Scene {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OrbitSource {
  scenes(): Scene[];
  claims(at: [number, number]): boolean;
  listening(): boolean;
  clicked(at: [number, number]): void;
  settled(report: Report): void;
}

interface Hold {
  scene: Scene;
  start: { x: number; y: number };
  at: [number, number];
  moved: boolean;
}

interface Spot {
  x: number;
  y: number;
}

const CLICK_PX = 4;
const WHEEL_ZOOM = 0.01;
const WHEEL_IDLE_MS = 160;
const HINT_DELAY_MS = 350;
const HINT_MS = 6000;
const CORNER = 8;

let hinted = false;

const centroid = (spots: Iterable<Spot>): { x: number; y: number; gap: number } => {
  const all = [...spots];
  const x = all.reduce((sum, spot) => sum + spot.x, 0) / Math.max(1, all.length);
  const y = all.reduce((sum, spot) => sum + spot.y, 0) / Math.max(1, all.length);
  const [a, b] = all;
  return { x, y, gap: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 };
};

export class SceneOrbit {
  private readonly pointers = new Map<number, Spot>();
  private hold: Hold | null = null;
  private turned: Scene | null = null;
  private readonly reset: HTMLButtonElement;
  private readonly hint: HTMLDivElement;
  private hintTimer: ReturnType<typeof setTimeout> | undefined;
  private hintHide: ReturnType<typeof setTimeout> | undefined;
  private wheelEnd: ReturnType<typeof setTimeout> | undefined;
  private pending = false;

  constructor(
    private readonly viewport: Viewport,
    private readonly host: BoardHost,
    private readonly source: OrbitSource,
  ) {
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
        this.move(event);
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
    surface.addEventListener("pointerleave", () => {
      if (!this.hold) this.hover(null);
    });
    surface.addEventListener(
      "wheel",
      (event) => {
        this.wheel(event);
      },
      { passive: false, capture: true },
    );
    this.reset = el(
      "button",
      {
        class: "nomi-orbit-reset",
        attrs: { type: "button", "aria-label": "Reset view" },
        tip: "Reset view",
        on: {
          pointerdown: (event) => {
            event.stopPropagation();
          },
          click: () => {
            this.home();
          },
        },
      },
      icon("restart", { size: "s" }),
    );
    this.reset.hidden = true;
    this.hint = el("div", { class: "nomi-orbit-hint", text: "Drag to rotate", attrs: { role: "status" } });
    this.hint.hidden = true;
    surface.append(this.reset, this.hint);
  }

  get isTurned(): boolean {
    return this.turned !== null;
  }

  forget(): void {
    this.turned = null;
    this.place();
  }

  place(): void {
    const scene = this.turned;
    this.reset.hidden = scene === null;
    if (!scene) return;
    const { x, y, zoom } = this.viewport.view;
    const rect = this.viewport.element.getBoundingClientRect();
    const edge = x + (scene.x + scene.w) * zoom;
    const width = this.reset.offsetWidth;
    const left =
      edge + CORNER + width <= rect.width ? edge + CORNER : Math.min(edge, rect.width) - CORNER - width;
    this.reset.style.left = `${Math.round(left).toString()}px`;
    this.reset.style.top = `${Math.round(Math.max(y + scene.y * zoom, 0) + CORNER).toString()}px`;
  }

  private world(event: { clientX: number; clientY: number }): [number, number] {
    const rect = this.viewport.element.getBoundingClientRect();
    const { x, y, zoom } = this.viewport.view;
    return [(event.clientX - rect.left - x) / zoom, (event.clientY - rect.top - y) / zoom];
  }

  private sceneAt(at: [number, number]): Scene | null {
    const found = this.source
      .scenes()
      .filter(
        (scene) =>
          at[0] >= scene.x && at[0] <= scene.x + scene.w && at[1] >= scene.y && at[1] <= scene.y + scene.h,
      )
      .sort((a, b) => a.w * a.h - b.w * b.h);
    return found[0] ?? null;
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0 || !this.source.listening()) return;
    if (event.target instanceof Element && event.target.closest("button, input, textarea, [contenteditable]"))
      return;
    const at = this.world(event);
    if (this.hold) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.viewport.element.setPointerCapture(event.pointerId);
      return;
    }
    const scene = this.sceneAt(at);
    if (!scene || this.source.claims(at)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.viewport.element.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.hold = { scene, start: { x: event.clientX, y: event.clientY }, at, moved: false };
    this.hover(null);
  }

  private move(event: PointerEvent): void {
    const hold = this.hold;
    const spot = this.pointers.get(event.pointerId);
    if (!hold || !spot) {
      if (!this.hold && event.buttons === 0) this.hover(event);
      return;
    }
    event.stopImmediatePropagation();
    const before = centroid(this.pointers.values());
    spot.x = event.clientX;
    spot.y = event.clientY;
    const after = centroid(this.pointers.values());
    if (!hold.moved) {
      if (Math.hypot(after.x - hold.start.x, after.y - hold.start.y) < CLICK_PX && this.pointers.size === 1)
        return;
      hold.moved = true;
      this.viewport.element.dataset["orbit"] = "drag";
      this.cancelHint();
      before.x = hold.start.x;
      before.y = hold.start.y;
    }
    const zoom = this.viewport.view.zoom;
    const dx = (after.x - before.x) / zoom;
    const dy = (after.y - before.y) / zoom;
    const move: Partial<Turn> = this.pointers.size > 1 || event.shiftKey ? { px: dx, py: dy } : { dx, dy };
    if (this.pointers.size > 1 && before.gap > 0 && after.gap > 0) move.dz = Math.log(after.gap / before.gap);
    this.send(move, hold.scene);
  }

  private up(event: PointerEvent): void {
    const hold = this.hold;
    if (!hold || !this.pointers.delete(event.pointerId)) return;
    event.stopImmediatePropagation();
    if (this.pointers.size > 0) return;
    this.hold = null;
    delete this.viewport.element.dataset["orbit"];
    if (!hold.moved) {
      this.source.clicked(hold.at);
      return;
    }
    this.finish();
  }

  private wheel(event: WheelEvent): void {
    if (!event.ctrlKey && !event.metaKey) return;
    const scene = this.sceneAt(this.world(event));
    if (!scene) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.cancelHint();
    this.send({ dz: -event.deltaY * WHEEL_ZOOM }, scene);
    clearTimeout(this.wheelEnd);
    this.wheelEnd = setTimeout(() => {
      this.finish();
    }, WHEEL_IDLE_MS);
  }

  private send(move: Partial<Turn>, scene: Scene): void {
    this.turned = scene;
    this.pending = true;
    this.place();
    try {
      this.host.orbit(move);
    } catch {
      this.pending = false;
    }
  }

  private finish(): void {
    if (!this.pending) return;
    this.pending = false;
    this.host
      .endOrbit()
      .then((report) => {
        this.source.settled(report);
      })
      .catch(() => undefined);
  }

  private home(): void {
    this.turned = null;
    this.pending = false;
    this.place();
    this.host
      .resetOrbit()
      .then((report) => {
        this.source.settled(report);
      })
      .catch(() => undefined);
  }

  private hover(event: PointerEvent | null): void {
    const element = this.viewport.element;
    const at = event ? this.world(event) : null;
    const scene = at && this.source.listening() && !this.source.claims(at) ? this.sceneAt(at) : null;
    if (!scene || !event) {
      delete element.dataset["orbit"];
      clearTimeout(this.hintTimer);
      this.hintTimer = undefined;
      return;
    }
    element.dataset["orbit"] = "ready";
    if (hinted || this.hintTimer !== undefined) return;
    this.hintTimer = setTimeout(() => {
      this.showHint(scene);
    }, HINT_DELAY_MS);
  }

  private showHint(scene: Scene): void {
    this.hintTimer = undefined;
    if (hinted || this.hold) return;
    hinted = true;
    const { x, y, zoom } = this.viewport.view;
    const rect = this.viewport.element.getBoundingClientRect();
    const left = Math.max(0, x + scene.x * zoom);
    const right = Math.min(rect.width, x + (scene.x + scene.w) * zoom);
    const bottom = y + (scene.y + scene.h) * zoom;
    this.hint.hidden = false;
    const below = bottom + CORNER + this.hint.offsetHeight <= rect.height;
    const top = below ? bottom + CORNER : Math.min(bottom, rect.height) - CORNER - this.hint.offsetHeight;
    this.hint.style.left = `${Math.round((left + right) / 2 - this.hint.offsetWidth / 2).toString()}px`;
    this.hint.style.top = `${Math.round(top).toString()}px`;
    this.hintHide = setTimeout(() => {
      this.hint.hidden = true;
    }, HINT_MS);
  }

  private cancelHint(): void {
    hinted = true;
    clearTimeout(this.hintTimer);
    clearTimeout(this.hintHide);
    this.hint.hidden = true;
  }
}
