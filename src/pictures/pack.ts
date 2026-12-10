export const PACK_VERSION = "@1";
export const MOST_BYTES = 1_500_000;

export interface Need {
  what: string;
  name: string;
  parts: string[];
}

export interface PictureReply {
  data: string;
  mime: string;
  width: number;
  height: number;
  credit: string;
  source: { page: string; author: string | null; licence: string; licenceUrl: string | null };
  parts: { name: string; at: [number, number]; region: [number, number][] }[];
}

interface Shape {
  name: string;
  at: [number, number];
  region: [number, number][];
}

export interface PackItem {
  parts?: Shape[];
  absent?: string[];
  [field: string]: unknown;
}

export interface Pack {
  items: PackItem[];
  [field: string]: unknown;
}

const inside = (point: unknown): boolean =>
  Array.isArray(point) && point.length === 2 && point.every((v) => typeof v === "number" && v >= 0 && v <= 1);

const valid = (part: Shape): boolean =>
  part.name !== "" && inside(part.at) && part.region.length >= 3 && part.region.every(inside);

export const knownParts = (item: PackItem | undefined): Set<string> =>
  new Set([...(item?.parts ?? []).map((p) => p.name), ...(item?.absent ?? [])]);

export const extensionOf = (mime: string, bytes: Uint8Array): string | null => {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (mime === "image/png" && starts(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (mime === "image/jpeg" && starts(0xff, 0xd8, 0xff)) return "jpg";
  const riff = bytes.length > 12 && starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45;
  if (mime === "image/webp" && riff) return "webp";
  return null;
};

export const bytesOf = (data: string): Uint8Array<ArrayBuffer> | null => {
  try {
    return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

export const packOf = (
  need: Need,
  wanted: string[],
  reply: PictureReply,
  file: string,
  old: PackItem | undefined,
): Pack => {
  const parts = [...(old?.parts ?? [])];
  for (const part of reply.parts.filter(valid)) {
    if (!parts.some((p) => p.name === part.name)) {
      parts.push({ name: part.name, at: part.at, region: part.region });
    }
  }
  const absent = [...(old?.absent ?? [])];
  for (const name of wanted) {
    if (!parts.some((p) => p.name === name) && !absent.includes(name)) absent.push(name);
  }
  return {
    v: 1,
    id: need.name,
    version: 1,
    title: need.what,
    origin: "web",
    credit: null,
    items: [
      {
        name: need.name,
        kind: "image",
        file,
        meaning: need.what,
        aspect: reply.width / reply.height,
        credit: reply.credit,
        source: reply.source,
        parts,
        absent,
      },
    ],
  };
};
