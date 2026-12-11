import "../ui/tokens.css";
import "../ui/ui.css";
import "../style.css";
import "./app.css";
import "./tour.css";
import { Viewport } from "../canvas/viewport";
import { BoardHost } from "../host/board-host";
import { load } from "../lesson/brain";
import { RealClock, type Clock } from "../lesson/clock";
import {
  LessonController,
  type LessonFrame,
  type LessonLine,
  type LessonOutcome,
  type LessonUi,
} from "../lesson/controller/controller";
import type { Ears, Speaker } from "../lesson/controller/ports";
import { GatewayTransport, type Refusal } from "../lesson/gateway";
import type { Admission, LessonStarts } from "../lesson/start";
import { facade } from "../lesson/brain";
import { loadPromptAssets } from "../lesson/prompt";
import { ReplayTransport, type ModelTransport } from "../lesson/transport";
import type { Fixtures, PromptAssets } from "../lesson/types";
import type { Need } from "../pictures/pack";
import { Shelf } from "../pictures/shelf";
import type { PictureSource } from "../pictures/source";
import { WebPictures } from "../pictures/web-pictures";
import { BrowserSpeaker } from "../tavus/browser-speaker";
import { BoardShare, boardCanvas } from "../tavus/board-share";
import { TavusCall, type EndReason } from "../tavus/call";
import { realDaily, type DailyFactory } from "../tavus/daily";
import { watchEmotion } from "../tavus/emotion";
import { describeStartError } from "../tavus/errors";
import { createFace, type Face } from "../tavus/face";
import { FallbackSpeaker } from "../tavus/fallback";
import { httpGateway, type TavusGateway } from "../tavus/gateway";
import { NoticeLane, observed, PAUSED_PHRASE, RAISED_PHRASE } from "../tavus/notice";
import { createNotices, type Notices } from "../tavus/notices-ui";
import { noted } from "../tavus/seen";
import { TavusRelay } from "../tavus/relay";
import { TavusSpeaker } from "../tavus/speaker";
import { FaceSpeaker } from "../tavus/face-speaker";
import { gatewayDraw, realtimeFeed, sseFeed, TalkerTransport, type TalkerFeed } from "../tavus/talker";
import { createSkeleton } from "../tavus/skeleton";
import { TalkerV2GatewayTransport } from "../tavus/talker2";
import { CallWatch } from "../tavus/watch";
import { micStateOf, NO_MIC_TEXT, probeMic, type MicState } from "../tavus/mic";
import { el } from "../ui/dom";
import { icon } from "../ui/icons";
import type { Stroke } from "../host/messages";
import type { TranscriptLine } from "../ui/panel/transcript";
import { bindLessonUi, type Binding, type LessonControllerLike } from "../ui/dock/bind";
import { createLessonBar, type LessonBar } from "../ui/shell/lesson-bar";
import { createLessonSteps } from "../ui/shell/lesson-steps";
import { createShell, type Shell } from "../ui/shell/shell";
import { toolForKey } from "../ui/toolbar/catalog";
import { BrowserEars, hasBrowserEars } from "./browser-ears";
import { SpeechError, speechLink } from "../voice/session";
import { retryUrl } from "./retry";
import { DeepgramVoice } from "../voice/voice";
import { describeModelFailure, type ModelFailure, tapFailures, withoutUpgrade } from "./failure";
import { coreChange } from "../sketch/core";
import { gated, heldClock } from "./gated";
import { startOnboarding, type Onboarding } from "./onboarding";
import { runEnding, type Complete } from "./ending";
import type { SessionKind } from "./tour";
import { LessonCanvas } from "./lesson-canvas";
import { createStartProgress, tapModel } from "./start-progress";

export type VoiceMode = "tavus" | "deepgram" | "browser" | "none";

const SPEECH_START_MS = 1500;
const AUDIBLE_MS = 6000;
const PRESENT_MS = 8000;
const SEEN_KEPT = 3;

export interface LessonAppOptions {
  root: HTMLElement;
  code: string;
  gateway: string;
  topic: string;
  voice: VoiceMode;
  talkOver?: boolean;
  replay?: Fixtures;
  transport?: ModelTransport;
  pictures?: PictureSource;
  starts?: LessonStarts;
  prompt?: PromptAssets;
  clock?: Clock;
  tavus?: {
    capSeconds?: number;
    video?: boolean | Promise<boolean>;
    daily?: DailyFactory;
    audioSource?: MediaStreamTrack | boolean | Promise<MediaStreamTrack | boolean>;
    gateway?: TavusGateway;
    route?: "a" | "b";
    talk?: "v2";
    feed?: (channel: string) => TalkerFeed;
    hiddenMs?: number;
    idleMs?: number;
    micFirst?: boolean;
    shareBoard?: boolean;
  };
  onNote?: (name: string, detail?: string) => void;
  onboarding?: { kind: SessionKind };
  notice?: string;
  speech?: boolean;
}

export interface LessonApp {
  shell: Shell;
  controller: LessonController;
  canvas: LessonCanvas;
  face: Face;
  start: () => Promise<void>;
  end: () => Promise<void>;
  call: TavusCall | null;
  notices: Notices | null;
  marks: () => { name: string; at: number; detail?: string }[];
  note: (name: string, detail?: string) => void;
}

const STEP_TITLES: Record<string, string> = {
  warmup: "Warm-up",
  learn: "Learn",
  check: "Check",
  wrap: "Wrap-up",
  teach: "Teach",
  prime: "Warm-up",
  guess: "Your guess",
  worked: "Example",
  practice: "Practice",
  review: "Review",
  summary: "Summary",
};

const LEARNER_HOLD_MS = 600;
const RAISED_HAND_TURN = "The person raised their hand.";
const VOICE_DOWN = "Nomi's voice service is not available. The lesson goes on with the browser's voice.";

const chatLineOf =
  (frames: readonly LessonFrame[]) =>
  (line: LessonLine): TranscriptLine => {
    const slide = frames.find((frame) => frame.id === line.slide);
    return {
      id: line.id,
      who: line.who,
      text: line.text,
      at: performance.timeOrigin + line.at,
      ...(slide ? { slide: { id: slide.id, n: slide.n, title: slide.title } } : {}),
      ...(slide ? { target: { slide: slide.id, ...(line.area ? { area: line.area } : {}) } } : {}),
      ...(line.cut ? { cut: true } : {}),
      ...(line.via ? { via: line.via } : {}),
      ...(line.tag ? { tag: line.tag } : {}),
      ...(line.thing ? { thing: line.thing } : {}),
      ...(line.ask ? { ask: line.ask } : {}),
      ...(line.ink ? { ink: line.ink } : {}),
    };
  };

const saidSoFar = (ui: LessonUi): string => {
  const full = ui.caption ?? "";
  return ui.words === "voice" ? full.slice(0, Math.min(Math.max(ui.said, 0), full.length)) : full;
};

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
  let ears: (Ears & { muted: boolean }) | undefined;
  let deepgram: DeepgramVoice | null = null;
  let voices: FallbackSpeaker | null = null;
  let browserVoice: BrowserSpeaker | null = null;
  let talker: TalkerTransport | null = null;
  let talkV2: TalkerV2GatewayTransport | null = null;
  let lane: NoticeLane | null = null;
  let offEmotion: (() => void) | null = null;
  let mic: MicState = "ok";
  let watch: CallWatch | null = null;
  let bar: LessonBar | null = null;
  let tour: Onboarding | null = null;
  let typedTo: ((text: string) => void) | null = null;
  let strokeTo: ((stroke: Stroke) => void) | null = null;
  let complete: Complete | null = null;
  let minuteTimer: ReturnType<typeof setTimeout> | undefined;
  const steps = createLessonSteps();
  let idleTool = "selection";
  let begun = false;
  let ended = false;
  let stopped: ModelFailure | null = null;
  let admission: Promise<Admission> = Promise.resolve({ ok: true });

  const dockEvents = () => binding?.events;

  const useTool = (id: string) => {
    if (id === "draw") shell.tips.see("circle");
    else idleTool = id;
    canvas.setTool(id);
    shell.setDock({ penOn: id === "draw" });
    shell.setChrome({ tool: id });
  };

  const setPen = (on: boolean) => {
    useTool(on ? "draw" : idleTool);
  };

  const restyle = (change: Parameters<typeof canvas.sketch.restyle>[0]) => {
    canvas.sketch.restyle(change);
    shell.setChrome(change);
  };

  const shell = createShell({
    micLevel: () => call?.micLevel() ?? null,
    chrome: {
      keys: false,
      onTool: (id) => {
        if (id === "draw") mark("pen");
        useTool(id);
      },
      onColor: (color) => {
        restyle({ color });
      },
      onWidth: (width) => {
        restyle({ width });
      },
      onDashed: (dashed) => {
        restyle({ dashed });
      },
      onFill: (fill) => {
        restyle({ fill });
      },
      onDelete: () => {
        canvas.sketch.deleteSelected();
      },
    },
    onUndo: () => {
      canvas.sketches.undo();
    },
    onRedo: () => {
      canvas.sketches.redo();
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
        if (typedTo) typedTo(text);
        else controller?.submit(text);
      },
      onAnswer: (option) => {
        mark("chip", option);
        controller?.answer(option);
      },
      onHint: () => {
        dockEvents()?.onHint();
      },
      onLost: () => {
        mark("lost");
        dockEvents()?.onLost();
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
  shell.panel.transcript.onGo((target) => {
    controller?.show(target.slide, target.area);
  });
  shell.setChrome({
    tool: "selection",
    ...canvas.sketch.look,
    canUndo: false,
    canRedo: false,
  });
  canvas.sketch.onMade = () => {
    useTool("selection");
  };
  canvas.sketch.onSelect = (ids) => {
    shell.setChrome({ selected: ids.length, ...(canvas.sketch.selectedLook() ?? canvas.sketch.look) });
  };
  canvas.sketches.subscribe((change) => {
    const { put, diff } = coreChange(change.before, change.after);
    if (put.length > 0 || diff.removed.length > 0) controller?.sketch(put, diff);
    shell.setChrome({ canUndo: canvas.sketches.canUndo, canRedo: canvas.sketches.canRedo });
  });
  canvas.onRedraw = (slide, person) => {
    controller?.redraw(slide, person);
  };
  window.addEventListener("keydown", (event) => {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA"].includes(target.tagName))
    )
      return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) canvas.sketches.redo();
      else canvas.sketches.undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tool = toolForKey(event.key);
    if (!tool || tool.id === "draw") return;
    const dock = shell.dock.state();
    if (/^[0-9]$/.test(event.key) && dock.questionOpen && Number(event.key) <= dock.options.length) return;
    event.preventDefault();
    useTool(tool.id);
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
      if (event.key !== "Escape") return;
      if (canvas.pen) {
        event.stopImmediatePropagation();
        setPen(false);
      } else if (canvas.sketch.kind !== null) {
        useTool("selection");
      }
    },
    true,
  );
  canvas.onPen = (down) => {
    relay?.floor("pen", down);
    lane?.penStroke();
    controller?.pen(down);
  };
  canvas.onStroke = (slide, stroke) => {
    if (strokeTo) {
      strokeTo(stroke);
      return;
    }
    lane?.penStroke();
    controller?.stroke(slide, stroke);
  };
  canvas.onZoom = (zoom) => {
    shell.corner.setPercent(zoom * 100);
  };
  canvas.room = () => shell.boardRoom();
  root.append(shell.element);
  if (options.voice === "tavus") shell.slots.face.append(face.element);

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
  );
  const progress = createStartProgress({ note: mark });
  viewport.element.append(progress.element);
  canvas.onDrawing = (what) => {
    progress.drawing(what);
  };
  const cover = el("div", { class: "nomi-app-cover" }, card);
  shell.element.append(cover);
  root.dataset["app"] = "idle";
  const topicNow = () => input.value.trim() || topic;
  const retry = async (): Promise<void> => {
    await call?.end("leave");
    location.assign(retryUrl(location.href, topicNow(), options.voice, options.speech === true));
  };
  const failStart = (step: Parameters<typeof progress.fail>[0], text: string) => {
    progress.fail(step, text, () => {
      void retry();
    });
  };

  const download = async (): Promise<boolean> => {
    const blob = await canvas.picture();
    if (!blob) return false;
    const link = el("a", {
      attrs: {
        href: URL.createObjectURL(blob),
        download: `${(input.value.trim() || topic).replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60)}.png`,
      },
    });
    link.click();
    setTimeout(() => {
      URL.revokeObjectURL(link.href);
    }, 10_000);
    mark("board-saved");
    return true;
  };

  const ending = () => {
    binding?.destroy();
    face.element.remove();
    shell.setDock({
      running: true,
      caption: null,
      questionOpen: false,
      options: [],
      drawQuestion: false,
      notice: null,
      heard: "",
    });
    root.dataset["app"] = "checking";
    typedTo = () => undefined;
    void runEnding(
      {
        show: (node) => {
          shell.dock.slots.intro.replaceChildren(node);
        },
        complete,
        topic: input.value.trim() || topic,
        transcript: () =>
          (controller?.state.visibleTranscript ?? []).map((line) => `${line.who}: ${line.text}`),
        things: () => canvas.shownThings,
        pen: setPen,
        onStroke: (handler) => {
          strokeTo = handler;
        },
        onTyped: (handler) => {
          typedTo = handler ?? (() => undefined);
        },
        save: download,
        startNew: () => {
          location.reload();
        },
        note: mark,
      },
      stopped?.limit ? stopped.text : null,
    ).then(() => {
      root.dataset["app"] = "ended";
    });
  };

  const finish = async (outcome: LessonOutcome | null) => {
    if (ended) return;
    ended = true;
    clearTimeout(minuteTimer);
    minuteTimer = undefined;
    for (const pill of shell.slots.top.querySelectorAll("[data-minute]")) pill.remove();
    mark("lesson-ended", outcome?.how ?? "");
    root.dataset["app"] = "ended";
    await call?.end("leave");
    face.clear();
    relay?.dispose();
    lane?.dispose();
    offEmotion?.();
    talker?.dispose();
    watch?.stop();
    bar?.destroy();
    ears?.stop();
    deepgram?.close();
    deepgram = null;
    shell.setDock({ running: false });
    bar?.element.remove();
    steps.element.remove();
    progress.stop();
    shell.boardMenu?.setUndoTurn(null);
    if (tour && (controller?.state.frames.length ?? 0) > 0) {
      ending();
      return;
    }
    card
      .querySelector("h1")
      ?.replaceChildren(stopped?.limit ? "Today's lessons are used up" : "Lesson ended");
    card.querySelector(".nomi-app-lede")?.replaceChildren(stopped?.text ?? "Thanks for learning with Nomi.");
    input.hidden = true;
    begin.textContent = "Start another lesson";
    begin.disabled = false;
    begin.onclick = () => {
      location.reload();
    };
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

  const warnLastMinute = (capSeconds: number) => {
    if (!options.onboarding) return;
    minuteTimer = setTimeout(
      () => {
        if (ended) return;
        mark("one-minute-left");
        shell.slots.top.append(
          el(
            "span",
            { class: "nomi-pill end-minute", attrs: { role: "status", "data-minute": "" } },
            icon("clock", { size: "s" }),
            "1 minute of video left",
          ),
        );
      },
      Math.max(capSeconds - 60, 0) * 1000,
    );
  };

  const useBrowserEars = (): boolean => {
    if (ears) return mic === "ok";
    if (mic !== "ok" || !hasBrowserEars()) return false;
    ears = new BrowserEars();
    controller?.useEars(ears);
    return true;
  };

  const bindDock = (wired: LessonController, hears: boolean): void => {
    binding?.destroy();
    binding = bindLessonUi({
      controller: wired as unknown as LessonControllerLike,
      hears,
      setDock: (state) => {
        shell.setDock(withoutUpgrade(state, stopped?.limit ? stopped.resetAt : undefined));
        face.look(
          state.status === "talking" ? "speaking" : state.status === "listening" ? "listening" : "idle",
        );
      },
      speaking: () =>
        tavusSpeaker?.speaking === true ||
        deepgram?.speaking === true ||
        (speaker?.kind === "system" && window.speechSynthesis.speaking),
      karaoke: options.voice !== "tavus" || talker !== null,
      listening: () => mic === "ok" && call?.phase === "live" && tavusSpeaker?.speaking !== true,
      onMute: () => undefined,
      onFocusBoard: () => {
        viewport.element.focus();
      },
    });
  };

  const voiceOnly = (switcher: FallbackSpeaker, text: string): void => {
    switcher.fallBack();
    face.element.remove();
    clearTimeout(minuteTimer);
    minuteTimer = undefined;
    for (const pill of shell.slots.top.querySelectorAll("[data-minute]")) pill.remove();
    useBrowserEars();
    if (controller) {
      bindDock(controller, mic === "ok" && ears !== undefined);
      controller.alwaysListen(false);
      controller.alwaysListen(mic === "ok" && ears !== undefined);
    }
    tell(text);
    if (options.speech === true && deepgram === null && browserVoice) {
      void upgradeVoice(switcher, browserVoice);
    }
  };

  const faceOverText = (reason: EndReason): string =>
    reason === "cap"
      ? "The video time is up. The lesson goes on with voice only."
      : "The video call ended. The lesson goes on with voice only.";

  const budgetOut = (refusal: Refusal): void => {
    if (ended || stopped) return;
    mark("speech-budget-out", refusal.message.slice(0, 80));
    stopped = {
      text: describeModelFailure(refusal.message, refusal.limit, refusal.resetAt),
      detail: refusal.message,
      limit: true,
      ...(refusal.resetAt === undefined ? {} : { resetAt: refusal.resetAt }),
    };
    void endLesson();
  };

  const voiceDown = (reason: string): void => {
    const gone = deepgram;
    if (!gone || ended) return;
    mark("voice-down", reason.slice(0, 80));
    deepgram = null;
    voices?.fallBack();
    gone.close();
    ears = undefined;
    const hears = useBrowserEars();
    if (controller) {
      bindDock(controller, hears);
      controller.alwaysListen(false);
      controller.alwaysListen(hears);
    }
    tell(VOICE_DOWN);
  };

  const makeVoice = (): DeepgramVoice =>
    new DeepgramVoice({
      link: speechLink({ url: gateway, code }),
      ...(options.talkOver === undefined ? {} : { talkOver: options.talkOver }),
      onBarge: () => {
        mark("barge-in");
        controller?.talk();
      },
      onDown: voiceDown,
      onRefused: (refusal) => {
        if (refusal.limit) budgetOut(refusal);
        else voiceDown(refusal.message);
      },
      onNote: mark,
    });

  const upgradeVoice = async (switcher: FallbackSpeaker, browser: BrowserSpeaker): Promise<void> => {
    const voice = makeVoice();
    try {
      await voice.open();
    } catch (error) {
      voice.close();
      mark("voice-upgrade-failed", error instanceof Error ? error.message.slice(0, 80) : "");
      if (error instanceof SpeechError && error.refused?.limit === true) budgetOut(error.refused);
      return;
    }
    if (ended) {
      voice.close();
      return;
    }
    mark("voice-upgraded");
    deepgram = voice;
    voices = new FallbackSpeaker(voice.speaker, browser);
    switcher.queue(voices);
    ears?.stop();
    ears = voice.ears;
    mic = "ok";
    controller?.useEars(ears);
    if (controller) {
      bindDock(controller, true);
      controller.alwaysListen(false);
      controller.alwaysListen(true);
    }
  };

  const openDeepgram = async (browser: BrowserSpeaker): Promise<void> => {
    progress.begin("mic");
    const voice = makeVoice();
    try {
      await voice.open();
    } catch (error) {
      voice.close();
      if (error instanceof SpeechError && error.refused?.limit === true) {
        progress.done("mic");
        budgetOut(error.refused);
        return;
      }
      mic = error instanceof DOMException ? micStateOf(error) : mic;
      mark("voice-failed", error instanceof Error ? error.message.slice(0, 80) : "");
      progress.done("mic");
      if (mic !== "ok") {
        banner.textContent = NO_MIC_TEXT;
        banner.hidden = false;
      } else {
        tell(VOICE_DOWN);
      }
      useBrowserEars();
      return;
    }
    mic = "ok";
    deepgram = voice;
    ears = voice.ears;
    voices = new FallbackSpeaker(voice.speaker, browser);
    speaker = voices;
    mark("mic", "ok");
    progress.done("mic");
  };

  const speakerFor = async (chosen: () => void): Promise<void> => {
    if (options.voice === "none") return;
    const browser = new BrowserSpeaker();
    browserVoice = browser;
    speaker = browser;
    if (options.voice === "browser") {
      useBrowserEars();
      return;
    }
    if (options.voice === "deepgram") {
      await openDeepgram(browser);
      return;
    }
    const tavus = options.tavus ?? {};
    progress.begin("mic");
    const asked = Promise.resolve(tavus.micFirst ? false : (tavus.video ?? true));
    if (typeof tavus.audioSource !== "object") mic = await probeMic(await asked);
    const video = Promise.all([asked, tavus.audioSource]).then(([on]) => {
      mark("mic", mic);
      progress.done("mic");
      if (mic !== "ok") {
        banner.textContent = NO_MIC_TEXT;
        banner.hidden = false;
      }
      progress.begin("connect");
      return on;
    });
    const media = {
      audioSource: mic === "ok" ? (tavus.audioSource ?? true) : false,
      video,
    };
    if (!(await admission).ok) return;
    if (tavus.route === "a") {
      await routeA(browser, { audioSource: media.audioSource, video: await video });
      return;
    }
    const tavusGateway = tavus.gateway ?? httpGateway({ url: gateway, code });
    let fallback: FallbackSpeaker | null = null;
    call = new TavusCall({
      gateway: tavusGateway,
      daily: tavus.daily ?? realDaily,
      capSeconds: tavus.capSeconds ?? 140,
      ...media,
      onMark: callStep,
      onTrack: (kind, track) => {
        face.attach(kind, track);
      },
      onLocalVideo: (track) => {
        localVideo = track;
        notices?.setLocalVideo(track);
      },
      onEnd: (reason) => {
        mark("call-ended", reason);
        stopFaceTools();
        faceGone();
        if (reason !== "leave" && !ended && fallback) voiceOnly(fallback, faceOverText(reason));
      },
    });
    tavusSpeaker = new TavusSpeaker(call, {
      wordMs: 380,
      onNote: (name, detail) => {
        mark(name, detail);
        if (name === "speech-start") talkV2?.lineStarted(detail ?? "");
      },
    });
    const switcher = new FallbackSpeaker(tavusSpeaker, browser);
    fallback = switcher;
    speaker = switcher;
    chosen();
    try {
      await call.start();
      startFaceTools(call, await video);
      warnLastMinute(call.capSeconds ?? tavus.capSeconds ?? 140);
      await faceReady(call);
    } catch (error) {
      const described = describeStartError(error);
      mark("call-failed", described.code);
      progress.fail("connect", `${described.message} The lesson goes on with voice only.`);
      call = null;
      tavusSpeaker = null;
      voiceOnly(switcher, `${described.message} The lesson goes on with voice only.`);
      return;
    }
    call.subscribe((event) => {
      if (event.kind === "pal_speaking" && !event.on && event.interrupted) face.interrupted();
    });
    const hand = call;
    lane = startNoticeLane(
      hand,
      await video,
      () => (controller?.state.questionOpen ? (controller.state.caption ?? "") : ""),
      () => {
        mark("raised-hand");
        hand.interrupt();
        controller?.hear(RAISED_HAND_TURN, "");
        controller?.talk();
      },
    );
    relay = new TavusRelay(
      call,
      tavusSpeaker,
      {
        talk: () => {
          if (tour?.listening() === false) return;
          controller?.talk();
        },
        hear: (settled, pending) => {
          if (tour?.listening() === false) return;
          controller?.hear(settled, pending);
        },
        composing: () => {
          if (tour?.listening() === false) return;
          controller?.composing();
        },
        stuck: () => {
          if (tour?.listening() === false) return;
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

  let notices: Notices | null = null;
  let boardShare: BoardShare | null = null;

  const startFaceTools = (live: TavusCall, video: boolean): void => {
    const tavus = options.tavus ?? {};
    const shareBoard = (): void => {
      const share = new BoardShare({
        frame: () => boardCanvas(host.element),
        ink: () => canvas.liveInk(),
      });
      boardShare = share;
      share.start();
      void live.shareBoard(share.stream()).then((started) => {
        if (!started && boardShare === share) share.stop();
      });
    };
    const unshareBoard = (): void => {
      boardShare?.stop();
      boardShare = null;
      live.stopBoard();
    };
    const boardOn = tavus.shareBoard !== false;
    if (boardOn) shareBoard();
    if (live.phase !== "live") return;
    const shown = createNotices();
    shown.set({ voice: true, board: boardOn, face: video });
    shown.onToggle((what, on) => {
      if (what === "face") live.setCamera(on);
      else if (on) shareBoard();
      else unshareBoard();
    });
    shown.setLocalVideo(localVideo);
    notices = shown;
    shell.slots.top.append(shown.element);
    face.element.append(shown.selfView);
  };

  const stopFaceTools = (): void => {
    boardShare?.stop();
    boardShare = null;
    notices?.element.remove();
    notices = null;
  };

  const startNoticeLane = (
    live: TavusCall,
    video: boolean,
    question: () => string,
    raised?: () => void,
  ): NoticeLane => {
    const seen: string[] = [];
    const saw = (phrase: string, chip: boolean): void => {
      seen.push(phrase);
      if (seen.length > SEEN_KEPT) seen.shift();
      notices?.recent([...seen].reverse());
      if (chip) notices?.noticed(phrase);
    };
    const own = new NoticeLane(live, {
      interrupt: () => {
        live.interrupt();
      },
      raised: (speaking) => {
        saw(RAISED_PHRASE, true);
        if (raised) raised();
        else if (speaking) live.interrupt();
      },
      stuck: () => {
        saw(PAUSED_PHRASE, false);
        controller?.run("stuck");
      },
      markSeen: (text) => {
        mark("notice:seen", text);
      },
      question,
      camera: () => notices?.state.face ?? video,
    });
    own.onNotice((notice) => {
      const phrase = observed(notice);
      if (phrase !== null) saw(phrase, true);
      talker?.noticeChanged();
    });
    return own;
  };
  let localVideo: MediaStreamTrack | null = null;

  const callStep = (name: string) => {
    if (name !== "created") return;
    progress.done("connect");
    progress.begin("join");
  };

  const faceGone = () => {
    if (controller) syncPanel();
  };

  const faceReady = async (live: TavusCall): Promise<void> => {
    live.subscribe((event) => {
      if (event.kind === "pal_speaking" && event.on) progress.spoke();
    });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, PRESENT_MS);
      const off = live.subscribe((event) => {
        if (event.kind === "present") {
          clearTimeout(timer);
          off();
          resolve();
        }
      });
    });
    mark("face:audible", await audible(AUDIBLE_MS));
    progress.done("join");
  };

  const routeA = async (
    browser: BrowserSpeaker,
    media: {
      audioSource: MediaStreamTrack | boolean | Promise<MediaStreamTrack | boolean>;
      video: boolean;
    },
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
      onMark: callStep,
      onTrack: (kind, track) => {
        face.attach(kind, track);
      },
      onLocalVideo: (track) => {
        localVideo = track;
        notices?.setLocalVideo(track);
      },
      onEnd: (reason) => {
        mark("call-ended", reason);
        stopFaceTools();
        stopFace.hidden = true;
        voice.dispose();
        face.clear();
        faceGone();
        if (ended) {
          switcher.fallBack();
          face.element.remove();
        } else voiceOnly(switcher, faceOverText(reason));
      },
    });
    shell.slots.top.append(stopFace, faceSeconds);
    try {
      await call.start();
      warnLastMinute(call.capSeconds ?? tavus.capSeconds ?? 120);
    } catch (error) {
      const described = describeStartError(error);
      mark("call-failed", described.code);
      progress.fail("connect", `${described.message} The lesson goes on with voice only.`);
      stopFace.hidden = true;
      call = null;
      voiceOnly(switcher, `${described.message} The lesson goes on with voice only.`);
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
    startFaceTools(live, media.video);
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
    let learnerSpeaking = false;
    let learnerHold: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      if (!palSpeaking && !learnerSpeaking) for (const fn of quiet.splice(0)) fn();
    };
    live.subscribe((event) => {
      if (event.kind === "utterance") mark(`said:${event.role}`, event.text.slice(0, 120));
      if (event.kind === "user_speaking") {
        mark(event.on ? "user:start" : "user:stop");
        clearTimeout(learnerHold);
        if (event.on) learnerSpeaking = true;
        else
          learnerHold = setTimeout(() => {
            learnerSpeaking = false;
            settle();
          }, LEARNER_HOLD_MS);
      }
      if (event.kind !== "pal_speaking") return;
      mark(event.on ? "pal:start" : "pal:stop", event.interrupted ? "interrupted" : "");
      palSpeaking = event.on;
      if (palSpeaking) for (const fn of starts.splice(0)) fn();
      palSpoke = true;
      settle();
    });
    const feed = tavus.feed
      ? tavus.feed(channel)
      : live.realtime
        ? realtimeFeed(live.realtime, channel)
        : sseFeed(gateway, channel);
    offEmotion = watchEmotion(feed, live);
    lane = startNoticeLane(live, media.video, () => talker?.openQuestion() ?? "");
    talker = new TalkerTransport({
      call: live,
      feed,
      noticed: () => lane?.lines() ?? [],
      draw: gatewayDraw(gateway, code),
      topic: topicNow(),
      live: () => live.phase === "live",
      onFaceStart: (fn) => {
        starts.push(fn);
      },
      whenQuiet: (fn) => {
        const go = () => {
          if (palSpeaking || learnerSpeaking) quiet.push(fn);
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
      note: mark,
    });
    await faceReady(live);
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
      if (canvas.roomMoved()) controller?.refit();
    });
  };
  new ResizeObserver(refitOnInsets).observe(shell.slots.face);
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
    tour?.follow(ui);
    if (call?.phase !== "live" && (ui.liveLine !== null || ui.visibleTranscript.length > 0)) progress.spoke();
    if (talker) setFaceVoice(ui.words === "voice");
    shell.corner.setFollowing(ui.following);
    const chatLine = chatLineOf(ui.frames);
    const lines = ui.visibleTranscript.map(chatLine);
    const live =
      ui.liveLine && saidSoFar(ui) !== ""
        ? { ...chatLine(ui.liveLine), text: saidSoFar(ui), live: true }
        : null;
    shell.panel.transcript.set(live ? [...lines, live] : lines, live?.id ?? null);
    bar?.set({
      paused: ui.lane === "paused" || ui.lane === "stopped",
      voice: ui.words === "voice",
      captions: ui.captions,
    });
    shell.boardMenu?.setUndoTurn(
      ui.canUndoTurn
        ? () => {
            controller?.lane("undo_turn");
          }
        : null,
    );
    steps.set({
      step: ui.step === null ? null : (STEP_TITLES[ui.step] ?? ui.step),
      stepKey: ui.step,
      skipped: ui.skippedSteps,
    });
    root.dataset["lane"] = ui.lane;
    root.dataset["lines"] = String(lines.length);
    root.dataset["frames"] = String(ui.frames.length);
  };

  const replayTour = async (wired: LessonController) => {
    if (!tour || tour.touring()) return;
    const paused = wired.state.lane === "paused";
    if (!paused) wired.run("pause");
    await tour.replay();
    if (!paused) wired.lane("continue");
  };

  const run = async (): Promise<void> => {
    if (begun) return;
    begun = true;
    begin.disabled = true;
    root.dataset["app"] = "starting";
    cover.hidden = true;
    progress.begin("board");
    if (options.notice) tell(options.notice);
    admission = options.starts?.take() ?? Promise.resolve({ ok: true });
    try {
      mark("click:start");
      let chosen: () => void = () => undefined;
      const picked = new Promise<void>((resolve) => {
        chosen = resolve;
      });
      const joined = speakerFor(chosen);
      await load();
      await canvas.ready();
      canvas.showTitle(topicNow());
      const prompt = options.prompt ?? (options.replay ? undefined : await loadPromptAssets());
      const realClock = options.clock ?? new RealClock();
      const pictures = options.pictures ? await openPictures(options.pictures) : undefined;
      progress.done("board");
      const admitted = await admission;
      if (!admitted.ok) {
        mark("start-refused", admitted.message.slice(0, 80));
        stopped = {
          text: describeModelFailure(admitted.message, admitted.limit, admitted.resetAt),
          detail: admitted.message,
          limit: admitted.limit,
          ...(admitted.resetAt === undefined ? {} : { resetAt: admitted.resetAt }),
        };
        void endLesson();
        return;
      }
      await (options.tavus?.route === "a" ? joined : Promise.race([picked, joined]));
      const routeBTransport = (): ModelTransport => {
        const plain = new GatewayTransport({ url: gateway, code });
        if (options.tavus?.talk !== "v2" || options.voice !== "tavus") return plain;
        talkV2 = new TalkerV2GatewayTransport({
          url: gateway,
          code,
          topic: () => topicNow(),
          draw: gatewayDraw(gateway, code),
          fallback: plain,
          skeleton: createSkeleton(() => viewport.element),
          speaking: () => tavusSpeaker?.speaking ?? false,
          note: mark,
        });
        return talkV2;
      };
      tour = options.onboarding
        ? startOnboarding({
            joined,
            calling: options.voice === "tavus",
            kind: options.onboarding.kind,
            intro: shell.dock.slots.intro,
            note: shell.dock.slots.note,
            shell: shell.element,
            say: (text) => {
              if (tavusSpeaker && call?.phase === "live") speaker?.say(text, { done: () => undefined });
              else if (call?.phase === "live") call.echo(text);
              else speaker?.say(text, { done: () => undefined });
            },
            voiceOnly: () => {
              void call?.end("stop");
            },
            quietTips: (on) => {
              shell.tips.suppress(on);
            },
            onNote: mark,
          })
        : null;
      const gate = tour?.ready ?? joined;
      const base =
        options.transport ??
        (options.replay
          ? new ReplayTransport({ fixtures: options.replay, clock: realClock })
          : (talker ?? noted(routeBTransport(), () => lane?.lines() ?? [])));
      const writer =
        options.transport ?? (options.replay ? null : new GatewayTransport({ url: gateway, code }));
      complete = writer?.complete ? writer.complete.bind(writer) : null;
      const watched = tapModel(base, {
        opened: (first) => {
          if (first) mark("model:open");
          progress.begin("plan");
        },
        first: () => {
          mark("model:first");
          progress.done("plan");
        },
      });
      const transport = tapFailures(gated(watched, gate), (failure) => {
        mark("model-failed", failure.detail.slice(0, 80));
        stopped = failure;
        if (!progress.over) {
          options.starts?.release();
          progress.fail("plan", failure.text);
        } else if (failure.limit && tour) void endLesson();
        else tell(failure.text);
      });
      const clock = heldClock(realClock, gate);
      const wired = new LessonController({
        clock,
        transport,
        ...(prompt ? { prompt } : {}),
        board: canvas,
        stage: canvas,
        webgl: canvas.webgl,
        ...(speaker ? { speaker } : {}),
        ...(ears ? { ears } : {}),
        ...(pictures ? { pictures } : {}),
        onEnded: (outcome) => {
          void finish(outcome);
        },
        onFatal: (error) => {
          mark("fatal", error.message);
          tell("Something went wrong. Try again in a moment.");
          failStart("plan", "Something went wrong.");
        },
      });
      controller = wired;
      bindDock(wired, mic === "ok" && (ears !== undefined || !(options.voice === "tavus" && call === null)));
      bar = createLessonBar({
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
        onChat: () => {
          shell.panel.toggle();
        },
        onEnd: () => {
          void endLesson();
        },
      });
      shell.slots.lessonBar.append(bar.element);
      shell.slots.topRight.append(steps.element);
      shell.panel.model.subscribe(() => {
        bar?.set({ chat: shell.panel.model.isOpen });
      });
      wired.subscribe(syncPanel);
      root.dataset["app"] = "running";
      mark("lesson:start", topicNow());
      canvas.showTitle(topicNow());
      shell.setTitle(topicNow());
      shell.boardMenu?.setSession(
        tour
          ? [
              [
                "How it works",
                () => {
                  void replayTour(wired);
                },
              ],
              [
                "Save the board as a picture",
                () => {
                  void download();
                },
              ],
            ]
          : [],
      );
      if (options.tavus?.route === "a" && tour) {
        shell.setDock({ running: true });
        await tour.ready;
      }
      wired.start({
        kind: "lesson",
        concept: topicNow(),
        conceptual: true,
        learner: { background: [topicNow()] },
      });
      if (!speaker) wired.choose("quiet");
      syncPanel();
      await gate;
      if ((call && mic === "ok") || ears) wired.alwaysListen(true);
    } catch (error) {
      begun = false;
      begin.disabled = false;
      root.dataset["app"] = "error";
      void call?.end("error");
      mark("start-failed", error instanceof Error ? error.message : String(error));
      failStart("board", error instanceof Error ? error.message : "The lesson could not start.");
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
    face,
    start: run,
    end: endLesson,
    get call() {
      return call;
    },
    get notices() {
      return notices;
    },
    note: mark,
    marks: () =>
      [...marks, ...(call?.marks ?? []).map((m) => ({ ...m, name: `call:${m.name}` }))].sort(
        (a, b) => a.at - b.at,
      ),
  };
};
