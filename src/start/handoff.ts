import { loadKeys, type Keys } from "../keys/store";
import type { StartChoice } from "./screen";

export const CODE_KEY = "nomi.invite";
export const MODE_KEY = "nomi.start.mode";
const CHOICE_KEY = "nomi.start";

export type Chosen =
  { mode: "invite"; code: string; topic: string } | { mode: "keys"; keys: Keys; topic: string };

export const remember = (choice: StartChoice, session: Storage = sessionStorage): void => {
  session.setItem(CHOICE_KEY, JSON.stringify({ mode: choice.mode, topic: choice.topic }));
};

export const recall = (session: Storage = sessionStorage, local: Storage = localStorage): Chosen | null => {
  const raw = session.getItem(CHOICE_KEY);
  if (!raw) return null;
  const saved = JSON.parse(raw) as { mode?: string; topic?: string };
  const topic = saved.topic ?? "";
  if (saved.mode === "invite") {
    const code = session.getItem(CODE_KEY) ?? "";
    return code ? { mode: "invite", code, topic } : null;
  }
  const keys = loadKeys(local);
  return saved.mode === "keys" && keys.anthropic && keys.tavus ? { mode: "keys", keys, topic } : null;
};
