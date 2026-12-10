import { facade } from "./brain";
import type { Clock } from "./clock";
import type { Chat, Fixtures, ModelCall } from "./types";

export interface ModelSink {
  budget(low: boolean): void;
  delta(text: string): void;
  end(): void;
  fail(error: { message: string; limit: boolean; resetAt?: number; text?: string }): void;
}

export interface ModelTransport {
  open(call: ModelCall, sink: ModelSink): () => void;
  complete?(chat: Chat, signal: AbortSignal): Promise<string>;
}

export const HANG = '{"t":"hang"}';

export class ReplayTransport implements ModelTransport {
  private readonly replay: InstanceType<ReturnType<typeof facade>["Replay"]>;
  private readonly clock: Clock;
  private readonly lineMs: number;

  constructor(options: { fixtures: Fixtures; clock: Clock; lineMs?: number }) {
    this.replay = new (facade().Replay)(JSON.stringify(options.fixtures));
    this.clock = options.clock;
    this.lineMs = options.lineMs ?? 200;
  }

  open(call: ModelCall, sink: ModelSink): () => void {
    const lines = JSON.parse(this.replay.reply(JSON.stringify(call.brief))) as string[];
    const hang = lines.indexOf(HANG);
    const read = hang < 0 ? lines : lines.slice(0, hang);
    const cancels = read.map((line, k) =>
      this.clock.after(this.lineMs * (k + 1), () => {
        sink.delta(`${line}\n`);
      }),
    );
    if (hang < 0) {
      cancels.push(
        this.clock.after(this.lineMs * (read.length + 1), () => {
          sink.end();
        }),
      );
    }
    return () => {
      for (const cancel of cancels) cancel();
    };
  }
}
