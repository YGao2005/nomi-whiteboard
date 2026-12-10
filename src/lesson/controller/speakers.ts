import type { Clock } from "../clock";
import type { Speaker, SpeechHandlers } from "./ports";

export class ClockSpeaker implements Speaker {
  readonly kind = "system";
  speed = 1;
  said: string[] = [];
  private cancels: (() => void)[] = [];

  constructor(
    private readonly clock: Clock,
    private readonly wordMs: number,
  ) {}

  say(text: string, on: SpeechHandlers): void {
    this.said.push(text);
    const spans = [...text.matchAll(/\P{White_Space}+/gu)];
    spans.forEach((span, at) => {
      this.cancels.push(
        this.clock.after(this.wordMs * (at + 1), () => {
          on.word?.(span.index, span[0].length);
        }),
      );
    });
    this.cancels.push(this.clock.after(this.wordMs * (spans.length + 1), on.done));
  }

  stop(): void {
    for (const cancel of this.cancels) cancel();
    this.cancels = [];
  }
}
