export interface Keys {
  anthropic: string;
  tavus: string;
}

const NAMES: Record<keyof Keys, string> = {
  anthropic: "nomi.key.anthropic",
  tavus: "nomi.key.tavus",
};

export const loadKeys = (storage: Storage = localStorage): Keys => ({
  anthropic: storage.getItem(NAMES.anthropic) ?? "",
  tavus: storage.getItem(NAMES.tavus) ?? "",
});

export const saveKeys = (keys: Keys, storage: Storage = localStorage): void => {
  storage.setItem(NAMES.anthropic, keys.anthropic.trim());
  storage.setItem(NAMES.tavus, keys.tavus.trim());
};

export const forgetKeys = (storage: Storage = localStorage): void => {
  storage.removeItem(NAMES.anthropic);
  storage.removeItem(NAMES.tavus);
};

export const hasKeys = (keys: Keys): boolean => keys.anthropic !== "" && keys.tavus !== "";
