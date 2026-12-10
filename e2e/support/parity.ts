import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

export const SCALE = 2;
export const REFERENCE_DIR = join(import.meta.dirname, "..", "mac-reference", "lesson");
export const OUT_DIR = join(import.meta.dirname, "..", "..", "test-results", "mac-parity");

export type Rect = [number, number, number, number];

export interface Compared {
  state: string;
  mismatch: number;
  pixels: number;
}

const paint = (png: PNG, rect: Rect): void => {
  const [x, y, w, h] = rect.map((v) => Math.round(v * SCALE)) as Rect;
  for (let row = Math.max(0, y); row < Math.min(png.height, y + h); row++) {
    for (let col = Math.max(0, x); col < Math.min(png.width, x + w); col++) {
      const at = (row * png.width + col) * 4;
      png.data[at] = 255;
      png.data[at + 1] = 0;
      png.data[at + 2] = 255;
      png.data[at + 3] = 255;
    }
  }
};

export const inset = (rect: Rect, by: number): Rect => [
  rect[0] + by,
  rect[1] + by,
  Math.max(0, rect[2] - 2 * by),
  Math.max(0, rect[3] - 2 * by),
];

export const referenceSlides = (state: string): Rect[] => {
  const board = JSON.parse(readFileSync(join(REFERENCE_DIR, `${state}.state.json`), "utf8")) as {
    camera: { x: number; y: number; zoom: number };
    canvasTop: number;
    kinds: { kind: string; box: Rect }[];
  };
  const { x, y, zoom } = board.camera;
  return board.kinds
    .filter((kind) => kind.kind === "slide")
    .map(({ box }) => [
      (box[0] - x) * zoom,
      (box[1] - y) * zoom + board.canvasTop,
      box[2] * zoom,
      box[3] * zoom,
    ]);
};

const half = (png: PNG): PNG => {
  const out = new PNG({ width: png.width >> 1, height: png.height >> 1 });
  for (let row = 0; row < out.height; row++) {
    for (let col = 0; col < out.width; col++) {
      const from = (row * 2 * png.width + col * 2) * 4;
      const to = (row * out.width + col) * 4;
      for (let k = 0; k < 4; k++) out.data[to + k] = png.data[from + k] ?? 0;
    }
  }
  return out;
};

const sheet = (mac: PNG, web: PNG, diff: PNG): PNG => {
  const parts = [mac, web, diff].map(half);
  const width = parts.reduce((sum, part) => sum + part.width + 8, 0);
  const height = Math.max(...parts.map((part) => part.height));
  const out = new PNG({ width, height });
  out.data.fill(200);
  let left = 0;
  for (const part of parts) {
    PNG.bitblt(part, out, 0, 0, part.width, part.height, left, 0);
    left += part.width + 8;
  }
  return out;
};

export const compare = (state: string, webPng: Buffer, masks: Rect[]): Compared => {
  mkdirSync(OUT_DIR, { recursive: true });
  const mac = PNG.sync.read(readFileSync(join(REFERENCE_DIR, `${state}.png`)));
  const web = PNG.sync.read(webPng);
  const width = Math.min(mac.width, web.width);
  const height = Math.min(mac.height, web.height);
  const crop = (png: PNG): PNG => {
    const out = new PNG({ width, height });
    PNG.bitblt(png, out, 0, 0, width, height, 0, 0);
    return out;
  };
  const a = crop(mac);
  const b = crop(web);
  for (const rect of masks) {
    paint(a, rect);
    paint(b, rect);
  }
  const diff = new PNG({ width, height });
  const bad = pixelmatch(a.data, b.data, diff.data, width, height, { threshold: 0.1, includeAA: false });
  let masked = 0;
  for (let at = 0; at < a.data.length; at += 4) {
    if (a.data[at] === 255 && a.data[at + 1] === 0 && a.data[at + 2] === 255) masked++;
  }
  const pixels = width * height - masked;
  writeFileSync(join(OUT_DIR, `${state}.mac.png`), PNG.sync.write(a));
  writeFileSync(join(OUT_DIR, `${state}.web.png`), PNG.sync.write(b));
  writeFileSync(join(OUT_DIR, `${state}.diff.png`), PNG.sync.write(diff));
  writeFileSync(join(OUT_DIR, `${state}.sheet.png`), PNG.sync.write(sheet(a, b, diff)));
  return { state, mismatch: (100 * bad) / pixels, pixels };
};

export const report = (rows: Compared[], missing: string[]): void => {
  mkdirSync(OUT_DIR, { recursive: true });
  const lines = rows.map((row) => `${row.state.padEnd(26)} ${row.mismatch.toFixed(2)}%`);
  for (const state of missing) lines.push(`${state.padEnd(26)} not built`);
  writeFileSync(join(OUT_DIR, "mismatch.txt"), `${lines.join("\n")}\n`);
  writeFileSync(join(OUT_DIR, "mismatch.json"), JSON.stringify({ rows, missing }, null, 2));
  const cards = rows
    .map(
      (row) =>
        `<h2>${row.state} ${row.mismatch.toFixed(2)}%</h2><img src="${row.state}.sheet.png" style="max-width:100%">`,
    )
    .join("\n");
  writeFileSync(
    join(OUT_DIR, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Mac parity</title><body style="font:14px system-ui;margin:16px"><p>Left: Mac. Middle: web. Right: difference. Magenta is masked.</p>${cards}`,
  );
  console.log(`\nmac parity\n${lines.join("\n")}`);
};
