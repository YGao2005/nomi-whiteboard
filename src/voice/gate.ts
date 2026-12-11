export const MIN_LEVEL = 0.012;
export const FLOOR_RATIO = 2.5;
export const FLOOR_CHUNKS = 30;
export const HANGOVER_CHUNKS = 8;
export const PREROLL_CHUNKS = 3;
const FLOOR_CEILING = 0.016;

export const levelOf = (pcm: ArrayBuffer): number => {
  const samples = new Int16Array(pcm, 0, Math.floor(pcm.byteLength / 2));
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length) / 32768;
};

export class VoiceGate {
  private levels: number[] = [];
  private voiced = false;
  private quiet = 0;
  private roll: ArrayBuffer[] = [];

  get open(): boolean {
    return this.voiced;
  }

  push(pcm: ArrayBuffer): ArrayBuffer[] {
    const level = levelOf(pcm);
    this.levels = [...this.levels, level].slice(-FLOOR_CHUNKS);
    const floor = Math.min(Math.min(...this.levels), FLOOR_CEILING);
    if (level > Math.max(MIN_LEVEL, floor * FLOOR_RATIO)) {
      const out = this.voiced ? [pcm] : [...this.roll, pcm];
      this.voiced = true;
      this.quiet = 0;
      this.roll = [];
      return out;
    }
    if (this.voiced) {
      this.quiet += 1;
      if (this.quiet <= HANGOVER_CHUNKS) return [pcm];
      this.voiced = false;
      this.quiet = 0;
    }
    this.roll = [...this.roll, pcm].slice(-PREROLL_CHUNKS);
    return [];
  }

  reset(): void {
    this.levels = [];
    this.voiced = false;
    this.quiet = 0;
    this.roll = [];
  }
}
