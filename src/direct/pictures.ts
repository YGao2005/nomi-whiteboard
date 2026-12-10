import { ANTHROPIC_URL, anthropicHeaders } from "../keys/providers";
import {
  type Candidate,
  type Fetcher,
  normaliseWhat,
  searchPictures,
  thumbnailFor,
  thumbWidths,
} from "./wikimedia";

export interface PictureAsk {
  what: string;
  parts: string[];
}

export interface PictureReply {
  what: string;
  url: string;
  data: string;
  mime: string;
  width: number;
  height: number;
  credit: string;
  source: { page: string; author: string | null; licence: string; licenceUrl: string | null };
  parts: { name: string; at: [number, number]; region: [number, number][] }[];
  missing: string[];
}

export interface PictureSource {
  fetch(ask: PictureAsk, signal?: AbortSignal): Promise<PictureReply | null>;
}

const MAX_DOWNLOAD = 3 * 1024 * 1024;
const MAX_STORED = 900 * 1024;
const MAX_TRIES = 3;
const MAX_REGION_POINTS = 8;
const AGREE_DISTANCE = 0.1;
const DEADLINE_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 8000;
const LOOK_TIMEOUT_MS = 12_000;
export const LOOK_MODEL = "claude-haiku-5-5";

type Shape = { at: [number, number]; region: [number, number][] };

const magicMime = (b: Uint8Array): string | null => {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  const tag = (at: number, text: string): boolean =>
    Array.from({ length: text.length }, (_, i) => i).every((i) => b[at + i] === text.charCodeAt(i));
  if (b.length > 12 && tag(0, "RIFF") && tag(8, "WEBP")) return "image/webp";
  return null;
};

const download = async (fetcher: Fetcher, url: string, signal: AbortSignal): Promise<Uint8Array | null> => {
  try {
    const response = await fetcher(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]),
    });
    if (response.status !== 200 || Number(response.headers.get("content-length") ?? 0) > MAX_DOWNLOAD)
      return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > MAX_DOWNLOAD ? null : bytes;
  } catch {
    return null;
  }
};

export const base64 = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};

const unit = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;

const pointOf = (value: unknown): [number, number] | null => {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const x = unit(value[0]);
  const y = unit(value[1]);
  return x === null || y === null ? null : [x, y];
};

const partKey = (name: string): string => name.toLowerCase().replace(/\s+/g, " ");

export const shapesOf = (content: unknown, wanted: Set<string>): Map<string, Shape> => {
  const shapes = new Map<string, Shape>();
  const listed =
    typeof content === "object" && content !== null && "parts" in content && Array.isArray(content.parts)
      ? (content.parts as unknown[])
      : [];
  for (const entry of listed) {
    if (typeof entry !== "object" || entry === null) continue;
    const p = entry as { name?: unknown; at?: unknown; region?: unknown };
    if (typeof p.name !== "string" || !Array.isArray(p.region)) continue;
    const key = partKey(p.name.trim());
    const at = pointOf(p.at);
    const region = (p.region as unknown[]).slice(0, MAX_REGION_POINTS).map(pointOf);
    if (!wanted.has(key) || shapes.has(key) || !at || region.length < 3 || region.some((r) => r === null))
      continue;
    shapes.set(key, { at, region: region as [number, number][] });
  }
  return shapes;
};

export const agreed = (a: Shape | undefined, b: Shape | undefined): Shape | null => {
  if (!a || !b || Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > AGREE_DISTANCE) return null;
  const mean = (x: number, y: number): number => Math.round(((x + y) / 2) * 10_000) / 10_000;
  return { at: [mean(a.at[0], b.at[0]), mean(a.at[1], b.at[1])], region: a.region };
};

const lookPrompt = (what: string, names: string[]): string =>
  [
    `Picture of: ${what}.`,
    "For each named part that is clearly visible, give its name exactly as written, a point at the centre of the part, and a polygon of 3 to 8 points around the part.",
    "Every coordinate is a fraction from 0 to 1 of the picture width or height, measured from the top left.",
    "Leave out a part that is not clearly visible.",
    `Left and right are the viewer's own left and right. If a part name starts with "person's", they are the left and right of the person or animal in the picture.`,
    `Parts: ${JSON.stringify(names)}`,
    'Reply with only JSON of this form: {"parts":[{"name":"...","at":[x,y],"region":[[x,y],[x,y],[x,y]]}]}',
  ].join("\n");

const jsonIn = (text: string): unknown => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
};

const look = async (
  fetcher: Fetcher,
  key: string,
  ask: PictureAsk,
  mime: string,
  bytes: Uint8Array,
  names: string[],
  signal: AbortSignal,
): Promise<Map<string, Shape> | null> => {
  try {
    const response = await fetcher(`${ANTHROPIC_URL}/messages`, {
      method: "POST",
      headers: anthropicHeaders(key),
      body: JSON.stringify({
        model: LOOK_MODEL,
        max_tokens: 1024,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mime, data: base64(bytes) } },
              { type: "text", text: lookPrompt(ask.what, names) },
            ],
          },
        ],
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(LOOK_TIMEOUT_MS)]),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { content?: { type?: string; text?: string }[] };
    const text = (body.content ?? [])
      .map((block) => (block.type === "text" ? (block.text ?? "") : ""))
      .join("");
    return shapesOf(jsonIn(text), new Set(names.map(partKey)));
  } catch {
    return null;
  }
};

const lookTwice = async (
  fetcher: Fetcher,
  key: string,
  ask: PictureAsk,
  mime: string,
  bytes: Uint8Array,
  signal: AbortSignal,
): Promise<Record<string, Shape | null> | null> => {
  const [a, b] = await Promise.all([
    look(fetcher, key, ask, mime, bytes, ask.parts, signal),
    look(fetcher, key, ask, mime, bytes, [...ask.parts].reverse(), signal),
  ]);
  if (!a || !b) return null;
  const decided: Record<string, Shape | null> = {};
  for (const name of ask.parts) decided[partKey(name)] = agreed(a.get(partKey(name)), b.get(partKey(name)));
  return decided;
};

const thumbnailBytes = async (fetcher: Fetcher, c: Candidate, signal: AbortSignal) => {
  for (const want of thumbWidths(c.width, c.height)) {
    const thumb = await thumbnailFor(fetcher, c, want, signal);
    const bytes = thumb ? await download(fetcher, thumb.url, signal) : null;
    const mime = bytes ? magicMime(bytes) : null;
    if (thumb && bytes && mime && bytes.length <= MAX_STORED) return { thumb, bytes, mime };
  }
  return null;
};

const creditOf = (c: Candidate): string =>
  `${c.author ?? "Unknown author"}, ${c.licence.name}, via Wikimedia Commons`;

export interface WikimediaPicturesOptions {
  anthropicKey?: string;
  fetch?: Fetcher;
}

export class WikimediaPictures implements PictureSource {
  private readonly fetcher: Fetcher;
  private readonly key: string;

  constructor(options: WikimediaPicturesOptions = {}) {
    this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
    this.key = options.anthropicKey ?? "";
  }

  async fetch(ask: PictureAsk, outer?: AbortSignal): Promise<PictureReply | null> {
    const what = normaliseWhat(ask.what);
    if (what === "") return null;
    const signals = [AbortSignal.timeout(DEADLINE_MS), ...(outer ? [outer] : [])];
    const signal = AbortSignal.any(signals);
    const found = await searchPictures(this.fetcher, what, signal);
    for (const c of found.slice(0, MAX_TRIES)) {
      const got = await thumbnailBytes(this.fetcher, c, signal);
      if (!got) continue;
      const wanted = { what, parts: ask.parts };
      const decided =
        wanted.parts.length && this.key
          ? await lookTwice(this.fetcher, this.key, wanted, got.mime, got.bytes, signal)
          : null;
      const seen = decided ? Object.values(decided).some((shape) => shape) : false;
      if (wanted.parts.length && this.key && decided && !seen) continue;
      const parts: PictureReply["parts"] = [];
      const missing: string[] = [];
      for (const name of ask.parts) {
        const shape = decided?.[partKey(name)];
        if (shape) parts.push({ name, at: shape.at, region: shape.region });
        else missing.push(name);
      }
      return {
        what,
        url: c.thumbUrl ?? c.page,
        data: base64(got.bytes),
        mime: got.mime,
        width: got.thumb.width,
        height: got.thumb.height,
        credit: creditOf(c),
        source: { page: c.page, author: c.author, licence: c.licence.name, licenceUrl: c.licence.url },
        parts,
        missing,
      };
    }
    return null;
  }
}
