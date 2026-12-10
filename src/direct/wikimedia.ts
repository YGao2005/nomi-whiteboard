const WIKIDATA = "https://www.wikidata.org/w/api.php";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const UPLOAD_HOSTS = ["upload.wikimedia.org", "thumb.wikimedia.org"];
const PAGE_HOST = "commons.wikimedia.org";
const MIN_SIDE = 300;
const MAX_LONG_SIDE = 1024;
const SHARP_SIDE = 800;
export const THUMB_WIDTHS = [960, 500, 330];
const META_FIELDS = ["LicenseShortName", "License", "LicenseUrl", "UsageTerms", "Artist", "NonFree"];
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
const API_TIMEOUT_MS = 5000;

export interface Licence {
  name: string;
  url: string | null;
}

export interface Candidate {
  title: string;
  page: string;
  mime: string;
  width: number;
  height: number;
  thumbUrl: string | null;
  thumbWidth: number;
  author: string | null;
  licence: Licence;
  label: string | null;
}

export type Fetcher = typeof fetch;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const numberOf = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

export const normaliseWhat = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&nbsp;": " ",
};

export const plainText = (html: string): string =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, " ")
    .trim();

export const licenceOf = (meta: Json): Licence | null => {
  const field = (name: string): string => {
    const entry = meta[name];
    const value = isObject(entry) ? entry["value"] : undefined;
    return typeof value === "string" || typeof value === "number" ? plainText(String(value)) : "";
  };
  if (field("NonFree").toLowerCase() === "true") return null;
  const name = field("LicenseShortName") || field("License") || field("UsageTerms");
  const text = [field("LicenseShortName"), field("License"), field("UsageTerms")].join(" ").toLowerCase();
  const tokens = text.split(/[^a-z0-9]+/).filter(Boolean);
  if (!name || text.includes("fair use")) return null;
  if (
    tokens.includes("nc") ||
    tokens.includes("nd") ||
    text.includes("noncommercial") ||
    text.includes("noderiv")
  ) {
    return null;
  }
  const free =
    tokens.includes("cc0") ||
    tokens.includes("pd") ||
    text.includes("public domain") ||
    text.includes("cc zero") ||
    (tokens.includes("cc") && tokens.includes("by"));
  if (!free) return null;
  return { name, url: field("LicenseUrl") || null };
};

export const thumbWidths = (width: number, height: number): number[] => {
  const fits = (w: number): boolean => Math.max(w, (w * height) / width) <= MAX_LONG_SIDE;
  const first = THUMB_WIDTHS.findIndex(fits);
  return THUMB_WIDTHS.slice(first < 0 ? THUMB_WIDTHS.length - 1 : first);
};

export const rank = (what: string, found: Candidate[]): Candidate[] => {
  const wanted = words(what);
  const score = (c: Candidate): number => {
    const title = new Set(words(c.title.replace(/^file:/i, "").replace(/\.[a-z0-9]+$/i, "")));
    const overlap = wanted.length ? wanted.filter((w) => title.has(w)).length / wanted.length : 0;
    const labelWords = c.label ? words(c.label) : [];
    const named = labelWords.length > 0 && labelWords.every((w) => wanted.includes(w));
    const sharp = Math.min(1, Math.max(c.width, c.height) / SHARP_SIDE) * 0.3;
    return overlap * 2 + (named ? 1 : 0) + (c.mime === "image/svg+xml" ? 0.5 : 0) + sharp;
  };
  return found
    .map((c) => ({ c, s: score(c) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c);
};

export const hostIs = (url: string, ...hosts: string[]): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && hosts.includes(parsed.hostname);
  } catch {
    return false;
  }
};

const candidateOf = (page: Json, label: string | null): Candidate | null => {
  const infos = page["imageinfo"];
  const info = Array.isArray(infos) && isObject(infos[0]) ? infos[0] : null;
  if (!info || typeof page["title"] !== "string") return null;
  const mime = typeof info["mime"] === "string" ? info["mime"] : "";
  const width = numberOf(info["width"]);
  const height = numberOf(info["height"]);
  const meta = isObject(info["extmetadata"]) ? info["extmetadata"] : {};
  const licence = licenceOf(meta);
  const link = typeof info["descriptionurl"] === "string" ? info["descriptionurl"] : "";
  if (!licence || !IMAGE_MIMES.includes(mime) || width < MIN_SIDE || height < MIN_SIDE) return null;
  if (!hostIs(link, PAGE_HOST)) return null;
  const artistMeta = meta["Artist"];
  const artistValue = isObject(artistMeta) ? artistMeta["value"] : undefined;
  const artist = typeof artistValue === "string" ? plainText(artistValue).slice(0, 200) : "";
  const thumbUrl = info["thumburl"];
  const thumb = typeof thumbUrl === "string" && hostIs(thumbUrl, ...UPLOAD_HOSTS) ? thumbUrl : null;
  return {
    title: page["title"],
    page: link,
    mime,
    width,
    height,
    thumbUrl: thumb,
    thumbWidth: numberOf(info["thumbwidth"]),
    author: artist || null,
    licence,
    label,
  };
};

const api = async (
  fetcher: Fetcher,
  base: string,
  params: Record<string, string>,
  signal: AbortSignal,
): Promise<Json | null> => {
  try {
    const query = new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params });
    const response = await fetcher(`${base}?${query.toString()}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)]),
    });
    if (response.status !== 200) return null;
    const body: unknown = await response.json();
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
};

const imageInfoParams = (width: number): Record<string, string> => ({
  prop: "imageinfo",
  iiprop: "url|extmetadata|size|mime",
  iiextmetadatafilter: META_FIELDS.join("|"),
  iiurlwidth: String(width),
});

const pagesOf = (body: Json | null): Json[] => {
  const query = body && isObject(body["query"]) ? body["query"] : null;
  const pages = query?.["pages"];
  return Array.isArray(pages) ? pages.filter(isObject) : [];
};

const commonsSearch = async (
  fetcher: Fetcher,
  what: string,
  signal: AbortSignal,
): Promise<(Candidate | null)[]> => {
  const body = await api(
    fetcher,
    COMMONS,
    {
      action: "query",
      generator: "search",
      gsrnamespace: "6",
      gsrsearch: `${what} filetype:bitmap|drawing`,
      gsrlimit: "8",
      ...imageInfoParams(THUMB_WIDTHS[0] ?? 960),
    },
    signal,
  );
  return pagesOf(body)
    .sort((a, b) => numberOf(a["index"]) - numberOf(b["index"]))
    .map((page) => candidateOf(page, null));
};

const wikidataFiles = async (
  fetcher: Fetcher,
  what: string,
  signal: AbortSignal,
): Promise<(Candidate | null)[]> => {
  const found = await api(
    fetcher,
    WIKIDATA,
    { action: "wbsearchentities", search: what, language: "en", limit: "3" },
    signal,
  );
  const hits = found?.["search"];
  const ids = Array.isArray(hits)
    ? hits
        .filter(isObject)
        .map((entity) => entity["id"])
        .filter((id): id is string => typeof id === "string")
    : [];
  if (!ids.length) return [];
  const got = await api(
    fetcher,
    WIKIDATA,
    { action: "wbgetentities", ids: ids.join("|"), props: "claims|labels", languages: "en" },
    signal,
  );
  const entities = got && isObject(got["entities"]) ? got["entities"] : {};
  const files = new Map<string, string | null>();
  for (const id of ids) {
    const entity = entities[id];
    if (!isObject(entity)) continue;
    const claims = isObject(entity["claims"]) ? entity["claims"] : {};
    const p18 = claims["P18"];
    const snak = Array.isArray(p18) ? p18.find(isObject) : undefined;
    const mainsnak = snak && isObject(snak["mainsnak"]) ? snak["mainsnak"] : null;
    const datavalue = mainsnak && isObject(mainsnak["datavalue"]) ? mainsnak["datavalue"] : null;
    const value = datavalue?.["value"];
    const labels = isObject(entity["labels"]) ? entity["labels"] : {};
    const en = isObject(labels["en"]) ? labels["en"]["value"] : null;
    if (typeof value === "string") {
      files.set(`File:${value.replaceAll("_", " ")}`, typeof en === "string" ? normaliseWhat(en) : null);
    }
  }
  if (!files.size) return [];
  const body = await api(
    fetcher,
    COMMONS,
    { action: "query", titles: [...files.keys()].join("|"), ...imageInfoParams(THUMB_WIDTHS[0] ?? 960) },
    signal,
  );
  return pagesOf(body).map((page) =>
    candidateOf(page, typeof page["title"] === "string" ? (files.get(page["title"]) ?? null) : null),
  );
};

export const searchPictures = async (
  fetcher: Fetcher,
  what: string,
  signal: AbortSignal,
): Promise<Candidate[]> => {
  const [named, filed] = await Promise.all([
    wikidataFiles(fetcher, what, signal),
    commonsSearch(fetcher, what, signal),
  ]);
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const c of [...named, ...filed]) {
    if (!c || seen.has(c.title)) continue;
    seen.add(c.title);
    out.push(c);
  }
  return rank(what, out);
};

export const thumbnailFor = async (
  fetcher: Fetcher,
  c: Candidate,
  want: number,
  signal: AbortSignal,
): Promise<{ url: string; width: number; height: number } | null> => {
  const dims = (w: number) => ({ width: w, height: Math.round((w * c.height) / c.width) });
  if (want === THUMB_WIDTHS[0] && c.thumbUrl) {
    return { url: c.thumbUrl, ...dims(c.thumbWidth || Math.min(want, c.width)) };
  }
  const body = await api(
    fetcher,
    COMMONS,
    { action: "query", titles: c.title, ...imageInfoParams(want) },
    signal,
  );
  const info = pagesOf(body)[0]?.["imageinfo"];
  const first = Array.isArray(info) && isObject(info[0]) ? info[0] : null;
  const url =
    first && typeof first["thumburl"] === "string" && hostIs(first["thumburl"], ...UPLOAD_HOSTS)
      ? first["thumburl"]
      : null;
  return url && first ? { url, ...dims(numberOf(first["thumbwidth"]) || Math.min(want, c.width)) } : null;
};
