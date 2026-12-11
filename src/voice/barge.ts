import { dropWords, isEcho, wordsOf, type SaidLines } from "./echo";

export const BARGE_WORDS = 3;
export const BARGE_WINDOW_MS = 4000;

export interface Cut {
  settled: string;
  pending: string;
  from: number;
  lead: number;
}

export class BargeGuard {
  private judged = 0;
  private count = 0;
  private from = 0;
  private at = 0;

  reset(): void {
    this.judged = 0;
    this.count = 0;
    this.from = 0;
    this.at = 0;
  }

  judge(settled: string, pending: string, now: number, said: SaidLines | null): Cut | null {
    if (settled.length < this.judged) this.reset();
    if (now - this.at > BARGE_WINDOW_MS) this.count = 0;
    const known = settled.slice(this.judged);
    for (const word of wordsOf(known)) {
      if (isEcho(word.text, said)) continue;
      if (this.count === 0) this.from = this.judged + word.at;
      this.count += 1;
      this.at = now;
    }
    this.judged = settled.length;
    const ahead = wordsOf(pending).filter((word) => !isEcho(word.text, said)).length;
    if (this.count + ahead < BARGE_WORDS) return null;
    const from = this.count === 0 ? this.judged : this.from;
    const kept = settled.slice(from);
    let lead = 0;
    for (const word of [...wordsOf(kept), ...wordsOf(pending)]) {
      if (!isEcho(word.text, said)) break;
      lead += 1;
    }
    const inKept = wordsOf(kept).length;
    this.reset();
    return {
      settled: dropWords(kept, lead),
      pending: lead > inKept ? dropWords(pending, lead - inKept) : pending,
      from,
      lead,
    };
  }
}
