import { attach, isLine, moved, type Shape } from "./shapes";

type Delta = Map<string, Shape | null>;

interface Entry {
  before: Delta;
  after: Delta;
}

export interface Change {
  before: ReadonlyMap<string, Shape | null>;
  after: ReadonlyMap<string, Shape | null>;
}

export class SketchBoard {
  private readonly shapes = new Map<string, Shape>();
  private readonly undone: Entry[] = [];
  private readonly done: Entry[] = [];
  private readonly listeners = new Set<(change: Change) => void>();
  private count = 0;

  subscribe(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  seal(ids: readonly string[]): void {
    if (ids.length === 0) return;
    for (const id of ids) this.shapes.delete(id);
    for (const stack of [this.done, this.undone]) {
      for (const entry of stack) {
        for (const id of ids) {
          entry.before.delete(id);
          entry.after.delete(id);
        }
      }
      const kept = stack.filter((entry) => entry.after.size > 0);
      stack.splice(0, stack.length, ...kept);
    }
    this.emit({ before: new Map(), after: new Map() });
  }

  list(): Shape[] {
    return [...this.shapes.values()];
  }

  get(id: string): Shape | undefined {
    return this.shapes.get(id);
  }

  nextId(): string {
    this.count++;
    return `P${this.count.toString()}`;
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  adopt(shape: Shape): Shape {
    const known = this.shapes.get(shape.id);
    if (known) return known;
    this.shapes.set(shape.id, shape);
    return shape;
  }

  put(next: readonly Shape[]): void {
    this.commit(new Map(next.map((shape) => [shape.id, shape])));
  }

  remove(ids: readonly string[]): void {
    const gone = new Set(ids);
    const after: Delta = new Map(ids.filter((id) => this.shapes.has(id)).map((id) => [id, null]));
    for (const shape of this.shapes.values()) {
      if (gone.has(shape.id) || !isLine(shape)) continue;
      if ((shape.from !== null && gone.has(shape.from)) || (shape.to !== null && gone.has(shape.to))) {
        after.set(shape.id, {
          ...shape,
          from: shape.from !== null && gone.has(shape.from) ? null : shape.from,
          to: shape.to !== null && gone.has(shape.to) ? null : shape.to,
        });
      }
    }
    this.commit(after);
  }

  move(ids: readonly string[], dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    const moving = new Set(ids);
    const next = ids.flatMap((id) => {
      const shape = this.shapes.get(id);
      if (!shape) return [];
      const shifted = moved(shape, dx, dy);
      return [
        {
          ...shifted,
          from: shape.from !== null && moving.has(shape.from) ? shape.from : null,
          to: shape.to !== null && moving.has(shape.to) ? shape.to : null,
        },
      ];
    });
    this.put(next);
  }

  undo(): void {
    const entry = this.done.pop();
    if (!entry) return;
    this.write(entry.before);
    this.undone.push(entry);
    this.emit({ before: entry.after, after: entry.before });
  }

  redo(): void {
    const entry = this.undone.pop();
    if (!entry) return;
    this.write(entry.after);
    this.done.push(entry);
    this.emit({ before: entry.before, after: entry.after });
  }

  private commit(changes: Delta): void {
    if (changes.size === 0) return;
    const after: Delta = new Map(changes);
    const byId = new Map(this.shapes);
    for (const [id, shape] of after) {
      if (shape) byId.set(id, shape);
      else byId.delete(id);
    }
    for (const shape of byId.values()) {
      if (shape.kind !== "arrow") continue;
      const touched =
        after.has(shape.id) ||
        (shape.from !== null && after.has(shape.from)) ||
        (shape.to !== null && after.has(shape.to));
      if (!touched) continue;
      const placed = attach(shape, byId);
      after.set(shape.id, placed);
      byId.set(shape.id, placed);
    }
    const before: Delta = new Map([...after.keys()].map((id) => [id, this.shapes.get(id) ?? null]));
    this.write(after);
    this.done.push({ before, after });
    this.undone.length = 0;
    this.emit({ before, after });
  }

  private emit(change: Change): void {
    for (const listener of this.listeners) listener(change);
  }

  private write(delta: Delta): void {
    for (const [id, shape] of delta) {
      if (shape) this.shapes.set(id, shape);
      else this.shapes.delete(id);
    }
  }
}
