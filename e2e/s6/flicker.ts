import { spawnSync } from "node:child_process";

export interface Dip {
  second: number;
  ink: number;
  before: number;
  after: number;
}

const width = 320;
const height = 200;

export const hasFfmpeg = (): boolean => spawnSync("ffmpeg", ["-version"]).status === 0;

export const boardDips = (videoPath: string): { dips: Dip[]; peakInk: number } => {
  const run = spawnSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-i",
      videoPath,
      "-vf",
      `fps=15,scale=${String(width)}:${String(height)}`,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "gray",
      "-",
    ],
    { maxBuffer: 512 * 1024 * 1024 },
  );
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr.toString()}`);
  const frame = width * height;
  const data = run.stdout;
  const ink: number[] = [];
  for (let at = 0; at + frame <= data.length; at += frame) {
    let count = 0;
    for (let i = at + 20 * width; i < at + 125 * width; i++) if ((data[i] ?? 255) < 235) count++;
    ink.push(count);
  }
  const dips: Dip[] = [];
  for (let i = 5; i < ink.length - 5; i++) {
    const here = ink[i] ?? 0;
    const before = Math.max(...ink.slice(i - 5, i));
    const after = Math.max(...ink.slice(i + 1, i + 6));
    if (before > 400 && after > 400 && here < 0.25 * Math.min(before, after)) {
      dips.push({ second: Math.round((i / 15) * 10) / 10, ink: here, before, after });
    }
  }
  return { dips, peakInk: Math.max(0, ...ink) };
};
