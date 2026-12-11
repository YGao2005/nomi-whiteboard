import { BOARD_SIZE } from "../canvas/slots";

export type Points = readonly (readonly [number, number])[];

export interface BoardShareOptions {
  frame: () => CanvasImageSource | null;
  ink?: () => readonly Points[];
  canvas?: HTMLCanvasElement;
  fps?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  onSkip?: (error: unknown) => void;
}

const PAPER = "#fbfbf8";
const INK = "#1d2330";
const INK_WIDTH = 3;
const DEFAULT_FPS = 2;

export const boardCanvas = (frame: HTMLIFrameElement): HTMLCanvasElement | null =>
  frame.contentDocument?.querySelector("canvas") ?? null;

export class BoardShare {
  readonly canvas: HTMLCanvasElement;
  skipped = 0;
  private media: MediaStream | null = null;
  private timer: unknown = null;
  private running = false;

  constructor(private readonly options: BoardShareOptions) {
    this.canvas = options.canvas ?? document.createElement("canvas");
    this.canvas.width = BOARD_SIZE.w;
    this.canvas.height = BOARD_SIZE.h;
  }

  private get fps(): number {
    return this.options.fps ?? DEFAULT_FPS;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.tick();
  }

  stream(): MediaStream {
    this.media ??= this.canvas.captureStream(this.fps);
    return this.media;
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) {
      const clear =
        this.options.clearTimer ??
        ((id) => {
          clearTimeout(id as ReturnType<typeof setTimeout>);
        });
      clear(this.timer);
    }
    this.timer = null;
    for (const track of this.media?.getTracks() ?? []) track.stop();
    this.media = null;
  }

  private tick(): void {
    if (!this.running) return;
    try {
      this.draw();
    } catch (error) {
      this.skipped += 1;
      this.options.onSkip?.(error);
    }
    const set = this.options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.timer = set(() => {
      this.tick();
    }, 1000 / this.fps);
  }

  private draw(): void {
    const g = this.canvas.getContext("2d");
    if (!g) throw new Error("the share canvas has no 2d context");
    g.fillStyle = PAPER;
    g.fillRect(0, 0, BOARD_SIZE.w, BOARD_SIZE.h);
    const frame = this.options.frame();
    if (frame) g.drawImage(frame, 0, 0, BOARD_SIZE.w, BOARD_SIZE.h);
    g.strokeStyle = INK;
    g.lineWidth = INK_WIDTH;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const points of this.options.ink?.() ?? []) {
      const [first, ...rest] = points;
      if (!first || rest.length === 0) continue;
      g.beginPath();
      g.moveTo(first[0], first[1]);
      for (const [x, y] of rest) g.lineTo(x, y);
      g.stroke();
    }
  }
}
