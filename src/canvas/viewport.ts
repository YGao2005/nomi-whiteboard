export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Room {
  top: number;
  bottom: number;
  avoid: { x: number; y: number; w: number; h: number }[];
}

export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 4;
const ZOOM_SPEED = 0.01;
const FLY_MS = 500;
const GESTURE_IDLE_MS = 150;

interface Gesture {
  x: number;
  y: number;
  zoom: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export class Viewport {
  readonly element: HTMLDivElement;
  readonly world: HTMLDivElement;
  private camera: Camera = { x: 0, y: 0, zoom: 1 };
  private spaceHeld = false;
  private drag: { pointer: number; x: number; y: number } | null = null;
  private flight = 0;
  private landed: (() => void) | null = null;
  private gesture: Gesture | null = null;
  private gestureEnd: ReturnType<typeof setTimeout> | undefined;
  onUserMove: (() => void) | null = null;
  onDrift: ((pan: number, zoomRatio: number) => void) | null = null;
  panOnDrag = false;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "viewport";
    this.element.tabIndex = 0;
    this.world = document.createElement("div");
    this.world.className = "world";
    this.element.append(this.world);
    this.element.addEventListener(
      "wheel",
      (event) => {
        this.wheel(event);
      },
      { passive: false },
    );
    this.element.addEventListener("pointerdown", (event) => {
      this.pointerDown(event);
    });
    this.element.addEventListener("pointermove", (event) => {
      this.pointerMove(event);
    });
    this.element.addEventListener("pointerup", (event) => {
      this.pointerUp(event);
    });
    this.element.addEventListener("pointercancel", (event) => {
      this.pointerUp(event);
    });
    window.addEventListener("keydown", (event) => {
      if (event.code === "Space") {
        this.spaceHeld = true;
        this.element.dataset["pan"] = "ready";
        if (event.target === document.body || event.target === this.element) event.preventDefault();
      }
    });
    window.addEventListener("keyup", (event) => {
      if (event.code === "Space") {
        this.spaceHeld = false;
        delete this.element.dataset["pan"];
      }
    });
    this.apply();
  }

  get view(): Readonly<Camera> {
    return this.camera;
  }

  set(camera: Camera): void {
    this.stop();
    this.camera = { x: camera.x, y: camera.y, zoom: clamp(camera.zoom, ZOOM_MIN, ZOOM_MAX) };
    this.apply();
  }

  panBy(dx: number, dy: number): void {
    this.set({ x: this.camera.x + dx, y: this.camera.y + dy, zoom: this.camera.zoom });
  }

  zoomAt(factor: number, screenX: number, screenY: number): void {
    const zoom = clamp(this.camera.zoom * factor, ZOOM_MIN, ZOOM_MAX);
    const ratio = zoom / this.camera.zoom;
    this.set({
      x: screenX - (screenX - this.camera.x) * ratio,
      y: screenY - (screenY - this.camera.y) * ratio,
      zoom,
    });
  }

  fitBox(box: { x: number; y: number; w: number; h: number }, margin = 48): Camera {
    const { width, height } = this.element.getBoundingClientRect();
    const zoom = clamp(Math.min((width - margin * 2) / box.w, (height - margin * 2) / box.h), ZOOM_MIN, 1);
    return {
      zoom,
      x: (width - box.w * zoom) / 2 - box.x * zoom,
      y: (height - box.h * zoom) / 2 - box.y * zoom,
    };
  }

  flyTo(target: Camera, onEnd?: () => void): void {
    this.stop();
    this.landed = onEnd ?? null;
    const from = this.camera;
    const goal = { x: target.x, y: target.y, zoom: clamp(target.zoom, ZOOM_MIN, ZOOM_MAX) };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / FLY_MS);
      const eased = 1 - (1 - t) ** 3;
      this.camera = {
        x: from.x + (goal.x - from.x) * eased,
        y: from.y + (goal.y - from.y) * eased,
        zoom: from.zoom + (goal.zoom - from.zoom) * eased,
      };
      this.apply();
      if (t < 1) this.flight = requestAnimationFrame(step);
      else this.stop();
    };
    this.flight = requestAnimationFrame(step);
  }

  private stop(): void {
    cancelAnimationFrame(this.flight);
    const landed = this.landed;
    this.landed = null;
    landed?.();
  }

  private wheel(event: WheelEvent): void {
    event.preventDefault();
    this.onUserMove?.();
    this.beginGesture();
    if (event.ctrlKey || event.metaKey) {
      const rect = this.element.getBoundingClientRect();
      this.zoomAt(Math.exp(-event.deltaY * ZOOM_SPEED), event.clientX - rect.left, event.clientY - rect.top);
    } else {
      this.panBy(-event.deltaX, -event.deltaY);
    }
    this.drifted();
    clearTimeout(this.gestureEnd);
    this.gestureEnd = setTimeout(() => {
      this.gesture = null;
    }, GESTURE_IDLE_MS);
  }

  private beginGesture(): void {
    this.gesture ??= { ...this.camera };
  }

  private drifted(): void {
    const start = this.gesture;
    if (!start) return;
    this.onDrift?.(
      Math.hypot(this.camera.x - start.x, this.camera.y - start.y),
      this.camera.zoom / start.zoom,
    );
  }

  private pointerDown(event: PointerEvent): void {
    if (!this.spaceHeld && event.button !== 1 && !(this.panOnDrag && event.button === 0)) return;
    event.preventDefault();
    this.onUserMove?.();
    this.gesture = { ...this.camera };
    this.drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    this.element.setPointerCapture(event.pointerId);
    this.element.dataset["pan"] = "drag";
  }

  private pointerMove(event: PointerEvent): void {
    if (this.drag?.pointer !== event.pointerId) return;
    this.panBy(event.clientX - this.drag.x, event.clientY - this.drag.y);
    this.drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    this.drifted();
  }

  private pointerUp(event: PointerEvent): void {
    if (this.drag?.pointer !== event.pointerId) return;
    this.drag = null;
    this.gesture = null;
    this.element.dataset["pan"] = this.spaceHeld ? "ready" : "";
    if (!this.spaceHeld) delete this.element.dataset["pan"];
  }

  private apply(): void {
    const { x, y, zoom } = this.camera;
    this.world.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${zoom.toFixed(4)})`;
    this.world.style.setProperty("--nomi-zoom", zoom.toFixed(4));
    this.element.dataset["x"] = x.toFixed(1);
    this.element.dataset["y"] = y.toFixed(1);
    this.element.dataset["zoom"] = zoom.toFixed(3);
  }
}
