import template from "../../vendor/prompts/board-lesson/tutor.md?raw";
import api from "../../vendor/schemas/api.d.ts?raw";
import type { PromptAssets } from "./types";

const packFiles = import.meta.glob<string>("../../vendor/packs/*/pack.json", {
  query: "?raw",
  import: "default",
});

const idOf = (path: string): string => /\/packs\/([^/]+)\/pack\.json$/.exec(path)?.[1] ?? path;

export const PACK_IDS = Object.keys(packFiles).map(idOf);

export const loadPromptAssets = async (): Promise<PromptAssets> => {
  const packs = await Promise.all(
    Object.entries(packFiles).map(async ([path, load]) => {
      const file = JSON.parse(await load()) as { topics?: string[]; prompt?: string };
      return { id: idOf(path), topics: file.topics ?? [], prompt: file.prompt ?? "" };
    }),
  );
  return { template, api, packs };
};
