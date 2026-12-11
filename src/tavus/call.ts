import type { DailyFactory, DailyPort } from "./daily";
import { interaction, parseEvent, type TavusEvent } from "./events";
import type { TavusGateway } from "./gateway";
import { openMicLevel, type MicLevel } from "./mic-level";

export type EndReason = "leave" | "pagehide" | "cap" | "error" | "gone" | "stop" | "hidden" | "idle";

export interface CallOptions {
  gateway: TavusGateway;
  daily: DailyFactory;
  audioSource?: MediaStreamTrack | boolean | Promise<MediaStreamTrack | boolean>;
  video?: boolean | Promise<boolean>;
  capSeconds?: number;
  onEnd?: (reason: EndReason) => void;
  onLocalVideo?: (track: MediaStreamTrack | null) => void;
  onTrack?: (kind: "video" | "audio", track: MediaStreamTrack) => void;
  onMark?: (name: string) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  page?: Pick<Window, "addEventListener" | "removeEventListener">;
}

export type CallPhase = "idle" | "starting" | "live" | "ended";

type Listener = (event: TavusEvent) => void;

export class TavusCall {
  phase: CallPhase = "idle";
  conversationId: string | null = null;
  capSeconds: number | null = null;
  channel: string | null = null;
  realtime: { url: string; key: string } | null = null;
  createdAt: number | null = null;
  endedAt: number | null = null;
  endedBy: EndReason | null = null;
  readonly marks: { name: string; at: number; detail?: string }[] = [];
  private port: DailyPort | null = null;
  private readonly listeners = new Set<Listener>();
  private capTimer: unknown = null;
  private ending: Promise<void> | null = null;
  private palOn = false;
  private userOn = false;
  private present = false;
  private readonly seen = new Set<string>();
  private sharing = false;
  private readonly unparsed = new Set<string>();
  private mic: MicLevel | null = null;
  private readonly unload = () => {
    void this.end("pagehide");
  };

  constructor(private readonly options: CallOptions) {}

  private mark(name: string, detail?: string): void {
    const now = this.options.now ?? (() => performance.now());
    this.marks.push({ name, at: now(), ...(detail === undefined ? {} : { detail }) });
    this.options.onMark?.(name);
  }

  private over(): boolean {
    return this.phase === "ended";
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  async start(): Promise<void> {
    if (this.phase !== "idle") return;
    this.phase = "starting";
    const page = this.options.page ?? window;
    page.addEventListener("pagehide", this.unload);
    page.addEventListener("beforeunload", this.unload);
    this.mark("start");
    try {
      const source = this.options.audioSource ?? true;
      const audioSource = source instanceof Promise ? await source : source;
      const camera = this.options.video ?? true;
      const video = camera instanceof Promise ? await camera : camera;
      if (this.over()) return;
      if (typeof audioSource === "object") this.mic = openMicLevel(audioSource);
      const started = await this.options.gateway.start();
      this.conversationId = started.conversationId;
      this.channel = started.channel ?? null;
      this.realtime = started.realtime ?? null;
      this.mark("created");
      this.createdAt = (this.options.now ?? (() => performance.now()))();
      const cap = Math.min(started.maxSeconds, this.options.capSeconds ?? started.maxSeconds);
      this.capSeconds = cap;
      const set = this.options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
      this.capTimer = set(() => {
        void this.end("cap");
      }, cap * 1000);
      if (this.over()) {
        await this.options.gateway.end(started.conversationId);
        return;
      }
      const port = await this.options.daily({
        audioSource,
        video,
      });
      this.port = port;
      port.onMessage((data) => {
        this.receive(data);
      });
      port.onTrack((kind, track) => {
        this.mark(`track:${kind}`);
        this.options.onTrack?.(kind, track);
      });
      port.onLocalVideo?.((track) => {
        this.options.onLocalVideo?.(track);
      });
      port.onLeft(() => {
        void this.end("gone");
      });
      port.onError((message) => {
        this.mark("daily-error", message);
        void this.end("error");
      });
      if (this.over()) {
        await port.leave();
        return;
      }
      await port.join(started.url);
      this.mark("joined");
      if (this.over()) return;
      this.phase = "live";
    } catch (error) {
      await this.end("error");
      throw error;
    }
  }

  private receive(data: unknown): void {
    const type = (data as { event_type?: unknown } | null)?.event_type;
    if (typeof type === "string" && !this.seen.has(type)) {
      this.seen.add(type);
      this.mark("msg", type);
    }
    const event = parseEvent(data);
    if (!event) {
      const type = (data as { event_type?: unknown } | null)?.event_type;
      if (typeof type === "string" && !this.unparsed.has(type)) {
        this.unparsed.add(type);
        this.mark("event", type);
      }
      return;
    }
    if (event.kind === "present") {
      if (this.present) return;
      this.present = true;
      this.mark("pal-present");
    }
    if (event.kind === "left") this.mark("pal-left");
    if (event.kind === "pal_speaking") {
      if (event.on === this.palOn) return;
      this.palOn = event.on;
    }
    if (event.kind === "user_speaking") {
      if (event.on === this.userOn) return;
      this.userOn = event.on;
    }
    if (event.kind === "perception") this.mark("perception", `${event.name} ${event.args.slice(0, 80)}`);
    for (const fn of [...this.listeners]) fn(event);
  }

  send(type: string, properties?: Record<string, unknown>): boolean {
    if (this.phase !== "live" || !this.port || !this.conversationId) return false;
    this.port.send(interaction(this.conversationId, type, properties));
    return true;
  }

  echo(text: string): boolean {
    const sent = this.send("conversation.echo", { modality: "text", text, done: true });
    if (sent) this.mark("echo", text.slice(0, 40));
    return sent;
  }

  micLevel(): number | null {
    return this.mic?.read() ?? null;
  }

  setMic(on: boolean): void {
    this.port?.setLocalAudio?.(on);
    this.mark(on ? "mic-on" : "mic-off");
  }

  async shareBoard(stream: MediaStream): Promise<boolean> {
    const port = this.port;
    if (this.phase !== "live" || !port?.startScreenShare) return false;
    try {
      await port.startScreenShare(stream);
    } catch (error) {
      this.mark("board-share-failed", error instanceof Error ? error.message : String(error));
      return false;
    }
    if (this.over()) return false;
    this.sharing = true;
    this.mark("board-share");
    return true;
  }

  stopBoard(): void {
    if (!this.sharing) return;
    this.sharing = false;
    try {
      this.port?.stopScreenShare?.();
    } catch {
      this.mark("board-share-failed", "stop");
    }
    this.mark("board-share-stopped");
  }

  setCamera(on: boolean): void {
    this.port?.setLocalVideo?.(on);
    this.mark(on ? "camera-on" : "camera-off");
  }

  interrupt(): boolean {
    const sent = this.send("conversation.interrupt");
    if (sent) this.mark("interrupt");
    return sent;
  }

  end(reason: EndReason): Promise<void> {
    if (this.ending) return this.ending;
    if (this.phase === "idle") {
      this.phase = "ended";
      this.endedBy = reason;
      return Promise.resolve();
    }
    this.endedBy = reason;
    this.ending = this.finish();
    return this.ending;
  }

  private async finish(): Promise<void> {
    const clear =
      this.options.clearTimer ??
      ((id) => {
        clearTimeout(id as ReturnType<typeof setTimeout>);
      });
    if (this.capTimer !== null) clear(this.capTimer);
    this.capTimer = null;
    (this.options.page ?? window).removeEventListener("pagehide", this.unload);
    (this.options.page ?? window).removeEventListener("beforeunload", this.unload);
    const id = this.conversationId;
    this.phase = "ended";
    this.endedAt = (this.options.now ?? (() => performance.now()))();
    this.mark("ending", this.endedBy ?? "");
    this.stopBoard();
    this.mic?.dispose();
    this.mic = null;
    const beaconed = id !== null && this.endedBy === "pagehide" && this.options.gateway.beacon?.(id) === true;
    if (beaconed) this.mark("beacon");
    await Promise.allSettled([
      id === null || beaconed ? Promise.resolve() : this.options.gateway.end(id),
      this.port ? this.port.leave() : Promise.resolve(),
    ]);
    this.mark("ended");
    this.options.onEnd?.(this.endedBy ?? "leave");
  }
}
