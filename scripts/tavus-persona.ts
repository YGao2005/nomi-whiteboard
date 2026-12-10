import { TOOLS, ensurePersona, palBody, type TavusCall } from "../src/tavus/persona.ts";

export { SYSTEM_PROMPT, TOOLS, palBody } from "../src/tavus/persona.ts";

const API = "https://tavusapi.com/v2";

const callWith =
  (key: string): TavusCall =>
  async (method, path, body) => {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { "x-api-key": key, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`${method} ${path} ${response.status.toString()} ${text.slice(0, 200)}`);
    return text === "" ? null : (JSON.parse(text) as unknown);
  };

if (import.meta.url === `file://${process.argv[1] ?? ""}`) {
  const key = process.env["TAVUS_API_KEY"] ?? "";
  if (process.argv.includes("--print") || key === "") {
    console.log(JSON.stringify({ tools: TOOLS, pal: palBody() }, null, 2));
    if (key === "") console.error("Set TAVUS_API_KEY to create the persona in your account.");
  } else {
    console.log(JSON.stringify(await ensurePersona(callWith(key))));
  }
}
