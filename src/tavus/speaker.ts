import type { TavusEvent } from "./events";

export interface SpeechHandlers {
  word?: (at: number, length: number) => void;
  done: () => void;
  cut?: () => void;
}

export interface SpeakerCall {
  echo(text: string): boolean;
  interrupt(): boolean;
  subscribe(fn: (event: TavusEvent) => void): () => void;
}

export interface SpeakerOptions {
  startTimeoutMs?: number;
  longestLineMs?: number;
  wordMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  onNote?: (name: string, detail?: string) => void;
}

interface Line {
  text: string;
  on: SpeechHandlers;
  started: boolean;
  inference: string | null;
}

const WORDS = /\S+/g;
const PER_WORD_MS = 700;
const LINE_SLACK_MS = 8000;

export class TavusSpeaker {
  readonly kind = "tavus" as const;
  speed = 1;
  strays = 0;
  private lines: Line[] = [];
  private waiting: { text: string; on: SpeechHandlers } | null = null;
  private held = false;
  private palSpeaking = false;
  private timers: unknown[] = [];
  private lineTimer: unknown = null;

  constructor(
    private readonly call: SpeakerCall,
    private readonly options: SpeakerOptions = {},
  ) {
    call.subscribe((event) => {
      this.receive(event);
    });
  }

  get speaking(): boolean {
    return this.palSpeaking;
  }

  say(text: string, on: SpeechHandlers): void {
    if (this.held) {
      this.waiting = { text, on };
      return;
    }
    this.send(text, on);
  }

  stop(): void {
    const busy = this.lines.length > 0 || this.palSpeaking;
    this.lines = [];
    this.waiting = null;
    this.clearTimers();
    if (busy) this.call.interrupt();
  }

  hold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (on) {
      if (this.palSpeaking || this.lines.length > 0) this.call.interrupt();
      return;
    }
    const next = this.waiting;
    this.waiting = null;
    if (next) this.send(next.text, next.on);
  }

  private send(text: string, on: SpeechHandlers): void {
    if (!this.call.echo(text)) {
      this.options.onNote?.("echo-dropped", text.slice(0, 40));
      on.done();
      return;
    }
    const queued = this.lines.length > 0;
    this.lines.push({ text, on, started: false, inference: null });
    if (!queued) {
      this.clearTimers();
      this.timer(this.options.startTimeoutMs ?? 10_000, () => {
        this.finish("start-timeout", false);
      });
    } else if (this.lines[0]?.started) {
      this.armLineTimeout();
    }
  }

  private timer(ms: number, fn: () => void): unknown {
    const set = this.options.setTimer ?? ((f, t) => setTimeout(f, t));
    const id = set(fn, ms);
    this.timers.push(id);
    return id;
  }

  private cancel(id: unknown): void {
    const clear =
      this.options.clearTimer ??
      ((handle) => {
        clearTimeout(handle as ReturnType<typeof setTimeout>);
      });
    clear(id);
    this.timers = this.timers.filter((timer) => timer !== id);
  }

  private clearTimers(): void {
    for (const id of [...this.timers]) this.cancel(id);
    this.lineTimer = null;
  }

  private armLineTimeout(): void {
    if (this.lineTimer !== null) this.cancel(this.lineTimer);
    const words = this.lines.reduce((sum, line) => sum + (line.text.match(WORDS)?.length ?? 1), 0);
    this.lineTimer = this.timer(this.options.longestLineMs ?? words * PER_WORD_MS + LINE_SLACK_MS, () => {
      this.finish("line-timeout", false);
    });
  }

  private finish(note: string | null, cut: boolean): void {
    const run = this.lines.splice(0);
    const head = run[0];
    if (!head) return;
    this.clearTimers();
    if (note !== null) {
      this.options.onNote?.(note, head.text.slice(0, 40));
      this.call.interrupt();
    }
    for (const line of run) {
      if (cut) line.on.cut?.();
      else line.on.done();
    }
  }

  private receive(event: TavusEvent): void {
    if (event.kind === "utterance" && event.role === "pal") {
      const line = this.lines[0];
      if (line && line.inference === null && event.inference !== null && !line.started) {
        line.inference = event.inference;
      }
      return;
    }
    if (event.kind !== "pal_speaking") return;
    if (event.on) {
      this.palSpeaking = true;
      this.begin(event);
      return;
    }
    this.palSpeaking = false;
    const line = this.lines[0];
    if (!line?.started) return;
    if (event.inference !== null && line.inference !== null && event.inference !== line.inference) return;
    this.finish(null, event.interrupted);
  }

  private begin(event: Extract<TavusEvent, { kind: "pal_speaking" }>): void {
    const line = this.lines[0];
    if (!line) {
      this.strays += 1;
      this.options.onNote?.("stray-speech");
      this.call.interrupt();
      return;
    }
    if (line.started) return;
    if (event.inference !== null && line.inference !== null && event.inference !== line.inference) return;
    line.started = true;
    line.inference = line.inference ?? event.inference;
    this.clearTimers();
    this.options.onNote?.("speech-start", line.text.slice(0, 40));
    this.armLineTimeout();
    line.on.word?.(0, line.text.length);
    const wordMs = this.options.wordMs ?? 0;
    if (wordMs > 0 && line.on.word) {
      const on = line.on;
      let count = 0;
      for (const match of line.text.matchAll(WORDS)) {
        if (count++ === 0) continue;
        const at = match.index;
        this.timer(count * wordMs - wordMs, () => {
          on.word?.(at, match[0].length);
        });
      }
    }
  }
}
