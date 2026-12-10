import type { SpeechHandlers } from "./speaker";

export interface Synth {
  speak(utterance: SpeechSynthesisUtterance): void;
  cancel(): void;
}

export class BrowserSpeaker {
  readonly kind = "system" as const;
  speed = 1;
  private token = 0;

  constructor(private readonly synth: Synth = window.speechSynthesis) {}

  say(text: string, on: SpeechHandlers): void {
    const mine = ++this.token;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = this.speed;
    utterance.onboundary = (event) => {
      if (mine === this.token) on.word?.(event.charIndex, event.charLength || 1);
    };
    const end = () => {
      if (mine === this.token) on.done();
    };
    utterance.onend = end;
    utterance.onerror = end;
    this.synth.speak(utterance);
  }

  stop(): void {
    this.token += 1;
    this.synth.cancel();
  }
}
