import type { SpeechHandlers } from "./speaker";

interface Line {
  text: string;
  words: number;
  on: SpeechHandlers;
}

export interface FaceSpeakerOptions {
  wordsPerSecond?: number;
  staleMs?: number;
  now?: () => number;
  every?: (fn: () => void, ms: number) => () => void;
}

const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;

const charAt = (text: string, word: number): number => {
  const found = [...text.matchAll(/\S+/g)][word];
  return found?.index ?? text.length;
};

export class FaceSpeaker {
  readonly kind = "tavus" as const;
  speed = 1;
  private readonly queue: Line[] = [];
  private spoken = 0;
  private offset = 0;
  private speaking = false;
  private streamed = false;
  private startedAt = 0;
  private idleSince: number;
  private silent = false;
  private readonly stopTimer: () => void;

  constructor(private readonly options: FaceSpeakerOptions = {}) {
    this.idleSince = this.now();
    const every =
      options.every ??
      ((fn: () => void, ms: number) => {
        const id = setInterval(fn, ms);
        return () => {
          clearInterval(id);
        };
      });
    this.stopTimer = every(() => {
      this.tick();
    }, 200);
  }

  private now(): number {
    return (this.options.now ?? (() => performance.now()))();
  }

  dispose(): void {
    this.stopTimer();
  }

  say(text: string, on: SpeechHandlers): void {
    if (this.silent) {
      queueMicrotask(() => {
        on.done();
      });
      return;
    }
    this.queue.push({ text, words: Math.max(1, countWords(text)), on });
    if (!this.speaking) this.idleSince = Math.min(this.idleSince, this.now());
    this.advance();
  }

  stop(): void {
    for (const line of this.queue.splice(0)) line.on.cut?.();
    this.offset = 0;
    this.spoken = 0;
  }

  started(): void {
    this.silent = false;
    this.speaking = true;
    this.streamed = false;
    this.startedAt = this.now();
    this.spoken = 0;
    this.offset = 0;
  }

  heard(words: number): void {
    this.streamed = true;
    this.spoken = Math.max(this.spoken, words);
    this.advance();
  }

  stopped(): void {
    this.speaking = false;
    this.idleSince = this.now();
    this.spoken = Infinity;
    this.advance();
    this.spoken = 0;
    this.offset = 0;
  }

  private tick(): void {
    if (this.speaking && !this.streamed) {
      const rate = this.options.wordsPerSecond ?? 2.5;
      this.spoken = Math.max(this.spoken, ((this.now() - this.startedAt) / 1000) * rate);
      this.advance();
      return;
    }
    if (
      !this.speaking &&
      this.queue.length > 0 &&
      this.now() - this.idleSince > (this.options.staleMs ?? 4000)
    ) {
      this.silent = true;
      this.spoken = Infinity;
      this.advance();
      this.spoken = 0;
      this.offset = 0;
      this.idleSince = this.now();
    }
  }

  private advance(): void {
    while (this.queue.length > 0) {
      const line = this.queue[0];
      if (!line) return;
      const into = this.spoken - this.offset;
      if (into < line.words) {
        if (into > 0) line.on.word?.(charAt(line.text, Math.floor(into)), 1);
        return;
      }
      this.queue.shift();
      this.offset += line.words;
      line.on.done();
    }
  }
}
