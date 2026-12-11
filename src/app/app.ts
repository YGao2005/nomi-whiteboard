import "../ui/tokens.css";
import "../ui/ui.css";
import "../style.css";
import "./app.css";
import { Viewport } from "../canvas/viewport";
import { BoardHost } from "../host/board-host";
import { load } from "../lesson/brain";
import { RealClock, type Clock } from "../lesson/clock";
import { LessonController, type LessonLine, type LessonOutcome } from "../lesson/controller/controller";
import type { Speaker } from "../lesson/controller/ports";
import { GatewayTransport } from "../lesson/gateway";
import { facade } from "../lesson/brain";
import { loadPromptAssets } from "../lesson/prompt";
import { ReplayTransport, type ModelTransport } from "../lesson/transport";
import type { Fixtures, PromptAssets } from "../lesson/types";
import type { Need } from "../pictures/pack";
import { Shelf } from "../pictures/shelf";
import type { PictureSource } from "../pictures/source";
import { WebPictures } from "../pictures/web-pictures";
import { BrowserSpeaker } from "../tavus/browser-speaker";
import { TavusCall } from "../tavus/call";
import { realDaily, type DailyFactory } from "../tavus/daily";
import { describeStartError } from "../tavus/errors";
import { createFace } from "../tavus/face";
import { FallbackSpeaker } from "../tavus/fallback";
import { httpGateway, type TavusGateway } from "../tavus/gateway";
import { TavusRelay } from "../tavus/relay";
import { TavusSpeaker } from "../tavus/speaker";
import { FaceSpeaker } from "../tavus/face-speaker";
import { gatewayDraw, realtimeFeed, sseFeed, TalkerTransport, type TalkerFeed } from "../tavus/talker";
import { CallWatch } from "../tavus/watch";
import {
  CONNECTING_TEXT,
  JOINING_TEXT,
  PLANNING_TEXT,
  MIC_FIRST_TEXT,
  NO_MIC_TEXT,
  probeMic,
  type MicState,
} from "../tavus/mic";
import { el } from "../ui/dom";
import { icon } from "../ui/icons";
import { bindLessonUi, type Binding, type LessonControllerLike } from "../ui/dock/bind";
import { createLessonMenu, type LessonMenu } from "../ui/shell/lesson-menu";
import { createShell, type Shell } from "../ui/shell/shell";
import { BOARD_TOOLS } from "../ui/toolbar/catalog";
import { BrowserEars, hasBrowserEars } from "./browser-ears";
import { type ModelFailure, tapFailures, withoutUpgrade } from "./failure";
import { LessonCanvas } from "./lesson-canvas";

export type VoiceMode = "tavus" | "browser" | "none";

const SPEECH_START_MS = 1500;
const AUDIBLE_MS = 6000;
const COVER_MS = 15_000;

export interface LessonAppOptions {
  root: HTMLElement;
  code: string;
  gateway: string;
  topic: string;
  voice: VoiceMode;
  replay?: Fixtures;
  transport?: ModelTransport;
  pictures?: PictureSource;
  prompt?: PromptAssets;
  clock?: Clock;
  tavus?: {
    capSeconds?: number;
    video?: boolean;
    daily?: DailyFactory;
    audioSource?: MediaStreamTrack | boolean;
    gateway?: TavusGateway;
    route?: "a" | "b";
    feed?: (channel: string) => TalkerFeed;
    hiddenMs?: number;
    idleMs?: number;
    micFirst?: boolean;
  };
  onNote?: (name: string, detail?: string) => void;
}

export interface LessonApp {
  shell: Shell;
  controller: LessonController;
  canvas: LessonCanvas;
  start: () => Promise<void>;
  end: () => Promise<void>;
  call: TavusCall | null;
  marks: () => { name: string; at: number; detail?: string }[];
  note: (name: string, detail?: string) => void;
}

const STEP_TITLES: Record<string, string> = {
  warmup: "Warmup",
  learn: "Learn",
  check: "Check",
  wrap: "Wrap",
  teach: "Teach",
  prime: "Prime",
  guess: "Guess",
  worked: "Worked example",
  practice: "Practice",
  review: "Review",
  summary: "Summary",
};

const lineOf = (line: LessonLine) => ({
  id: line.id,
  who: line.who,
  text: line.text,
  ...(line.cut ? { cut: true } : {}),
});

const openPictures = async (source: PictureSource): Promise<WebPictures | undefined> => {
  try {
    return new WebPictures({
      source,
      shelf: await Shelf.open(),
      needs: (action) => JSON.parse(facade().picture_needs(action)) as Need[],
    });
  } catch {
    return undefined;
  }
};

export const mountLesson = (options: LessonAppOptions): LessonApp => {
  const { root, code, gateway, topic } = options;
  const marks: { name: string; at: number; detail?: string }[] = [];
  const mark = (name: string, detail?: string) => {
    marks.push({ name, at: Math.round(performance.now()), ...(detail === undefined ? {} : { detail }) });
    options.onNote?.(name, detail);
  };

  const viewport = new Viewport();
  const host = new BoardHost();
  const canvas = new LessonCanvas(viewport, host);
  const face = createFace();
  let controller: LessonController | null = null;
  let binding: Binding | null = null;
  let call: TavusCall | null = null;
  let relay: TavusRelay | null = null;
  let speaker: Speaker | undefined;
  let tavusSpeaker: TavusSpeaker | null = null;
  let ears: BrowserEars | undefined;
  let talker: TalkerTransport | null = null;
  let mic: MicState = "ok";
  let watch: CallWatch | null = null;
  let menu: LessonMenu | null = null;
  let idleTool = "selection";
  let begun = false;
  let ended = false;
  let stopped: ModelFailure | null = null;

  const dockEvents = () => binding?.events;

  const setPen = (on: boolean) => {
    canvas.setPen(on);
    shell.setDock({ penOn: on });
    shell.setChrome({ tool: on ? "draw" : idleTool });
  };

  const shell = createShell({
    chrome: {
      keys: false,
      onTool: (id) => {
        if (id === "draw") {
          mark("pen");
          setPen(true);
          return;
        }
        idleTool = id;
        setPen(false);
      },
    },
    canvas: viewport.element,
    onFollow: (on) => {
      canvas.follow(on);
      if (on) controller?.showMe();
      else controller?.setFollowing(false);
      shell.corner.setFollowing(on);
    },
    onZoom: (action) => {
      canvas.zoomBy(action);
    },
    onBack: () => undefined,
    onTyping: (typing) => {
      relay?.floor("typing", typing);
    },
    onSend: (text) => {
      mark("typed", text);
      controller?.submit(text);
    },
    dock: {
      onSubmit: (text) => {
        mark("typed", text);
        controller?.submit(text);
      },
      onAnswer: (option) => {
        mark("chip", option);
        controller?.answer(option);
      },
      onHint: () => {
        dockEvents()?.onHint();
      },
      onMute: (on) => {
        mark(on ? "mute" : "unmute");
        controller?.mute(on);
        call?.setMic(!on);
        if (ears) {
          ears.muted = on;
          if (on) ears.stop();
        }
        binding?.setMuted(on);
      },
      onDropHeard: () => {
        controller?.dropHeard();
      },
      onDraw: () => {
        mark("pen");
        setPen(!canvas.pen);
      },
      onDone: () => {
        mark("done-drawing");
        controller?.finishDrawing();
        setPen(false);
      },
      onNotice: () => {
        dockEvents()?.onNotice();
      },
      onTyping: (on) => {
        relay?.floor("typing", on);
        controller?.typing(on);
        if (on) controller?.composing();
      },
    },
  });
  const LIVE_TOOLS = new Set(["selection", "hand", "draw"]);
  shell.setChrome({
    tool: "selection",
    unavailable: new Set(BOARD_TOOLS.filter((tool) => !LIVE_TOOLS.has(tool.id)).map((tool) => tool.id)),
  });
  canvas.onUserMove = () => {
    controller?.setFollowing(false);
    shell.corner.setFollowing(false);
  };
  canvas.onDrift = (pan, zoomRatio) => {
    controller?.personMoved(pan, zoomRatio);
  };
  canvas.onCue = () => {
    controller?.cueClicked();
  };
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !canvas.pen) return;
      event.stopImmediatePropagation();
      setPen(false);
    },
    true,
  );
  canvas.onPen = (down) => {
    relay?.floor("pen", down);
    controller?.pen(down);
  };
  canvas.onStroke = (slide, stroke) => {
    controller?.stroke(slide, stroke);
  };
  canvas.onZoom = (zoom) => {
    shell.corner.setPercent(zoom * 100);
  };
  canvas.insets = () => {
    const covered =
      Number.parseFloat(getComputedStyle(shell.element).getPropertyValue("--nomi-covered")) || 0;
    return {
      top: 72,
      right: covered + (face.element.isConnected && face.element.dataset["state"] === "live" ? 192 : 0),
      bottom: shell.dockRoom(),
      left: 0,
    };
  };
  root.append(shell.element);
  if (options.voice === "tavus") shell.slots.top.append(face.element);

  const notice = el("p", { class: "nomi-app-notice nomi-secondary-body", attrs: { role: "status" } });
  notice.hidden = true;
  const say = (text: string) => {
    notice.textContent = text;
    notice.hidden = text === "";
  };

  const toast = el("span", { class: "nomi-pill nomi-app-toast", attrs: { role: "status" } });
  toast.hidden = true;
  const banner = el("span", { class: "nomi-pill nomi-app-limit", attrs: { role: "status" } });
  banner.hidden = true;
  shell.slots.top.append(toast, banner);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  const tell = (text: string) => {
    toast.textContent = text;
    toast.hidden = text === "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.hidden = true;
    }, 10_000);
  };

  const input = el("input", {
    class: "nomi-app-topic nomi-body",
    attrs: { type: "text", "aria-label": "Topic", value: topic, placeholder: "What do you want to learn?" },
  });
  const begin = el("button", {
    class: "nomi-primary-button nomi-control nomi-app-begin",
    text: "Start lesson",
    attrs: { type: "button" },
  });
  const card = el(
    "section",
    { class: "nomi-app-card", attrs: { "aria-label": "Start a lesson" } },
    el("h1", { class: "nomi-h2", text: "Learn on a whiteboard" }),
    el("p", {
      class: "nomi-secondary-body nomi-app-lede",
      text: "Nomi talks, draws, and asks you questions. Answer by voice, by typing, or by drawing.",
    }),
    input,
    begin,
    notice,
  );
  const stepRow = (text: string) =>
    el(
      "li",
      { class: "nomi-app-step nomi-body", data: { state: "next" } },
      el(
        "span",
        { class: "nomi-app-step-mark", attrs: { "aria-hidden": "true" } },
        icon("check", { size: "s", weight: "s" }),
      ),
      el("span", { text }),
    );
  const startSteps = [CONNECTING_TEXT, JOINING_TEXT, PLANNING_TEXT].map((text) =>
    stepRow(text.replace(/\.+$/, "")),
  );
  const stepList = el("ol", { class: "nomi-app-steps", attrs: { "aria-live": "polite" } }, ...startSteps);
  stepList.hidden = true;
  card.append(stepList);
  const showStep = (at: number) => {
    stepList.hidden = false;
    input.hidden = true;
    begin.hidden = true;
    notice.hidden = true;
    startSteps.forEach((row, i) => {
      row.dataset["state"] = i < at ? "done" : i === at ? "now" : "next";
    });
  };
  const cover = el("div", { class: "nomi-app-cover" }, card);
  shell.element.append(cover);
  root.dataset["app"] = "idle";

  const finish = async (outcome: LessonOutcome | null) => {
    if (ended) return;
    ended = true;
    mark("lesson-ended", outcome?.how ?? "");
    root.dataset["app"] = "ended";
    await call?.end("leave");
    face.clear();
    relay?.dispose();
    talker?.dispose();
    watch?.stop();
    menu?.destroy();
    ears?.stop();
    shell.setDock({ running: false });
    menu?.element.remove();
    card.querySelector("h1")?.replaceChildren("Lesson ended");
    card.querySelector(".nomi-app-lede")?.replaceChildren(stopped?.text ?? "Thanks for learning with Nomi.");
    input.hidden = true;
    begin.textContent = "Start another lesson";
    begin.disabled = false;
    begin.hidden = false;
    stepList.hidden = true;
    begin.onclick = () => {
      location.reload();
    };
    say("");
    const kept = controller?.state;
    if (stopped && kept && (kept.visibleTranscript.length > 0 || kept.frames.length > 0)) {
      banner.textContent = stopped.text;
      banner.hidden = false;
      return;
    }
    cover.hidden = false;
  };

  const endLesson = (): Promise<void> => {
    controller?.stop();
    return finish(null);
  };

  const speakerFor = async (): Promise<void> => {
    if (options.voice === "none") return;
    const browser = new BrowserSpeaker();
    speaker = browser;
    if (options.voice === "browser") {
      if (hasBrowserEars()) ears = new BrowserEars();
      return;
    }
    const tavus = options.tavus ?? {};
    if (tavus.micFirst) say(MIC_FIRST_TEXT);
    const video = tavus.micFirst ? false : (tavus.video ?? true);
    mic = typeof tavus.audioSource === "object" ? "ok" : await probeMic(video);
    mark("mic", mic);
    if (mic !== "ok") {
      banner.textContent = NO_MIC_TEXT;
      banner.hidden = false;
    }
    if (tavus.route === "a") showStep(0);
    else say(CONNECTING_TEXT);
    const media = {
      audioSource: mic === "ok" ? (tavus.audioSource ?? true) : false,
      video,
    };
    if (tavus.route === "a") {
      await routeA(browser, media);
      return;
    }
    const tavusGateway = tavus.gateway ?? httpGateway({ url: gateway, code });
    let fallback: FallbackSpeaker | null = null;
    call = new TavusCall({
      gateway: tavusGateway,
      daily: tavus.daily ?? realDaily,
      capSeconds: tavus.capSeconds ?? 140,
      ...media,
      onTrack: (kind, track) => {
        face.attach(kind, track);
      },
      onEnd: (reason) => {
        mark("call-ended", reason);
        if (reason !== "leave" && !ended) {
          fallback?.fallBack();
          controller?.alwaysListen(false);
          face.element.remove();
          tell("The video call ended. The lesson goes on with voice only.");
        }
      },
    });
    tavusSpeaker = new TavusSpeaker(call, {
      wordMs: 380,
      onNote: (name, detail) => {
        mark(name, detail);
      },
    });
    const switcher = new FallbackSpeaker(tavusSpeaker, browser);
    fallback = switcher;
    speaker = switcher;
    try {
      await call.start();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 8000);
        const off = call?.subscribe((event) => {
          if (event.kind === "present") {
            clearTimeout(timer);
            off?.();
            resolve();
          }
        });
      });
    } catch (error) {
      const described = describeStartError(error);
      mark("call-failed", described.code);
      tell(`${described.message} The lesson goes on with voice only.`);
      switcher.fallBack();
      face.element.remove();
      call = null;
      tavusSpeaker = null;
      return;
    }
    relay = new TavusRelay(
      call,
      tavusSpeaker,
      {
        talk: () => {
          controller?.talk();
        },
        hear: (settled, pending) => {
          controller?.hear(settled, pending);
        },
        composing: () => {
          controller?.composing();
        },
        stuck: () => {
          controller?.run("stuck");
        },
      },
      {
        onNote: (name, detail) => {
          mark(name, detail);
        },
      },
    );
  };

  const faceSeconds = el("span", { class: "nomi-pill", attrs: { role: "status", "data-face-seconds": "0" } });
  const stopFace = el("button", {
    class: "nomi-pill",
    text: "Stop face",
    attrs: { type: "button", "data-stop-face": "" },
  });
  faceSeconds.hidden = true;
  stopFace.hidden = true;
  stopFace.addEventListener("click", () => {
    mark("stop-face");
    void call?.end("stop");
  });

  let inked = false;
  const boardHint = el(
    "p",
    { class: "nomi-app-board-hint nomi-secondary-body", attrs: { role: "status" } },
    icon("toolDraw", { size: "s", weight: "s" }),
    el("span", { text: PLANNING_TEXT }),
  );
  boardHint.hidden = true;
  viewport.element.append(boardHint);

  const routeA = async (
    browser: BrowserSpeaker,
    media: { audioSource: MediaStreamTrack | boolean; video: boolean },
  ): Promise<void> => {
    const tavus = options.tavus ?? {};
    const tavusGateway =
      tavus.gateway ?? httpGateway({ url: gateway, code, talker: { cap: tavus.capSeconds ?? 120 } });
    const voice = new FaceSpeaker();
    const switcher = new FallbackSpeaker(voice, browser);
    speaker = switcher;
    call = new TavusCall({
      gateway: tavusGateway,
      daily: tavus.daily ?? realDaily,
      capSeconds: tavus.capSeconds ?? 120,
      ...media,
      onTrack: (kind, track) => {
        face.attach(kind, track);
      },
      onEnd: (reason) => {
        mark("call-ended", reason);
        stopFace.hidden = true;
        boardHint.hidden = true;
        voice.dispose();
        face.clear();
        face.element.remove();
        switcher.fallBack();
        if (!ended) tell("The face call ended. The lesson goes on with voice only.");
      },
    });
    shell.slots.top.append(stopFace, faceSeconds);
    try {
      await call.start();
    } catch (error) {
      const described = describeStartError(error);
      mark("call-failed", described.code);
      tell(`${described.message} The lesson goes on with voice only.`);
      switcher.fallBack();
      face.element.remove();
      stopFace.hidden = true;
      call = null;
      return;
    }
    const live = call;
    live.subscribe((event) => {
      if (event.kind === "pal_speaking") {
        if (event.on) voice.started();
        else voice.stopped();
      }
      if (event.kind === "spoken") voice.heard(event.words);
    });
    stopFace.hidden = false;
    faceSeconds.hidden = false;
    watch = new CallWatch(live, tavusGateway, {
      ...(tavus.hiddenMs === undefined ? {} : { hiddenMs: tavus.hiddenMs }),
      ...(tavus.idleMs === undefined ? {} : { idleMs: tavus.idleMs }),
      onSeconds: (seconds) => {
        faceSeconds.textContent = `Face ${Math.round(seconds).toString()} s`;
        faceSeconds.dataset["faceSeconds"] = seconds.toFixed(1);
      },
    });
    const channel = live.channel ?? "";
    let palSpeaking = false;
    let palSpoke = false;
    const quiet: (() => void)[] = [];
    const starts: (() => void)[] = [];
    live.subscribe((event) => {
      if (event.kind === "utterance") mark(`said:${event.role}`, event.text.slice(0, 120));
      if (event.kind === "user_speaking") mark(event.on ? "user:start" : "user:stop");
      if (event.kind !== "pal_speaking") return;
      mark(event.on ? "pal:start" : "pal:stop", event.interrupted ? "interrupted" : "");
      palSpeaking = event.on;
      if (palSpeaking) for (const fn of starts.splice(0)) fn();
      palSpoke = true;
      if (!palSpeaking) for (const fn of quiet.splice(0)) fn();
    });
    talker = new TalkerTransport({
      call: live,
      feed: tavus.feed
        ? tavus.feed(channel)
        : live.realtime
          ? realtimeFeed(live.realtime, channel)
          : sseFeed(gateway, channel),
      draw: gatewayDraw(gateway, code),
      topic: input.value.trim() || topic,
      live: () => live.phase === "live",
      onFaceStart: (fn) => {
        starts.push(fn);
      },
      whenQuiet: (fn) => {
        const go = () => {
          if (palSpeaking) quiet.push(fn);
          else fn();
        };
        if (palSpoke) setTimeout(go, SPEECH_START_MS);
        else go();
      },
      fallback: new GatewayTransport({ url: gateway, code }),
      onLearner: (text) => {
        watch?.heard();
        controller?.hear(text, "");
        controller?.talk();
      },
      note: (name, detail) => {
        mark(name, detail);
        if (name === "drawer:start" && !inked) boardHint.hidden = false;
        if (name === "walk:pen" || name === "draw:pen") inked = true;
        if (inked || name === "drawer:failed") boardHint.hidden = true;
      },
    });
    showStep(1);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 8000);
      const off = live.subscribe((event) => {
        if (event.kind === "present") {
          clearTimeout(timer);
          off();
          resolve();
        }
      });
    });
    mark("face:audible", await audible(AUDIBLE_MS));
    showStep(2);
  };

  const holdCover = (live: TavusCall) => {
    cover.hidden = false;
    const done = () => {
      cover.hidden = true;
      off();
      clearTimeout(timer);
    };
    const timer = setTimeout(done, COVER_MS);
    const off = live.subscribe((event) => {
      if (event.kind === "pal_speaking" && event.on) {
        mark("first-voice");
        done();
      }
    });
  };

  const audible = (ms: number): Promise<string> =>
    new Promise((resolve) => {
      const audio = face.audio;
      if (audio.srcObject !== null && !audio.paused) {
        resolve("playing");
        return;
      }
      const timer = setTimeout(() => {
        resolve("timeout");
      }, ms);
      audio.addEventListener(
        "playing",
        () => {
          clearTimeout(timer);
          resolve("playing");
        },
        { once: true },
      );
    });

  const refitOnInsets = () => {
    requestAnimationFrame(() => {
      const now = canvas.insets();
      const used = canvas.fittedWith;
      if (Math.abs(now.right - used.right) < 8 && Math.abs(now.bottom - used.bottom) < 24) return;
      controller?.refit();
    });
  };
  const insetWatch = new MutationObserver(refitOnInsets);
  insetWatch.observe(face.element, { attributes: true, attributeFilter: ["data-state"] });
  insetWatch.observe(shell.element, { attributes: true, attributeFilter: ["data-covered"] });
  new ResizeObserver(refitOnInsets).observe(viewport.element);
  let faceVoice = true;
  const setFaceVoice = (on: boolean) => {
    if (on === faceVoice) return;
    faceVoice = on;
    face.audio.muted = !on;
    if (!on) call?.interrupt();
    mark("face-voice", on ? "on" : "off");
  };

  const syncPanel = () => {
    if (!controller) return;
    refitOnInsets();
    const ui = controller.state;
    if (talker) setFaceVoice(ui.words === "voice");
    shell.corner.setFollowing(ui.following);
    const lines = ui.visibleTranscript.map(lineOf);
    const current = ui.caption !== null && ui.caption !== "";
    const all = current ? [...lines, { id: "now", who: "nomi" as const, text: ui.caption ?? "" }] : lines;
    shell.panel.transcript.set(all, current ? "now" : null);
    shell.panel.chat.set(all.map((line) => ({ id: line.id, who: line.who, text: line.text })));
    menu?.set({
      paused: ui.lane === "paused" || ui.lane === "stopped",
      voice: ui.words === "voice",
      captions: ui.captions,
      canUndoTurn: ui.canUndoTurn,
      step: ui.step === null ? null : (STEP_TITLES[ui.step] ?? ui.step),
      stepKey: ui.step,
      skipped: ui.skippedSteps,
    });
    root.dataset["lane"] = ui.lane;
    root.dataset["lines"] = String(lines.length);
    root.dataset["frames"] = String(ui.frames.length);
  };

  const run = async (): Promise<void> => {
    if (begun) return;
    begun = true;
    begin.disabled = true;
    root.dataset["app"] = "starting";
    say("Starting the board...");
    try {
      mark("click:start");
      if (options.voice === "tavus" && options.tavus?.route === "a") showStep(0);
      else if (options.voice === "tavus") say(CONNECTING_TEXT);
      const voice = speakerFor();
      await load();
      await canvas.ready();
      const prompt = options.prompt ?? (options.replay ? undefined : await loadPromptAssets());
      const clock = options.clock ?? new RealClock();
      const pictures = options.pictures ? await openPictures(options.pictures) : undefined;
      if (options.voice !== "tavus") say("Starting the lesson...");
      await voice;
      const base =
        options.transport ??
        (options.replay
          ? new ReplayTransport({ fixtures: options.replay, clock })
          : (talker ?? new GatewayTransport({ url: gateway, code })));
      const transport = tapFailures(base, (failure) => {
        mark("model-failed", failure.detail.slice(0, 80));
        stopped = failure;
        tell(failure.text);
      });
      const wired = new LessonController({
        clock,
        transport,
        ...(prompt ? { prompt } : {}),
        board: canvas,
        stage: canvas,
        ...(speaker ? { speaker } : {}),
        ...(ears ? { ears } : {}),
        ...(pictures ? { pictures } : {}),
        onEnded: (outcome) => {
          void finish(outcome);
        },
        onFatal: (error) => {
          mark("fatal", error.message);
          tell("Something went wrong. Try again in a moment.");
        },
      });
      controller = wired;
      binding = bindLessonUi({
        controller: wired as unknown as LessonControllerLike,
        hears: mic === "ok" && !(options.voice === "tavus" && call === null),
        setDock: (state) => {
          shell.setDock(withoutUpgrade(state, stopped?.limit ? stopped.resetAt : undefined));
        },
        speaking: () =>
          tavusSpeaker?.speaking === true || (speaker?.kind === "system" && window.speechSynthesis.speaking),
        karaoke: options.voice !== "tavus" || talker !== null,
        listening: () => mic === "ok" && call?.phase === "live" && tavusSpeaker?.speaking !== true,
        onMute: () => undefined,
        onTranscript: () => {
          shell.panel.open("transcript");
        },
        onFocusBoard: () => {
          viewport.element.focus();
        },
      });
      menu = createLessonMenu({
        onPause: () => {
          wired.run("pause");
        },
        onContinue: () => {
          wired.lane("continue");
        },
        onVoice: (on) => {
          wired.choose(on ? "voice" : "quiet");
        },
        onCaptions: (on) => {
          wired.setCaptions(on);
        },
        onShowTips: () => {
          shell.tips.reset();
        },
        onUndoTurn: () => {
          wired.lane("undo_turn");
        },
        onEnd: () => {
          void endLesson();
        },
      });
      shell.slots.topRight.append(menu.element);
      wired.subscribe(syncPanel);
      cover.hidden = true;
      if (talker && call) holdCover(call);
      root.dataset["app"] = "running";
      mark("lesson:start", input.value.trim() || topic);
      canvas.showTitle(input.value.trim() || topic);
      shell.setTitle(input.value.trim() || topic);
      wired.start({
        kind: "lesson",
        concept: input.value.trim() || topic,
        conceptual: true,
        learner: { background: [input.value.trim() || topic] },
      });
      if (!speaker) wired.choose("quiet");
      if ((call && mic === "ok") || ears) wired.alwaysListen(true);
      syncPanel();
    } catch (error) {
      begun = false;
      begin.disabled = false;
      root.dataset["app"] = "error";
      mark("start-failed", error instanceof Error ? error.message : String(error));
      say(error instanceof Error ? error.message : "The lesson could not start.");
    }
  };
  begin.addEventListener("click", () => {
    void run();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") void run();
  });
  window.addEventListener("pagehide", () => {
    void call?.end("pagehide");
  });
  window.addEventListener("offline", () => {
    controller?.network(false);
  });
  window.addEventListener("online", () => {
    controller?.network(true);
  });

  return {
    shell,
    get controller() {
      if (!controller) throw new Error("the lesson has not started");
      return controller;
    },
    canvas,
    start: run,
    end: endLesson,
    get call() {
      return call;
    },
    note: mark,
    marks: () =>
      [...marks, ...(call?.marks ?? []).map((m) => ({ ...m, name: `call:${m.name}` }))].sort(
        (a, b) => a.at - b.at,
      ),
  };
};
