const API = "https://tavusapi.com/v2";
const FACE = "r1ce7f5b22d4";
const NAME = "nomi route b";

export const SYSTEM_PROMPT =
  "You never speak. Every time the person says something, call the tool hand_to_tutor once with their exact words. Write no other text.";

export const TOOLS = [
  {
    name: "hand_to_tutor",
    description: "Pass what the person said to the tutor backend. Call it for every message from the person.",
    parameters: {
      type: "object",
      properties: { utterance: { type: "string", description: "The exact words the person said" } },
      required: ["utterance"],
    },
    origin: "llm",
    on_call: "silent",
    on_resolve: "fire_and_forget",
    delivery: { app_message: true },
  },
  {
    name: "nomi_probe_confused",
    description:
      "Trigger when the learner's face shows confusion: a frown, furrowed brows, or a puzzled or doubtful look. Do not trigger for a neutral or smiling face.",
    parameters: {
      type: "object",
      properties: { cue: { type: "string", description: "What you saw on the face" } },
      required: ["cue"],
    },
    origin: "vision",
  },
];

export const palBody = (face = FACE) => ({
  pal_name: NAME,
  default_face_id: face,
  pipeline_mode: "full",
  system_prompt: SYSTEM_PROMPT,
  layers: {
    perception: { perception_model: "raven-2", callouts: "off", emotion_recognition: "full" },
    conversational_flow: { turn_detection_model: "sparrow-2", turn_taking_patience: "medium" },
  },
});

interface Named {
  name?: string;
  tool_id?: string;
  pal_id?: string;
  pal_name?: string;
}

const call = async <T>(key: string, method: string, path: string, body?: unknown): Promise<T> => {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { "x-api-key": key, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} ${response.status.toString()} ${text.slice(0, 200)}`);
  return (text === "" ? null : JSON.parse(text)) as T;
};

const listAll = async (key: string, path: string): Promise<Named[]> => {
  const all: Named[] = [];
  for (let page = 1; page < 20; page += 1) {
    const reply = await call<Named[] | { data?: Named[] }>(
      key,
      "GET",
      `${path}?limit=100&page=${page.toString()}`,
    );
    const items = Array.isArray(reply) ? reply : (reply.data ?? []);
    all.push(...items);
    if (items.length < 100) break;
  }
  return all;
};

export const ensurePersona = async (key: string, { face = FACE } = {}) => {
  const tools = await listAll(key, "/tools");
  const ids: string[] = [];
  for (const tool of TOOLS) {
    const found = tools.find((t) => t.name === tool.name)?.tool_id;
    ids.push(found ?? (await call<{ tool_id: string }>(key, "POST", "/tools", tool)).tool_id);
  }
  const pals = await listAll(key, "/pals");
  const existing = pals.find((p) => (p.pal_name ?? "").replace(/[-_]/g, " ") === NAME);
  if (existing?.pal_id) return { palId: existing.pal_id, faceId: face, created: false };
  const made = await call<{ pal_id: string }>(key, "POST", "/pals", palBody(face));
  await call(key, "POST", `/pals/${made.pal_id}/tools`, { tool_ids: ids });
  return { palId: made.pal_id, faceId: face, created: true };
};

if (import.meta.url === `file://${process.argv[1] ?? ""}`) {
  const key = process.env["TAVUS_API_KEY"] ?? "";
  if (process.argv.includes("--print") || key === "") {
    console.log(JSON.stringify({ tools: TOOLS, pal: palBody() }, null, 2));
    if (key === "") console.error("Set TAVUS_API_KEY to create the persona in your account.");
  } else {
    console.log(JSON.stringify(await ensurePersona(key)));
  }
}
