import type { Fixtures } from "../lesson/types";
import type { DailyFactory } from "../tavus/daily";
import { GATEWAY_URL } from "../keys/providers";
import { recall, remember } from "../start/handoff";
import "../start/start.css";
import { mountStart } from "../start/screen";
import { createFakeMic } from "../tavus/fake-mic";
import { mountLesson, type VoiceMode } from "./app";

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const chosen = recall();
const hashCode = hash.get("code");
if (hashCode) {
  sessionStorage.setItem("nomi.invite", hashCode);
  history.replaceState(null, "", location.pathname + location.search);
}
const code =
  hashCode ?? (chosen?.mode === "invite" ? chosen.code : (sessionStorage.getItem("nomi.invite") ?? ""));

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
const gateway = params.get("gw") ?? GATEWAY_URL;
const replayName = params.get("replay");

if (!replayName && code === "" && chosen?.mode !== "keys") {
  mountStart(root, {
    probes: { gateway },
    onReady: (choice) => {
      remember(choice);
      location.reload();
    },
  });
} else {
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
    gateway,
    topic: params.get("topic") ?? chosen?.topic ?? "How a cache speeds up reads",
    ...(chosen?.mode === "keys" && code === "" && !replayName
      ? { blocked: "Lessons with your own keys are not on this page yet. Use an invite code." }
      : {}),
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
}
