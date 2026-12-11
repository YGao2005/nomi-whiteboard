import type { TavusCall } from "./call";
import type { TavusGateway } from "./gateway";

export interface WatchOptions {
  hiddenMs?: number;
  idleMs?: number;
  beatMs?: number;
  now?: () => number;
  every?: (fn: () => void, ms: number) => () => void;
  page?: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;
  onSeconds?: (seconds: number) => void;
}

export const HIDDEN_MS = 15_000;
export const IDLE_MS = 45_000;
export const BEAT_MS = 5_000;

const interval = (fn: () => void, ms: number) => {
  const id = setInterval(fn, ms);
  return () => {
    clearInterval(id);
  };
};

export class CallWatch {
  private readonly stops: (() => void)[] = [];
  private hiddenSince: number | null = null;
  private heardAt: number;
  private speaking = { user: false, pal: false };
  private beating = false;

  constructor(
    private readonly call: TavusCall,
    private readonly gateway: TavusGateway,
    private readonly options: WatchOptions = {},
  ) {
    this.heardAt = this.now();
    const page = options.page ?? document;
    const visibility = () => {
      this.hiddenSince = page.visibilityState === "hidden" ? this.now() : null;
    };
    page.addEventListener("visibilitychange", visibility);
    this.stops.push(() => {
      page.removeEventListener("visibilitychange", visibility);
    });
    this.stops.push(
      call.subscribe((event) => {
        if (event.kind === "user_speaking") this.speaking.user = event.on;
        if (event.kind === "pal_speaking") this.speaking.pal = event.on;
        if (event.kind === "user_speaking" || event.kind === "pal_speaking" || event.kind === "utterance") {
          this.heardAt = this.now();
        }
      }),
    );
    const every = options.every ?? interval;
    this.stops.push(
      every(() => {
        this.tick();
      }, 1000),
    );
    this.stops.push(
      every(() => {
        void this.beat();
      }, options.beatMs ?? BEAT_MS),
    );
  }

  private now(): number {
    return (this.options.now ?? (() => performance.now()))();
  }

  heard(): void {
    this.heardAt = this.now();
  }

  seconds(): number {
    const from = this.call.createdAt;
    if (from === null) return 0;
    return Math.max(0, ((this.call.endedAt ?? this.now()) - from) / 1000);
  }

  tick(): void {
    if (this.call.phase === "ended") {
      this.options.onSeconds?.(this.seconds());
      this.stop();
      return;
    }
    this.options.onSeconds?.(this.seconds());
    if (this.call.phase !== "live") return;
    const now = this.now();
    if (this.hiddenSince !== null && now - this.hiddenSince > (this.options.hiddenMs ?? HIDDEN_MS)) {
      void this.call.end("hidden");
      return;
    }
    const busy = this.speaking.user || this.speaking.pal;
    if (!busy && now - this.heardAt > (this.options.idleMs ?? IDLE_MS)) void this.call.end("idle");
  }

  private async beat(): Promise<void> {
    const id = this.call.conversationId;
    if (this.beating || this.call.phase !== "live" || id === null || !this.gateway.beat) return;
    this.beating = true;
    try {
      if (!(await this.gateway.beat(id))) void this.call.end("gone");
    } catch {
      return;
    } finally {
      this.beating = false;
    }
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
  }
}
