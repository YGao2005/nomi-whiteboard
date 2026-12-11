import type { Refusal } from "../lesson/gateway";
import { SpeechError, type SpeechLink } from "./session";

export interface ListenEvents {
  result(isFinal: boolean, text: string): void;
  refused(refusal: Refusal): void;
  down(reason: string): void;
}

export interface ListenOptions {
  link: SpeechLink;
  events: ListenEvents;
  socket?: (url: string, protocols: string[]) => WebSocket;
  rotateBeforeMs?: number;
  openTimeoutMs?: number;
  retries?: number;
  retryMs?: number;
}

const CLOSE_STREAM = '{"type":"CloseStream"}';
const KEEP_ALIVE = '{"type":"KeepAlive"}';
export const KEEP_ALIVE_MS = 4_000;
const ROTATE_BEFORE_MS = 8_000;
const OPEN_TIMEOUT_MS = 8_000;
const RETRIES = 3;
const RETRY_MS = 400;
const STEADY_MS = 5_000;

interface Message {
  type?: unknown;
  is_final?: unknown;
  channel?: { alternatives?: { transcript?: unknown }[] };
  status?: unknown;
  error?: unknown;
  limit?: unknown;
  reset_at?: unknown;
}

const refusalOf = (message: Message): Refusal => {
  const status = typeof message.status === "number" ? message.status : 503;
  const reason = typeof message.error === "string" ? message.error : "refused";
  const limit =
    status === 429 &&
    typeof message.limit === "string" &&
    message.limit !== "rate_limit" &&
    message.limit.endsWith("_limit");
  const reset = typeof message.reset_at === "string" ? Date.parse(message.reset_at) : Number.NaN;
  return {
    message: `HTTP ${String(status)}: ${reason}`,
    limit,
    ...(Number.isFinite(reset) ? { resetAt: reset } : {}),
  };
};

export class ListenLink {
  private active: WebSocket | null = null;
  private readonly draining = new Set<WebSocket>();
  private rotateTimer: ReturnType<typeof setTimeout> | undefined;
  private maxSeconds = 60;
  private closed = false;
  private stopped = false;
  private failures = 0;
  private openedAt = 0;
  private lastSentAt = 0;
  sent = 0;

  constructor(private readonly options: ListenOptions) {}

  private get over(): boolean {
    return this.closed;
  }

  get open(): boolean {
    return this.active?.readyState === WebSocket.OPEN;
  }

  async start(): Promise<void> {
    const socket = await this.connect();
    this.use(socket);
  }

  send(pcm: ArrayBuffer): void {
    const socket = this.active;
    if (socket?.readyState !== WebSocket.OPEN) return;
    this.sent += pcm.byteLength;
    this.lastSentAt = Date.now();
    socket.send(pcm);
  }

  idle(): void {
    const socket = this.active;
    if (socket?.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (now - this.lastSentAt < KEEP_ALIVE_MS) return;
    this.lastSentAt = now;
    socket.send(KEEP_ALIVE);
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.rotateTimer);
    for (const socket of [this.active, ...this.draining]) {
      if (!socket) continue;
      socket.onmessage = null;
      socket.onclose = null;
      if (socket.readyState === WebSocket.OPEN) socket.send(CLOSE_STREAM);
      socket.close();
    }
    this.active = null;
    this.draining.clear();
  }

  private async connect(): Promise<WebSocket> {
    const ticket = await this.options.link.ticket();
    this.maxSeconds = ticket.maxSeconds;
    const make = this.options.socket ?? ((url, protocols) => new WebSocket(url, protocols));
    const socket = make(this.options.link.listenUrl(), this.options.link.listenProtocols(ticket.ticket));
    socket.binaryType = "arraybuffer";
    return await new Promise<WebSocket>((resolve, reject) => {
      let settled = false;
      const fail = (reason: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.onmessage = null;
        socket.onclose = null;
        socket.close();
        reject(new SpeechError(reason));
      };
      const timer = setTimeout(() => {
        fail("the speech socket did not open");
      }, this.options.openTimeoutMs ?? OPEN_TIMEOUT_MS);
      socket.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.onmessage = (event: MessageEvent) => {
          this.receive(event);
        };
        socket.onclose = (event: CloseEvent) => {
          this.ended(socket, event.code);
        };
        resolve(socket);
      };
      socket.onclose = () => {
        fail("the speech socket closed");
      };
      socket.onerror = () => {
        fail("the speech socket failed");
      };
    });
  }

  private use(socket: WebSocket): void {
    const old = this.active;
    this.active = socket;
    this.openedAt = Date.now();
    this.lastSentAt = this.openedAt;
    if (old && old.readyState === WebSocket.OPEN) {
      this.draining.add(old);
      old.send(CLOSE_STREAM);
    }
    clearTimeout(this.rotateTimer);
    const wait = Math.max(this.maxSeconds * 1000 - (this.options.rotateBeforeMs ?? ROTATE_BEFORE_MS), 1_000);
    this.rotateTimer = setTimeout(() => {
      void this.rotate();
    }, wait);
  }

  private async rotate(): Promise<void> {
    if (this.closed) return;
    try {
      const socket = await this.connect();
      if (this.over) {
        socket.close();
        return;
      }
      this.use(socket);
    } catch (error) {
      this.lost(error instanceof SpeechError ? error : new SpeechError("the speech socket could not rotate"));
    }
  }

  private parse(event: MessageEvent): Message | null {
    if (typeof event.data !== "string") return null;
    try {
      return JSON.parse(event.data) as Message;
    } catch {
      return null;
    }
  }

  private receive(event: MessageEvent): void {
    if (this.closed) return;
    const message = this.parse(event);
    if (!message) return;
    if (message.type === "NomiRefused") {
      this.stopped = true;
      this.options.events.refused(refusalOf(message));
      return;
    }
    if (message.type !== "Results") return;
    const transcript = message.channel?.alternatives?.[0]?.transcript;
    if (typeof transcript === "string") this.options.events.result(message.is_final === true, transcript);
  }

  private ended(socket: WebSocket, code: number): void {
    if (this.draining.delete(socket)) return;
    if (this.closed || socket !== this.active) return;
    this.active = null;
    this.lost(new SpeechError(`the speech socket closed (${String(code)})`));
  }

  private lost(error: SpeechError): void {
    if (this.closed || this.stopped) return;
    if (error.refused) {
      this.options.events.refused(error.refused);
      return;
    }
    if (Date.now() - this.openedAt > STEADY_MS) this.failures = 0;
    this.failures += 1;
    if (this.failures > (this.options.retries ?? RETRIES)) {
      this.options.events.down(error.message);
      return;
    }
    setTimeout(
      () => {
        if (this.closed) return;
        this.connect().then(
          (socket) => {
            if (this.closed) socket.close();
            else this.use(socket);
          },
          (reason: unknown) => {
            this.lost(reason instanceof SpeechError ? reason : new SpeechError("the speech socket failed"));
          },
        );
      },
      (this.options.retryMs ?? RETRY_MS) * this.failures,
    );
  }
}
