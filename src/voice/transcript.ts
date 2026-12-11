import { dropWords, wordsOf } from "./echo";

export class Transcript {
  settled = "";
  pending = "";
  private base = 0;
  private lead = 0;

  push(isFinal: boolean, text: string): void {
    const said = text.trim();
    if (isFinal) {
      if (said !== "") this.settled = this.settled === "" ? said : `${this.settled} ${said}`;
      this.pending = "";
      return;
    }
    this.pending = said;
  }

  rebase(): void {
    this.base = this.settled.length;
    this.lead = 0;
  }

  rebaseAt(at: number, lead: number): void {
    this.base = Math.min(Math.max(at, 0), this.settled.length);
    this.lead = lead;
  }

  get empty(): boolean {
    const { settled, pending } = this.view();
    return settled === "" && pending === "";
  }

  view(): { settled: string; pending: string } {
    const settled = this.settled.slice(this.base).trim();
    if (this.lead === 0) return { settled, pending: this.pending };
    const inSettled = wordsOf(settled).length;
    return {
      settled: dropWords(settled, this.lead),
      pending: this.lead > inSettled ? dropWords(this.pending, this.lead - inSettled) : this.pending,
    };
  }
}
