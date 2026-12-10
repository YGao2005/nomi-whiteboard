import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Connect, Plugin } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = join(root, "vendor", "board-runtime");
const packsDir = join(root, "vendor", "packs");
const hidden = new Set(["README.md", "SOURCE"]);

const mimes: Record<string, string> = {
  ".js": "text/javascript",
  ".json": "application/json",
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

interface Policy {
  page: string;
  worker: string;
}

const policy = (): Policy => JSON.parse(readFileSync(join(runtimeDir, "policy.json"), "utf8")) as Policy;

const resolveFile = (base: string, relative: string): string | null => {
  const clean = normalize(relative).replace(/^(\.\.[/\\])+/, "");
  const file = join(base, clean);
  if (!file.startsWith(base + "/") || hidden.has(clean)) return null;
  return existsSync(file) && statSync(file).isFile() ? file : null;
};

const serve = (base: string, prefix: string, withPolicy: boolean): Connect.NextHandleFunction => {
  const { page, worker } = policy();
  return (request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction) => {
    const path = decodeURIComponent((request.url ?? "").split("?")[0] ?? "");
    if (!path.startsWith(prefix)) {
      next();
      return;
    }
    const file = resolveFile(base, path.slice(prefix.length));
    const mime = file ? mimes[extname(file)] : undefined;
    if (!file || !mime) {
      response.statusCode = 404;
      response.end();
      return;
    }
    response.setHeader("Content-Type", mime);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Access-Control-Allow-Origin", "*");
    if (withPolicy) {
      const isWorker = file.endsWith("worker.js");
      response.setHeader(
        "Content-Security-Policy",
        (isWorker ? worker : page).replaceAll("{origin}", "'self'"),
      );
    }
    response.end(readFileSync(file));
  };
};

export const vendorServe = (): Plugin => ({
  name: "nomi-vendor-serve",
  configureServer(server) {
    server.middlewares.use(serve(runtimeDir, "/board/", true));
    server.middlewares.use(serve(packsDir, "/pack/", false));
  },
  configurePreviewServer(server) {
    server.middlewares.use(serve(runtimeDir, "/board/", true));
    server.middlewares.use(serve(packsDir, "/pack/", false));
  },
  closeBundle() {
    const out = join(root, "dist");
    if (!existsSync(out)) return;
    cpSync(runtimeDir, join(out, "board"), {
      recursive: true,
      filter: (source) => !hidden.has(source.slice(runtimeDir.length + 1)),
    });
    cpSync(packsDir, join(out, "pack"), { recursive: true });
    const pagePolicy = policy().page.replaceAll("{origin}", "'self'");
    const boardPage = join(out, "board", "index.html");
    writeFileSync(
      boardPage,
      readFileSync(boardPage, "utf8").replace(
        "<title>",
        `<meta http-equiv="Content-Security-Policy" content="${pagePolicy}">\n<title>`,
      ),
    );
  },
});
