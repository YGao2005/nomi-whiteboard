import type { Clock } from "../clock";

interface Entry {
  at: number;
  cancel: () => void;
}

export class LessonTimers {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly clock: Clock) {}

  get pending(): Record<string, number> {
    const now = this.clock.now();
    return Object.fromEntries([...this.entries].map(([key, entry]) => [key, Math.max(entry.at - now, 0)]));
  }

  start(key: string, afterMs: number, fire: () => void): void {
    this.stop(key);
    const entry: Entry = {
      at: this.clock.now() + afterMs,
      cancel: this.clock.after(afterMs, () => {
        if (this.entries.get(key) !== entry) return;
        this.entries.delete(key);
        fire();
      }),
    };
    this.entries.set(key, entry);
  }

  stop(key: string): void {
    this.entries.get(key)?.cancel();
    this.entries.delete(key);
  }

  stopWhere(match: (key: string) => boolean): void {
    for (const key of [...this.entries.keys()]) if (match(key)) this.stop(key);
  }

  stopAll(): void {
    for (const entry of this.entries.values()) entry.cancel();
    this.entries.clear();
  }
}
