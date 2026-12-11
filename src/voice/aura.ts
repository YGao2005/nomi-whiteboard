import { refusal, type Refusal } from "../lesson/gateway";
import type { SpeechHandlers } from "../tavus/speaker";
import type { SaidLines } from "./echo";
import { SpeechError, type SpeechLink } from "./session";

export const AURA_RATE = 24_000;
export const AURA_VOICE = "thalia";
const FIRST_BYTES = 2_880;
const LEAD_SECONDS = 0.03;
const CHARS_PER_SECOND = 15;
const TAIL_MS = 600;
const TICK_MS = 60;

export interface AuraTiming {
  chars: number;
  headersMs: number;
  firstChunkMs: number;
  firstAudioMs: number;
  warm: boolean;
  gapMs: number | null;
}

interface Warm {
  text: string;
  abort: AbortController;
  asked: number;
  chunks: Uint8Array[];
  complete: boolean;
  failed: boolean;
  headersMs: number;
  wake: (() => void) | null;
}

interface Source {
  read(): Promise<ReadableStreamReadResult<Uint8Array>>;
  cancel(): Promise<void>;
}

const MAX_UPCOMING = 8;

export interface AuraOptions {
  link: SpeechLink;
  context: AudioContext;
  voice?: string;
  now?: () => number;
  onTiming?: (timing: AuraTiming) => void;
  onFail?: (reason: string) => void;
  onRefused?: (refusal: Refusal) => void;
}

interface Line {
  text: string;
  on: SpeechHandlers;
  abort: AbortController;
  sources: AudioBufferSourceNode[];
  nextAt: number;
  startedAt: number | null;
  scheduled: number;
  complete: boolean;
  ended: boolean;
  lastWord: number;
  ticker: ReturnType<typeof setInterval> | undefined;
}

export class AuraSpeaker {
  readonly kind = "system" as const;
  speed = 1;
  private line: Line | null = null;
  private before = "";
  private lastEnd = Number.NEGATIVE_INFINITY;
  private failed = false;
  private warm: Warm | null = null;
  private upcoming: string[] = [];

  constructor(private readonly options: AuraOptions) {}

  private now(): number {
    return (this.options.now ?? (() => performance.now()))();
  }

  get speaking(): boolean {
    return this.line !== null;
  }

  recentlySpoke(): boolean {
    return this.line !== null || this.now() - this.lastEnd < TAIL_MS;
  }

  lines(): SaidLines | null {
    if (!this.recentlySpoke()) return null;
    return { current: this.line?.text ?? this.before, before: this.line ? this.before : "" };
  }

  prefetch(text: string): void {
    if (this.failed || text.trim() === "") return;
    this.upcoming = [...this.upcoming, text].slice(-MAX_UPCOMING);
    this.preload();
  }

  say(text: string, on: SpeechHandlers): void {
    this.drop();
    const warm = this.claim(text);
    if (this.failed) {
      warm?.abort.abort();
      queueMicrotask(() => {
        on.done();
      });
      return;
    }
    const line: Line = {
      text,
      on,
      abort: new AbortController(),
      sources: [],
      nextAt: 0,
      startedAt: null,
      scheduled: 0,
      complete: false,
      ended: false,
      lastWord: -1,
      ticker: undefined,
    };
    this.line = line;
    void this.fetch(line, this.now(), warm);
    this.preload();
  }

  stop(): void {
    const line = this.line;
    this.drop();
    this.dropWarm();
    this.upcoming = [];
    if (!line) return;
    this.before = line.text;
    this.lastEnd = this.now();
  }

  private drop(): void {
    const line = this.line;
    if (!line) return;
    this.line = null;
    line.ended = true;
    clearInterval(line.ticker);
    line.abort.abort();
    for (const source of line.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        continue;
      }
    }
    line.sources = [];
  }

  private claim(text: string): Warm | null {
    const at = this.upcoming.indexOf(text);
    this.upcoming = at >= 0 ? this.upcoming.slice(at + 1) : [];
    const warm = this.warm;
    if (warm?.text === text && !warm.failed) {
      this.warm = null;
      return warm;
    }
    this.dropWarm();
    return null;
  }

  private dropWarm(): void {
    this.warm?.abort.abort();
    this.warm = null;
  }

  private preload(): void {
    const text = this.upcoming[0];
    if (this.warm || text === undefined || this.failed) return;
    const warm: Warm = {
      text,
      abort: new AbortController(),
      asked: this.now(),
      chunks: [],
      complete: false,
      failed: false,
      headersMs: 0,
      wake: null,
    };
    this.warm = warm;
    void this.download(warm);
  }

  private async download(warm: Warm): Promise<void> {
    try {
      await this.options.context.resume();
      const response = await this.options.link.speak(
        warm.text,
        this.options.voice ?? AURA_VOICE,
        warm.abort.signal,
      );
      warm.headersMs = this.now() - warm.asked;
      if (!response.ok || !response.body)
        throw new SpeechError("the speech reply could not be fetched ahead");
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        warm.chunks.push(value);
        warm.wake?.();
      }
      warm.complete = true;
    } catch {
      warm.failed = true;
      if (this.warm === warm) this.warm = null;
    } finally {
      warm.wake?.();
    }
  }

  private sourceOf(warm: Warm): Source {
    return {
      read: async () => {
        for (;;) {
          const chunk = warm.chunks.shift();
          if (chunk) return { done: false, value: chunk };
          if (warm.failed) throw new SpeechError("the speech reply failed");
          if (warm.complete) return { done: true, value: undefined };
          await new Promise<void>((resolve) => {
            warm.wake = resolve;
          });
        }
      },
      cancel: () => {
        warm.abort.abort();
        return Promise.resolve();
      },
    };
  }

  private async fetch(line: Line, asked: number, warm: Warm | null): Promise<void> {
    try {
      await this.options.context.resume();
      if (warm) {
        line.abort.signal.addEventListener("abort", () => {
          warm.abort.abort();
        });
        await this.play(line, this.sourceOf(warm), asked, warm.headersMs, true);
        return;
      }
      const response = await this.options.link.speak(
        line.text,
        this.options.voice ?? AURA_VOICE,
        line.abort.signal,
      );
      const headersMs = this.now() - asked;
      if (line.ended) return;
      if (!response.ok || !response.body) {
        const refused = response.ok ? null : await refusal(response);
        throw new SpeechError(refused?.message ?? "the speech reply had no body", refused);
      }
      await this.play(line, response.body.getReader(), asked, headersMs, false);
    } catch (error) {
      if (line.ended) return;
      this.broke(line, error);
    }
  }

  private broke(line: Line, error: unknown): void {
    if (this.line !== line) return;
    this.failed = true;
    const reason = error instanceof Error ? error.message : "the speech reply failed";
    if (error instanceof SpeechError && error.refused?.limit) this.options.onRefused?.(error.refused);
    else this.options.onFail?.(reason);
    if (this.line === line) {
      this.drop();
      queueMicrotask(() => {
        line.on.done();
      });
    }
  }

  private async play(
    line: Line,
    reader: Source,
    asked: number,
    headersMs: number,
    warm: boolean,
  ): Promise<void> {
    type Bytes = Uint8Array<ArrayBuffer>;
    let leftover: Bytes = new Uint8Array(0);
    let pending: Bytes = new Uint8Array(0);
    let firstChunkMs = -1;
    const concat = (a: Uint8Array, b: Uint8Array): Bytes => {
      const joined = new Uint8Array(a.length + b.length);
      joined.set(a);
      joined.set(b, a.length);
      return joined;
    };
    const schedule = (bytes: Bytes): void => {
      const samples = new Float32Array(bytes.length / 2);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let n = 0; n < samples.length; n += 1) samples[n] = view.getInt16(n * 2, true) / 32768;
      const buffer = this.options.context.createBuffer(1, samples.length, AURA_RATE);
      buffer.copyToChannel(samples, 0);
      const source = this.options.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = this.speed;
      source.connect(this.options.context.destination);
      const context = this.options.context;
      if (line.startedAt === null) {
        line.nextAt = context.currentTime + LEAD_SECONDS;
        line.startedAt = line.nextAt;
        this.begin(line, asked, headersMs, firstChunkMs, warm);
      }
      const at = Math.max(line.nextAt, context.currentTime);
      source.start(at);
      line.nextAt = at + buffer.duration / this.speed;
      line.scheduled += buffer.duration;
      line.sources.push(source);
      source.onended = () => {
        line.sources = line.sources.filter((each) => each !== source);
        if (line.complete && line.sources.length === 0) this.finish(line);
      };
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (line.ended) {
        await reader.cancel().catch(() => undefined);
        return;
      }
      if (done) break;
      if (firstChunkMs < 0) firstChunkMs = this.now() - asked;
      let bytes = concat(leftover, value);
      const odd = bytes.length % 2;
      leftover = odd === 1 ? bytes.slice(bytes.length - 1) : new Uint8Array(0);
      if (odd === 1) bytes = bytes.slice(0, bytes.length - 1);
      pending = concat(pending, bytes);
      if (line.startedAt === null && pending.length < FIRST_BYTES) continue;
      if (pending.length > 0) schedule(pending);
      pending = new Uint8Array(0);
    }
    if (pending.length > 0) schedule(pending);
    line.complete = true;
    if (line.startedAt === null) {
      this.finish(line);
      return;
    }
    if (line.sources.length === 0) this.finish(line);
  }

  private begin(line: Line, asked: number, headersMs: number, firstChunkMs: number, warm: boolean): void {
    const context = this.options.context;
    const latency = (context.outputLatency || context.baseLatency || 0) * 1000;
    const startsAt = this.now() + LEAD_SECONDS * 1000;
    this.options.onTiming?.({
      chars: line.text.length,
      headersMs: Math.round(headersMs),
      firstChunkMs: Math.round(firstChunkMs),
      firstAudioMs: Math.round(this.now() - asked + LEAD_SECONDS * 1000 + latency),
      warm,
      gapMs: Number.isFinite(this.lastEnd) ? Math.round(startsAt - this.lastEnd) : null,
    });
    line.on.word?.(0, line.text.length);
    line.lastWord = 0;
    line.ticker = setInterval(() => {
      this.tick(line);
    }, TICK_MS);
  }

  private tick(line: Line): void {
    if (line.ended || line.startedAt === null || !line.on.word) return;
    const played = Math.max(this.options.context.currentTime - line.startedAt, 0) * this.speed;
    const total = line.complete
      ? line.scheduled
      : Math.max(line.scheduled, line.text.length / CHARS_PER_SECOND);
    const at = Math.min(Math.floor((played / total) * line.text.length), line.text.length - 1);
    const found = [...line.text.matchAll(/\S+/g)].filter((word) => word.index <= at).at(-1);
    if (found && found.index > line.lastWord) {
      line.lastWord = found.index;
      line.on.word(found.index, found[0].length);
    }
  }

  private finish(line: Line): void {
    if (line.ended || this.line !== line) return;
    clearInterval(line.ticker);
    this.line = null;
    line.ended = true;
    this.before = line.text;
    this.lastEnd = this.now();
    line.on.done();
  }
}
