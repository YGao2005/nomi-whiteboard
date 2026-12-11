import { BoardHost } from "../host/board-host";
import type { Report, Slide } from "../host/messages";
import { PACK_IDS } from "../lesson/prompt";
import { readyOf, type Ready } from "./talker";

const FAULTS = new Set(["throw", "runaway", "crash", "unknown-asset", "capped", "skipped"]);

export const measured = (blocks: string[], report: Report, first: number): Ready[] => {
  const faulted = new Set(report.errors.filter((e) => FAULTS.has(e.kind)).map((e) => e.step - first));
  return readyOf(blocks).flatMap((ready) => {
    const thing = report.things.find((t) => t.name === ready.name && t.step >= first);
    if (!thing || faulted.has(thing.step - first)) return [];
    const tags = (thing.labels ?? []).map((l) => l.text.trim()).filter(Boolean);
    return [{ ...ready, tags, box: thing.box }];
  });
};

export class PreRun {
  private readonly host = new BoardHost(1);
  private started: Promise<void> | null = null;

  constructor(private readonly shown: () => Slide | null) {}

  async ready(blocks: string[]): Promise<Ready[]> {
    await this.start();
    const base = this.shown();
    const slide: Slide =
      base && !/\bslide\(/.test(blocks[0] ?? "")
        ? { ...base, parts: [...base.parts, ...blocks] }
        : {
            v: 1,
            parts: blocks,
            packs: base?.packs ?? PACK_IDS,
            seed: base?.seed ?? 1,
            before: base ? [...(base.before ?? []), ...base.parts] : [],
          };
    await this.host.load(slide, { motion: false });
    const report = await this.host.show(slide.parts.length - 1);
    return measured(blocks, report, slide.parts.length - blocks.length);
  }

  dispose(): void {
    this.host.element.remove();
  }

  private start(): Promise<void> {
    if (!this.started) {
      Object.assign(this.host.element.style, {
        position: "fixed",
        left: "-20000px",
        top: "0",
        pointerEvents: "none",
      });
      this.host.element.setAttribute("aria-hidden", "true");
      this.host.element.tabIndex = -1;
      document.body.append(this.host.element);
      this.started = this.host.ready();
    }
    return this.started;
  }
}
