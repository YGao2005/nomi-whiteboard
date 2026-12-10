import type { TavusEvent } from "./events";
import type { TavusSpeaker } from "./speaker";

export interface LessonSide {
  talk(): void;
  hear(settled: string, pending: string): void;
  composing(): void;
  stuck(): void;
}

export interface RelayCall {
  subscribe(fn: (event: TavusEvent) => void): () => void;
}

export interface RelayOptions {
  confusedTool?: string;
  quietMs?: number;
  now?: () => number;
  onNote?: (name: string, detail?: string) => void;
}

export type FloorHold = "typing" | "pen";

export class TavusRelay {
  private readonly holds = new Set<FloorHold>();
  private lastStuck = Number.NEGATIVE_INFINITY;
  private readonly off: () => void;

  constructor(
    call: RelayCall,
    private readonly speaker: Pick<TavusSpeaker, "hold">,
    private readonly lesson: LessonSide,
    private readonly options: RelayOptions = {},
  ) {
    this.off = call.subscribe((event) => {
      this.receive(event);
    });
  }

  dispose(): void {
    this.off();
  }

  get holding(): boolean {
    return this.holds.size > 0;
  }

  floor(hold: FloorHold, on: boolean): void {
    const before = this.holding;
    if (on) this.holds.add(hold);
    else this.holds.delete(hold);
    if (this.holding === before) return;
    if (this.holding) this.lesson.composing();
    this.speaker.hold(this.holding);
  }

  private receive(event: TavusEvent): void {
    if (event.kind === "user_speaking") {
      if (event.on) this.lesson.talk();
      return;
    }
    if (event.kind === "utterance") {
      if (event.role !== "user" || event.text === "") return;
      this.options.onNote?.("learner-said", event.text);
      this.lesson.hear(event.text, "");
      this.lesson.talk();
      return;
    }
    if (event.kind === "perception") {
      const now = (this.options.now ?? (() => performance.now()))();
      if (event.name !== (this.options.confusedTool ?? "nomi_probe_confused")) return;
      if (now - this.lastStuck < (this.options.quietMs ?? 20_000)) return;
      this.lastStuck = now;
      this.options.onNote?.("confused", event.args);
      this.lesson.stuck();
    }
  }
}

export const watchPen = (canvas: HTMLElement, relay: Pick<TavusRelay, "floor">): (() => void) => {
  const down = () => {
    relay.floor("pen", true);
  };
  const up = () => {
    relay.floor("pen", false);
  };
  canvas.addEventListener("pointerdown", down);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  return () => {
    canvas.removeEventListener("pointerdown", down);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
  };
};
