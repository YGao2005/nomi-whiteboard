export const TIP_ORDER = ["listening", "chat", "transcript", "circle", "hint"] as const;

export type TipName = (typeof TIP_ORDER)[number];

export const TIP_TEXTS: Record<TipName, { listens: string; typed: string }> = {
  listening: {
    listens: "I'm listening. Just talk, or press M to mute.",
    typed: "Press Space to talk to me.",
  },
  chat: {
    listens: "Type here instead of talking. Press / to jump here.",
    typed: "Type here instead of talking. Press / to jump here.",
  },
  transcript: { listens: "Your transcript is here.", typed: "Your transcript is here." },
  circle: {
    listens: "Circle anything on the board to ask about it.",
    typed: "Circle anything on the board to ask about it.",
  },
  hint: { listens: "Get a hint here.", typed: "Get a hint here." },
};

export interface TipStore {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface TipContext {
  running: boolean;
  questionOpen: boolean;
  hears: boolean;
}

export const TIP_KEY = "nomi.lesson.tips";

export interface Tips {
  current: (context: TipContext) => TipName | null;
  text: (name: TipName, hears: boolean) => string;
  see: (name: TipName) => void;
  reset: () => void;
  suppress: (on: boolean) => void;
  seen: () => readonly TipName[];
  subscribe: (listener: () => void) => () => void;
}

const read = (store: TipStore): Set<TipName> => {
  try {
    const parsed: unknown = JSON.parse(store.getItem(TIP_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return new Set();
    return new Set(TIP_ORDER.filter((name) => parsed.includes(name)));
  } catch {
    return new Set();
  }
};

export const createTips = (store: TipStore): Tips => {
  let seen = read(store);
  let quiet = false;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    current: ({ running, questionOpen }) => {
      if (!running || quiet) return null;
      const next = TIP_ORDER.find((name) => !seen.has(name));
      if (next === undefined) return null;
      return next === "hint" && !questionOpen ? null : next;
    },
    text: (name, hears) => TIP_TEXTS[name][hears ? "listens" : "typed"],
    see: (name) => {
      if (seen.has(name)) return;
      seen = new Set([...seen, name]);
      store.setItem(TIP_KEY, JSON.stringify([...seen]));
      changed();
    },
    reset: () => {
      seen = new Set();
      store.removeItem(TIP_KEY);
      changed();
    },
    suppress: (on) => {
      if (quiet === on) return;
      quiet = on;
      changed();
    },
    seen: () => [...seen],
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

export const memoryStore = (): TipStore => {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
};
