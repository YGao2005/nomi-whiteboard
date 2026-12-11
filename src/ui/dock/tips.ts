export const TIP_ORDER = ["chat", "circle"] as const;

export type TipName = (typeof TIP_ORDER)[number];

export const TIP_TEXTS: Record<TipName, string> = {
  chat: "Type to answer or ask. Press C.",
  circle: "Press P, then circle anything on the board to ask about it.",
};

export type TipTarget = "dock" | "draw-tool";

export interface TipPlace {
  target: TipTarget;
  side: "above" | "below";
}

export const TIP_PLACES: Record<TipName, TipPlace> = {
  chat: { target: "dock", side: "above" },
  circle: { target: "draw-tool", side: "below" },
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
  placed: (name: TipName) => boolean;
}

export const TIP_KEY = "nomi.lesson.tips";

export interface Tips {
  current: (context: TipContext) => TipName | null;
  text: (name: TipName) => string;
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
    current: ({ running, placed }) => {
      if (!running || quiet) return null;
      return TIP_ORDER.find((name) => !seen.has(name) && placed(name)) ?? null;
    },
    text: (name) => TIP_TEXTS[name],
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
