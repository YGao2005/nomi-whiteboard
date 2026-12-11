import type { Fixtures } from "../lesson/types";
import type { DailyFactory } from "../tavus/daily";
import type { TalkerFeed } from "../tavus/talker";
import { DirectTransport } from "../direct/anthropic";
import { DirectTavus, OWN_KEYS_MAX_SECONDS } from "../direct/tavus";
import { GATEWAY_URL } from "../keys/providers";
import { CODE_KEY, recall, remember, type Chosen } from "../start/handoff";
import "../start/start.css";
import "../start/mic.css";
import { takeMic, type Media } from "../start/mic-card";
import { mountStart } from "../start/screen";
import { installPictureServer } from "../pictures/shelf";
import { GatewayPictures } from "../pictures/source";
import { NO_FACE } from "../tavus/errors";
import { gatewayStarts } from "../lesson/start";
import { createFakeMic } from "../tavus/fake-mic";
import { mountLesson, type VoiceMode } from "./app";

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.slice(1));
const chosen = recall();
const hashCode = hash.get("code");
if (hashCode) {
  sessionStorage.setItem(CODE_KEY, hashCode);
  history.replaceState(null, "", location.pathname + location.search);
}
const code =
  hashCode ??
  (chosen?.mode === "invite"
    ? chosen.code
    : chosen?.mode === "keys"
      ? ""
      : (sessionStorage.getItem(CODE_KEY) ?? ""));

const askedVoice = (value: string | null): VoiceMode | null =>
  value === "browser" || value === "none" || value === "tavus" || value === "deepgram" ? value : null;

const voiceOf = (value: string | null): VoiceMode => askedVoice(value) ?? "tavus";

interface VoicePlan {
  voice: VoiceMode;
  notice: boolean;
  speech: boolean;
  tour: boolean;
}

const planVoice = (choice: Chosen): VoicePlan => {
  const asked = askedVoice(params.get("voice"));
  if (choice.mode !== "invite") return { voice: asked ?? "tavus", notice: false, speech: false, tour: false };
  const wanted = asked ?? choice.voice ?? "tavus";
  const speech = choice.speech === true;
  const tour = asked !== "browser" && asked !== "none";
  if (wanted === "tavus" && choice.face === false) {
    return { voice: speech ? "deepgram" : "browser", notice: true, speech, tour };
  }
  return { voice: wanted, notice: false, speech, tour };
};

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
const routeA = params.get("route") === "a";

const launch = async (
  choice: Chosen | null,
  inviteCode: string,
  startNow: boolean,
  media?: Promise<Media>,
  plan?: VoicePlan,
): Promise<void> => {
  const voice = plan?.voice ?? voiceOf(params.get("voice"));
  let noteMark: (name: string, detail?: string) => void = () => undefined;
  const fakeMic =
    params.get("fakemic") === "1"
      ? createFakeMic((name, detail) => {
          noteMark(name, detail);
        })
      : null;
  const replay = replayName ? await replayDeck(replayName) : null;
  const own = choice?.mode === "keys" && inviteCode === "" && !replay ? choice.keys : null;
  const pictures =
    inviteCode !== "" && !own && !replay && (await installPictureServer())
      ? new GatewayPictures({ url: gateway, code: inviteCode })
      : null;
  const app = mountLesson({
    root,
    code: inviteCode,
    gateway,
    topic: params.get("topic") ?? choice?.topic ?? "How a cache speeds up reads",
    ...(own ? { transport: new DirectTransport(own.anthropic) } : {}),
    ...(pictures ? { pictures } : {}),
    ...(inviteCode !== "" && !own && !replay
      ? { starts: gatewayStarts({ url: gateway, code: inviteCode }) }
      : {}),
    voice: replayName ? voiceOf(params.get("voice") ?? "none") : voice,
    ...(replay ? { replay } : {}),
    ...(media || plan?.tour ? { onboarding: { kind: "lesson" as const } } : {}),
    ...(plan?.notice ? { notice: `${NO_FACE} The lesson goes on with voice only.` } : {}),
    ...(plan?.speech || params.get("speech") === "1" ? { speech: true } : {}),
    ...(params.get("talkover") === "1" || params.get("talkover") === "0"
      ? { talkOver: params.get("talkover") === "1" }
      : {}),
    tavus: {
      capSeconds: Number(params.get("cap") ?? (own ? OWN_KEYS_MAX_SECONDS : "600")),
      ...(routeA ? { route: "a" as const } : {}),
      ...(!routeA && params.get("talk") === "v2" ? { talk: "v2" as const } : {}),
      ...(params.get("micfirst") === "1" ? { micFirst: true } : {}),
      ...(params.has("hidden") ? { hiddenMs: Number(params.get("hidden")) * 1000 } : {}),
      ...(params.has("idle") ? { idleMs: Number(params.get("idle")) * 1000 } : {}),
      ...((window as { __talkerFeed?: TalkerFeed }).__talkerFeed
        ? { feed: () => (window as unknown as { __talkerFeed: TalkerFeed }).__talkerFeed }
        : {}),
      ...(own ? { gateway: new DirectTavus(own.tavus) } : {}),
      video: media && !fakeMic ? media.then((picked) => picked.camera) : params.get("video") !== "0",
      shareBoard: params.get("board") !== "0",
      ...(fakeMic
        ? { audioSource: fakeMic.track }
        : media
          ? { audioSource: media.then((picked) => picked.track) }
          : {}),
      ...((window as { __tavusDaily?: DailyFactory }).__tavusDaily
        ? { daily: (window as unknown as { __tavusDaily: DailyFactory }).__tavusDaily }
        : {}),
    },
  });
  noteMark = app.note;
  void media?.then((picked) => {
    const settings = picked.track.getSettings();
    noteMark(
      "mic:device",
      `${picked.track.label} | ${settings.deviceId ?? ""} | en=${String(picked.track.enabled)} ${picked.track.readyState}`,
    );
  });
  Object.assign(window, { __app: app, __voice: fakeMic });
  if (startNow || params.get("autostart") === "1") void app.start();
};

const direct = replayName !== null || params.get("autostart") === "1" || params.has("topic");

if (direct) {
  await launch(chosen, code, false);
} else {
  document.body.classList.add("start-page");
  mountStart(root, {
    code: hashCode ?? undefined,
    probes: { gateway },
    onReady: (choice) => {
      const plan = planVoice(choice);
      const media =
        plan.voice === "tavus" && params.get("fakemic") !== "1"
          ? takeMic({ host: document.body })
          : undefined;
      remember(choice);
      document.body.classList.remove("start-page");
      root.replaceChildren();
      void launch(choice, choice.mode === "invite" ? choice.code : "", true, media, plan);
    },
  });
}
