import type { SpeechHandlers } from "./speaker";

export interface Voice {
  readonly kind: "system" | "tavus";
  speed: number;
  say(text: string, on: SpeechHandlers): void;
  stop(): void;
  prefetch?(text: string): void;
}

export class FallbackSpeaker {
  private active: Voice;
  private next: Voice | null = null;
  private line: { text: string; on: SpeechHandlers } | null = null;
  fellBack = false;

  constructor(
    private readonly primary: Voice,
    private readonly secondary: Voice,
  ) {
    this.active = primary;
  }

  get kind(): "system" | "tavus" {
    return this.active.kind;
  }

  get speed(): number {
    return this.active.speed;
  }

  set speed(value: number) {
    this.primary.speed = value;
    this.secondary.speed = value;
  }

  queue(voice: Voice): void {
    this.next = voice;
  }

  prefetch(text: string): void {
    this.active.prefetch?.(text);
  }

  say(text: string, on: SpeechHandlers): void {
    if (this.next) {
      this.active.stop();
      this.active = this.next;
      this.next = null;
    }
    const line = { text, on };
    this.line = line;
    this.active.say(text, {
      ...(on.word ? { word: on.word } : {}),
      done: () => {
        if (this.line === line) this.line = null;
        on.done();
      },
      ...(on.cut ? { cut: on.cut } : {}),
    });
  }

  stop(): void {
    this.line = null;
    this.active.stop();
  }

  fallBack(): void {
    if (this.fellBack) return;
    this.fellBack = true;
    const line = this.line;
    this.primary.stop();
    this.active = this.secondary;
    if (line) this.say(line.text, line.on);
  }
}
