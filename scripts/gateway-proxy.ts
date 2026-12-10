import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";

const upstream = (process.env.GATEWAY_URL ?? "").replace(/\/+$/, "");
const port = Number(process.env.PORT ?? "4298");
if (!upstream) throw new Error("set GATEWAY_URL, for example https://PROJECT.supabase.co/functions/v1/demo");

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, x-client-info, apikey",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-expose-headers": "x-nomi-budget, retry-after",
};

const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
  if (request.method === "OPTIONS") {
    response.writeHead(204, cors);
    response.end();
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk as Uint8Array));
  const path = (request.url ?? "/").replace(/^\/demo/, "");
  const headers: Record<string, string> = {};
  for (const name of ["authorization", "content-type"]) {
    const value = request.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  try {
    const answer = await fetch(`${upstream}${path}`, {
      method: request.method ?? "GET",
      headers,
      ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
    });
    const out: Record<string, string> = { ...cors };
    for (const name of ["content-type", "x-nomi-budget", "retry-after"]) {
      const value = answer.headers.get(name);
      if (value) out[name] = value;
    }
    response.writeHead(answer.status, out);
    if (answer.body) Readable.fromWeb(answer.body as never).pipe(response);
    else response.end();
  } catch (error) {
    response.writeHead(502, cors);
    response.end(JSON.stringify({ error: String(error instanceof Error ? error.message : error) }));
  }
};

createServer((request, response) => {
  void handle(request, response);
}).listen(port, "127.0.0.1", () => {
  console.log(`gateway proxy on http://127.0.0.1:${port.toString()}/demo`);
});
