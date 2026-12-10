import { knownParts, type Need } from "./pack";
import type { Shelf } from "./shelf";
import type { PictureSource } from "./source";

export const WAIT_MS = 15_000;

export interface WebPicturesDeps {
  source: PictureSource;
  shelf: Shelf;
  needs: (action: string) => Need[];
  waitMs?: number;
}

export class WebPictures {
  private readonly chains = new Map<string, Promise<void>>();

  constructor(private readonly deps: WebPicturesDeps) {}

  want(action: string): Promise<void> {
    const needs = this.deps.needs(action);
    return needs.length === 0
      ? Promise.resolve()
      : Promise.all(needs.map((need) => this.queue(need))).then(() => undefined);
  }

  private queue(need: Need): Promise<void> {
    const next = (this.chains.get(need.name) ?? Promise.resolve()).then(() => this.within(need));
    this.chains.set(need.name, next);
    return next;
  }

  private async within(need: Need): Promise<void> {
    const signal = AbortSignal.timeout(this.deps.waitMs ?? WAIT_MS);
    const gone = new Promise<void>((resolve) => {
      signal.addEventListener("abort", () => {
        resolve();
      });
    });
    await Promise.race([this.one(need, signal).catch(() => undefined), gone]);
  }

  private async one(need: Need, signal: AbortSignal): Promise<void> {
    const old = await this.deps.shelf.saved(need.name);
    const known = knownParts(old);
    const wanted = need.parts.filter((part) => !known.has(part));
    if (old && wanted.length === 0) return;
    const reply = await this.deps.source.fetch({ what: need.what, parts: wanted }, signal);
    if (reply) await this.deps.shelf.keep(need, wanted, reply, old);
  }
}
