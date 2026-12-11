import type { Ears, EarsHandlers } from "../lesson/controller/ports";
import type { Refusal } from "../lesson/gateway";
import { AuraSpeaker, type AuraTiming } from "./aura";
import { BargeGuard } from "./barge";
import { startCapture, type Capture } from "./capture";
import { ListenLink, type ListenOptions } from "./link";
import type { SpeechLink } from "./session";
import { Transcript } from "./transcript";

export interface VoiceOptions {
  link: SpeechLink;
  context?: AudioContext;
  capture?: typeof startCapture;
  socket?: ListenOptions["socket"];
  now?: () => number;
  onBarge: () => void;
  onDown: (reason: string) => void;
  onRefused: (refusal: Refusal) => void;
  onNote?: (name: string, detail?: string) => void;
  rotateBeforeMs?: number;
}

export class VoiceEars implements Ears {
  muted = false;

  constructor(private readonly voice: DeepgramVoice) {}

  start(on: EarsHandlers): boolean {
    return !this.muted && this.voice.attach(on);
  }

  stop(): void {
    this.voice.detach();
  }
}

export class DeepgramVoice {
  readonly speaker: AuraSpeaker;
  readonly context: AudioContext;
  readonly ears = new VoiceEars(this);
  echoCancel = false;
  private readonly transcript = new Transcript();
  private readonly guard = new BargeGuard();
  private readonly listen: ListenLink;
  private capture: Capture | null = null;
  private handlers: EarsHandlers | null = null;
  private carry = false;
  private closed = false;
  private silence = new ArrayBuffer(0);

  constructor(private readonly options: VoiceOptions) {
    this.context = options.context ?? new AudioContext();
    this.speaker = new AuraSpeaker({
      link: options.link,
      context: this.context,
      ...(options.now ? { now: options.now } : {}),
      onTiming: (timing: AuraTiming) => {
        options.onNote?.("aura:first-audio", JSON.stringify(timing));
      },
      onFail: options.onDown,
      onRefused: options.onRefused,
    });
    this.listen = new ListenLink({
      link: options.link,
      ...(options.socket ? { socket: options.socket } : {}),
      ...(options.rotateBeforeMs === undefined ? {} : { rotateBeforeMs: options.rotateBeforeMs }),
      events: {
        result: (isFinal, text) => {
          this.heard(isFinal, text);
        },
        refused: options.onRefused,
        down: options.onDown,
      },
    });
  }

  private now(): number {
    return (this.options.now ?? (() => performance.now()))();
  }

  get muted(): boolean {
    return this.ears.muted;
  }

  private get attached(): boolean {
    return this.handlers !== null;
  }

  get speaking(): boolean {
    return this.speaker.speaking;
  }

  async open(): Promise<void> {
    await this.context.resume();
    const capture = await (this.options.capture ?? startCapture)({
      context: this.context,
      onChunk: (pcm) => {
        this.chunk(pcm);
      },
    });
    this.capture = capture;
    this.echoCancel = capture.echoCancel;
    this.options.onNote?.("voice:mic", capture.echoCancel ? "echo-cancel" : "gated");
    try {
      await this.listen.start();
    } catch (error) {
      capture.stop();
      this.capture = null;
      throw error;
    }
  }

  close(): void {
    this.closed = true;
    this.speaker.stop();
    this.listen.close();
    this.capture?.stop();
    this.capture = null;
    this.handlers = null;
    void this.context.close().catch(() => undefined);
  }

  attach(on: EarsHandlers): boolean {
    if (this.closed) return false;
    this.handlers = on;
    if (!this.carry) {
      this.transcript.rebase();
      return true;
    }
    const view = this.transcript.view();
    if (view.settled !== "" || view.pending !== "") on.words(view.settled, view.pending);
    return true;
  }

  detach(): void {
    this.handlers = null;
    this.guard.reset();
    this.transcript.rebase();
  }

  private chunk(pcm: ArrayBuffer): void {
    if (this.closed) return;
    const deaf = this.muted || (!this.echoCancel && this.speaker.recentlySpoke());
    if (!deaf) {
      this.listen.send(pcm);
      return;
    }
    if (this.silence.byteLength !== pcm.byteLength) this.silence = new ArrayBuffer(pcm.byteLength);
    this.listen.send(this.silence.slice(0));
  }

  private heard(isFinal: boolean, text: string): void {
    if (this.closed || this.muted) return;
    this.transcript.push(isFinal, text);
    if (this.handlers) {
      const view = this.transcript.view();
      this.handlers.words(view.settled, view.pending);
      return;
    }
    if (!this.speaker.recentlySpoke()) {
      this.guard.reset();
      this.transcript.rebase();
      return;
    }
    const decided = this.now();
    const cut = this.guard.judge(
      this.transcript.settled,
      this.transcript.pending,
      decided,
      this.speaker.lines(),
    );
    if (!cut) return;
    this.transcript.rebaseAt(cut.from, cut.lead);
    this.carry = true;
    try {
      this.options.onBarge();
    } finally {
      this.carry = false;
    }
    if (!this.attached) this.transcript.rebase();
    this.options.onNote?.("barge", JSON.stringify({ toSilenceMs: Math.round(this.now() - decided) }));
  }
}
