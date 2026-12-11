export type TavusEvent =
  | { kind: "present" }
  | {
      kind: "pal_speaking";
      on: boolean;
      interrupted: boolean;
      duration: number | null;
      inference: string | null;
    }
  | { kind: "user_speaking"; on: boolean }
  | { kind: "utterance"; role: "user" | "pal"; text: string; inference: string | null }
  | { kind: "spoken"; words: number; final: boolean; speech: string }
  | { kind: "tool_call"; name: string; args: string }
  | { kind: "perception"; name: string; args: string }
  | { kind: "left" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const argsOf = (value: unknown): string =>
  typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);

const SPEAKING = /^conversation\.(?:(pal|replica|user)\.)?(started|stopped)_speaking$/;

export const parseEvent = (data: unknown): TavusEvent | null => {
  if (!isRecord(data)) return null;
  const type = text(data["event_type"]);
  const props = isRecord(data["properties"]) ? data["properties"] : {};
  const inferenceRaw = text(data["inference_id"]) || text(props["inference_id"]);
  const inference = inferenceRaw === "" ? null : inferenceRaw;
  if (type === "system.pal_present" || type === "system.replica_present") return { kind: "present" };
  const speaking = SPEAKING.exec(type);
  if (speaking) {
    const who = speaking[1] ?? text(props["role"]);
    const on = speaking[2] === "started";
    if (who === "user") return { kind: "user_speaking", on };
    const duration = typeof props["duration"] === "number" ? props["duration"] : null;
    return { kind: "pal_speaking", on, interrupted: props["interrupted"] === true, duration, inference };
  }
  if (type === "conversation.utterance.streaming") {
    const role = text(props["role"]);
    if (role !== "replica" && role !== "pal") return null;
    const speech = text(props["speech"]);
    const words = speech.split(/\s+/).filter(Boolean).length;
    return { kind: "spoken", words, final: props["final"] === true, speech };
  }
  if (type === "conversation.utterance") {
    const role = text(props["role"]) === "user" ? "user" : "pal";
    return { kind: "utterance", role, text: text(props["speech"]).trim(), inference };
  }
  if (type === "conversation.tool_call") {
    return { kind: "tool_call", name: text(props["name"]), args: argsOf(props["arguments"]) };
  }
  if (type === "conversation.perception_tool_call") {
    return { kind: "perception", name: text(props["name"]), args: argsOf(props["arguments"]) };
  }
  if (type === "conversation.left") return { kind: "left" };
  return null;
};

export const interaction = (conversationId: string, type: string, properties?: Record<string, unknown>) => ({
  message_type: "conversation",
  event_type: type,
  conversation_id: conversationId,
  ...(properties ? { properties } : {}),
});
