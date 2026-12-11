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
  private line: Line | null = null;
  private waiting: { text: string; on: SpeechHandlers } | null = null;
  private held = false;
  private palSpeaking = false;
  private timers: unknown[] = [];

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
    const busy = this.line !== null || this.palSpeaking;
    this.line = null;
    this.waiting = null;
    this.clearTimers();
    if (busy) this.call.interrupt();
  }

  hold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (on) {
      if (this.palSpeaking || this.line !== null) this.call.interrupt();
      return;
    }
    const next = this.waiting;
    this.waiting = null;
    if (next) this.send(next.text, next.on);
  }

  private send(text: string, on: SpeechHandlers): void {
    this.clearTimers();
    this.line = { text, on, started: false, inference: null };
    if (!this.call.echo(text)) {
      this.line = null;
      this.options.onNote?.("echo-dropped", text.slice(0, 40));
      on.done();
      return;
    }
    this.timer(this.options.startTimeoutMs ?? 10_000, () => {
      this.finish("start-timeout", false);
    });
  }

  private timer(ms: number, fn: () => void): void {
    const set = this.options.setTimer ?? ((f, t) => setTimeout(f, t));
    this.timers.push(set(fn, ms));
  }

  private clearTimers(): void {
    const clear =
      this.options.clearTimer ??
      ((id) => {
        clearTimeout(id as ReturnType<typeof setTimeout>);
      });
    for (const id of this.timers) clear(id);
    this.timers = [];
  }

  private finish(note: string | null, cut: boolean): void {
    const line = this.line;
    if (!line) return;
    this.line = null;
    this.clearTimers();
    if (note !== null) {
      this.options.onNote?.(note, line.text.slice(0, 40));
      this.call.interrupt();
    }
    if (cut) line.on.cut?.();
    else line.on.done();
  }

  private receive(event: TavusEvent): void {
    if (event.kind === "utterance" && event.role === "pal") {
      const line = this.line;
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
    const line = this.line;
    if (!line?.started) return;
    if (event.inference !== null && line.inference !== null && event.inference !== line.inference) return;
    this.finish(null, event.interrupted);
  }

  private begin(event: Extract<TavusEvent, { kind: "pal_speaking" }>): void {
    const line = this.line;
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
    const words = line.text.match(WORDS)?.length ?? 1;
    this.timer(this.options.longestLineMs ?? words * PER_WORD_MS + LINE_SLACK_MS, () => {
      this.finish("line-timeout", false);
    });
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
