import type { Fixtures } from "../lesson/types";
import type { DailyFactory } from "../tavus/daily";
import { createFakeMic } from "../tavus/fake-mic";
import { mountLesson, type VoiceMode } from "./app";

const GATEWAY = "https://asyacbakrmlfqchykyki.supabase.co/functions/v1/demo";

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const code = hash.get("code") ?? sessionStorage.getItem("nomi.invite") ?? "";
if (hash.has("code")) {
  sessionStorage.setItem("nomi.invite", code);
  history.replaceState(null, "", location.pathname + location.search);
}

const voiceOf = (value: string | null): VoiceMode =>
  value === "browser" || value === "none" || value === "tavus" ? value : "tavus";

const decks = {
  ...import.meta.glob<string>("../../packages/lesson-wasm/test/fixtures/decks/*/*.jsonl", {
    query: "?raw",
    import: "default",
  }),
  ...import.meta.glob<string>("../lesson/page/decks/*/*.jsonl", { query: "?raw", import: "default" }),
};

const replayDeck = async (name: string): Promise<Fixtures> =>
  Promise.all(
    Object.entries(decks)
      .filter(([path]) => path.includes(`/decks/${name}/`))
      .map(async ([path, read]): Promise<[string, string]> => [
        path.replace(/^.*\//, "").replace(/\.jsonl$/, ""),
        await read(),
      ]),
  );

const root = document.getElementById("app");
if (!root) throw new Error("the page has no app element");

const replayName = params.get("replay");
let noteMark: (name: string, detail?: string) => void = () => undefined;
const fakeMic =
  params.get("fakemic") === "1"
    ? createFakeMic((name, detail) => {
        noteMark(name, detail);
      })
    : null;
const app = mountLesson({
  root,
  code,
  gateway: params.get("gw") ?? GATEWAY,
  topic: params.get("topic") ?? sessionStorage.getItem("nomi.start") ?? "How a cache speeds up reads",
  voice: replayName ? voiceOf(params.get("voice") ?? "none") : voiceOf(params.get("voice")),
  ...(replayName ? { replay: await replayDeck(replayName) } : {}),
  tavus: {
    capSeconds: Number(params.get("cap") ?? "140"),
    video: params.get("video") !== "0",
    ...(fakeMic ? { audioSource: fakeMic.track } : {}),
    ...((window as { __tavusDaily?: DailyFactory }).__tavusDaily
      ? { daily: (window as unknown as { __tavusDaily: DailyFactory }).__tavusDaily }
      : {}),
  },
});
noteMark = app.note;
Object.assign(window, { __app: app, __voice: fakeMic });
if (params.get("autostart") === "1") void app.start();
