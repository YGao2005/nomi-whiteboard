import { BOARD_SIZE } from "../canvas/slots";
import type { BoardPage, Report, Slide, Stroke, ToHost, ToPage, Turn } from "./messages";
import { canRenderWebgl } from "./webgl";

export { BOARD_SIZE };
export const FLOOR_PT = 11;
const READY_TIMEOUT_MS = 30_000;
const COMMAND_TIMEOUT_MS = 90_000;
const POLL_MS = 20;

type Until = "report" | "played" | "snapshot";

interface Waiter {
  until: Until;
  onReport?: () => void;
  report: Report | null;
  settle: (message: ToHost, report: Report | null) => void;
}

export interface Played {
  report: Report;
  step: number;
}

const reportOf = (report: Report | null, command: string): Report => {
  if (!report) throw new Error(`${command} gave no report`);
  return report;
};

const pageOf = (frame: HTMLIFrameElement): BoardPage | undefined => {
  const win: unknown = frame.contentWindow;
  return (win as { board?: BoardPage } | null)?.board;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class BoardHost {
  readonly element: HTMLIFrameElement;
  private page: BoardPage | null = null;
  private lastId = 0;
  private slideId: number | null = null;
  private heardWebgl: boolean | null = null;
  private readonly waiters = new Map<number, Waiter>();

  constructor(private readonly backing = 2) {
    this.element = document.createElement("iframe");
    this.element.src = `${import.meta.env.BASE_URL}board/index.html`;
    this.element.title = "Board";
    this.element.setAttribute("scrolling", "no");
    Object.assign(this.element.style, {
      width: `${BOARD_SIZE.w.toString()}px`,
      height: `${BOARD_SIZE.h.toString()}px`,
      border: "0",
      display: "block",
      background: "#fbfbf8",
    });
  }

  async ready(): Promise<void> {
    const deadline = performance.now() + READY_TIMEOUT_MS;
    for (;;) {
      const page = pageOf(this.element);
      if (page && !this.page) {
        this.page = page;
        page.onmessage = (message) => {
          this.receive(message);
        };
      }
      if (page && page.stats.starts > 0) return;
      if (performance.now() > deadline) throw new Error("the board page did not start");
      await sleep(POLL_MS);
    }
  }

  get webgl(): boolean {
    return this.heardWebgl ?? canRenderWebgl();
  }

  async load(slide: Slide, options: { motion?: boolean } = {}): Promise<Report> {
    const id = this.nextId();
    this.slideId = id;
    const answer = await this.send(
      {
        cmd: "load",
        id,
        slide,
        floorPt: FLOOR_PT,
        viewPt: BOARD_SIZE,
        backing: this.backing,
        motion: options.motion ?? true,
      },
      "report",
    );
    return reportOf(answer.report, "load");
  }

  add(parts: string[]): void {
    if (this.slideId === null) throw new Error("no slide is loaded");
    this.post({ cmd: "add", id: this.slideId, parts });
  }

  addInk(strokes: Stroke[]): void {
    if (this.slideId === null) throw new Error("no slide is loaded");
    this.post({ cmd: "add", id: this.slideId, ink: strokes });
  }

  async show(step: number, options: { keep?: boolean } = {}): Promise<Report> {
    const answer = await this.send(
      { cmd: "show", id: this.nextId(), step, ...(options.keep ? { keep: true } : {}) },
      "report",
    );
    return reportOf(answer.report, "show");
  }

  async play(
    step: number,
    options: { speed?: number; within?: number; onPlaced?: () => void } = {},
  ): Promise<Played> {
    const { onPlaced, ...pen } = options;
    const answer = await this.send({ cmd: "play", id: this.nextId(), step, ...pen }, "played", onPlaced);
    return { report: reportOf(answer.report, "play"), step };
  }

  orbit(move: Partial<Turn>): void {
    this.post({ cmd: "orbit", id: this.nextId(), ...move });
  }

  async endOrbit(move: Partial<Turn> = {}): Promise<Report> {
    const answer = await this.send({ cmd: "orbit", id: this.nextId(), end: true, ...move }, "report");
    return reportOf(answer.report, "orbit");
  }

  async resetOrbit(): Promise<Report> {
    const answer = await this.send({ cmd: "orbit", id: this.nextId(), reset: true }, "report");
    return reportOf(answer.report, "orbit");
  }

  async snapshot(): Promise<string> {
    const { png } = await this.send({ cmd: "snapshot", id: this.nextId() }, "snapshot");
    return `data:image/png;base64,${png}`;
  }

  private nextId(): number {
    this.lastId += 1;
    return this.lastId;
  }

  private post(message: ToPage): void {
    if (!this.page) throw new Error("the board page is not ready");
    this.page.receive(message);
  }

  private send(
    message: ToPage & { id: number },
    until: Until,
    onReport?: () => void,
  ): Promise<{ report: Report | null; png: string }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(message.id);
        reject(new Error(`the board gave no answer to ${message.cmd} ${message.id.toString()}`));
      }, COMMAND_TIMEOUT_MS);
      this.waiters.set(message.id, {
        until,
        ...(onReport ? { onReport } : {}),
        report: null,
        settle: (done, report) => {
          clearTimeout(timer);
          this.waiters.delete(message.id);
          resolve({ report, png: done.cmd === "snapshot" ? done.png : "" });
        },
      });
      try {
        this.post(message);
      } catch (error) {
        clearTimeout(timer);
        this.waiters.delete(message.id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private receive(message: ToHost): void {
    if (message.cmd === "ready") {
      this.heardWebgl = message.webgl;
      return;
    }
    const waiter = this.waiters.get(message.id);
    if (!waiter) return;
    if (message.cmd === "report") {
      waiter.report = message.report;
      waiter.onReport?.();
      if (waiter.until === "report") waiter.settle(message, message.report);
      return;
    }
    if (waiter.until === message.cmd) waiter.settle(message, waiter.report);
  }
}
