export const FACE_ID = "r1ce7f5b22d4";
export const PERSONA_NAME = "nomi route b";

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

export const palBody = (face = FACE_ID) => ({
  pal_name: PERSONA_NAME,
  default_face_id: face,
  pipeline_mode: "full",
  system_prompt: SYSTEM_PROMPT,
  layers: {
    perception: { perception_model: "raven-2", callouts: "off", emotion_recognition: "full" },
    conversational_flow: { turn_detection_model: "sparrow-2", turn_taking_patience: "medium" },
  },
});

export type TavusCall = (method: string, path: string, body?: unknown) => Promise<unknown>;

interface Named {
  name?: string;
  tool_id?: string;
  pal_id?: string;
  pal_name?: string;
}

const PAGE_SIZE = 100;
const MOST_PAGES = 20;

const listAll = async (call: TavusCall, path: string): Promise<Named[]> => {
  const all: Named[] = [];
  for (let page = 1; page <= MOST_PAGES; page += 1) {
    const reply = (await call("GET", `${path}?limit=${PAGE_SIZE.toString()}&page=${page.toString()}`)) as
      Named[] | { data?: Named[] } | null;
    const items = Array.isArray(reply) ? reply : (reply?.data ?? []);
    all.push(...items);
    if (items.length < PAGE_SIZE) break;
  }
  return all;
};

export const ensurePersona = async (call: TavusCall, face = FACE_ID) => {
  const [tools, pals] = await Promise.all([listAll(call, "/tools"), listAll(call, "/pals")]);
  const existing = pals.find((p) => (p.pal_name ?? "").replace(/[-_]/g, " ") === PERSONA_NAME);
  if (existing?.pal_id) return { palId: existing.pal_id, faceId: face, created: false };
  const ids: string[] = [];
  for (const tool of TOOLS) {
    const found = tools.find((t) => t.name === tool.name)?.tool_id;
    ids.push(found ?? ((await call("POST", "/tools", tool)) as { tool_id: string }).tool_id);
  }
  const made = (await call("POST", "/pals", palBody(face))) as { pal_id: string };
  await call("POST", `/pals/${made.pal_id}/tools`, { tool_ids: ids });
  return { palId: made.pal_id, faceId: face, created: true };
};
