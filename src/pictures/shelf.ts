import {
  bytesOf,
  extensionOf,
  MOST_BYTES,
  PACK_VERSION,
  packOf,
  type Need,
  type Pack,
  type PackItem,
  type PictureReply,
} from "./pack";

const CACHE = "nomi-web-pictures";
const BASE = import.meta.env.BASE_URL;
const READY_MS = 3000;

export const installPictureServer = async (): Promise<boolean> => {
  if (!("serviceWorker" in navigator) || !("caches" in globalThis)) return false;
  try {
    await navigator.serviceWorker.register(`${BASE}pack-sw.js`, { scope: BASE });
    const ready = await Promise.race([
      navigator.serviceWorker.ready.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(resolve, READY_MS, false)),
    ]);
    return ready;
  } catch {
    return false;
  }
};

const urlOf = (name: string, file: string): string =>
  new URL(`${BASE}pack/${name}${PACK_VERSION}/${file}`, location.origin).href;

export class Shelf {
  private constructor(private readonly cache: Cache) {}

  static async open(): Promise<Shelf> {
    return new Shelf(await caches.open(CACHE));
  }

  async saved(name: string): Promise<PackItem | undefined> {
    const found = await this.cache.match(urlOf(name, "pack.json"));
    if (!found) return undefined;
    try {
      return ((await found.json()) as Pack).items[0];
    } catch {
      return undefined;
    }
  }

  async keep(need: Need, wanted: string[], reply: PictureReply, old: PackItem | undefined): Promise<void> {
    const bytes = bytesOf(reply.data);
    const ext = bytes ? extensionOf(reply.mime, bytes) : null;
    if (!bytes || !ext) throw new Error("the picture is not readable");
    if (bytes.length > MOST_BYTES || reply.width <= 0 || reply.height <= 0) {
      throw new Error("the picture has a wrong size");
    }
    const file = `items/picture.${ext}`;
    await this.cache.put(
      urlOf(need.name, file),
      new Response(bytes, { headers: { "content-type": reply.mime } }),
    );
    const pack = packOf(need, wanted, reply, file, old);
    await this.cache.put(
      urlOf(need.name, "pack.json"),
      new Response(JSON.stringify(pack), { headers: { "content-type": "application/json" } }),
    );
  }
}
