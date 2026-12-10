export interface Clock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

export class RealClock implements Clock {
  now(): number {
    return Math.round(performance.now());
  }

  after(ms: number, run: () => void): () => void {
    const handle = setTimeout(run, ms);
    return () => {
      clearTimeout(handle);
    };
  }
}

interface Task {
  at: number;
  seq: number;
  run: () => void;
  live: boolean;
}

export class ManualClock implements Clock {
  private time = 0;
  private seq = 0;
  private tasks: Task[] = [];

  now(): number {
    return this.time;
  }

  after(ms: number, run: () => void): () => void {
    const task: Task = { at: this.time + ms, seq: this.seq++, run, live: true };
    this.tasks.push(task);
    return () => {
      task.live = false;
    };
  }

  run(limit = 5000): void {
    for (let ran = 0; ; ran++) {
      this.tasks = this.tasks.filter((task) => task.live);
      const next = this.tasks.reduce<Task | null>(
        (best, task) =>
          !best || task.at < best.at || (task.at === best.at && task.seq < best.seq) ? task : best,
        null,
      );
      if (!next) return;
      if (ran >= limit) throw new Error(`the clock ran ${String(limit)} tasks and is not done`);
      next.live = false;
      this.time = Math.max(this.time, next.at);
      next.run();
    }
  }
}
