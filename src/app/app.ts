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
import { el } from "../ui/dom";
import { bindLessonUi, type Binding, type LessonControllerLike } from "../ui/dock/bind";
import { createLessonBar, type LessonBar } from "../ui/shell/lesson-bar";
import { createLessonSteps } from "../ui/shell/lesson-steps";
import { createShell, type Shell } from "../ui/shell/shell";
import { toolForKey } from "../ui/toolbar/catalog";
import { BrowserEars, hasBrowserEars } from "./browser-ears";
import { type ModelFailure, tapFailures, withoutUpgrade } from "./failure";
import { coreChange } from "../sketch/core";
import { LessonCanvas } from "./lesson-canvas";

export type VoiceMode = "tavus" | "browser" | "none";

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

const FACE_ROOM = 20;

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
  let bar: LessonBar | null = null;
  const steps = createLessonSteps();
  let idleTool = "selection";
  let locked = false;
  let begun = false;
  let ended = false;
  let stopped: ModelFailure | null = null;

  const dockEvents = () => binding?.events;

  const useTool = (id: string) => {
    if (id !== "draw") idleTool = id;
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
    chrome: {
      keys: false,
      onTool: (id) => {
        if (id === "lock") {
          locked = !locked;
          shell.setChrome({ locked });
          return;
        }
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
        controller?.submit(text);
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
  shell.setChrome({
    tool: "selection",
    ...canvas.sketch.look,
    canUndo: false,
    canRedo: false,
  });
  canvas.sketch.onMade = () => {
    if (!locked) useTool("selection");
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
    if (tool.id === "lock") {
      locked = !locked;
      shell.setChrome({ locked });
      return;
    }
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
    controller?.pen(down);
  };
  canvas.onStroke = (slide, stroke) => {
    controller?.stroke(slide, stroke);
  };
  canvas.onZoom = (zoom) => {
    shell.corner.setPercent(zoom * 100);
  };
  canvas.insets = () => {
    return {
      top: 72,
      right: face.covers() ? shell.slots.face.offsetWidth + FACE_ROOM : 0,
      bottom: shell.dockRoom(),
      left: 0,
    };
  };
  root.append(shell.element);
  if (options.voice === "tavus") shell.slots.face.append(face.element);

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
    bar?.destroy();
    ears?.stop();
    shell.setDock({ running: false });
    bar?.element.remove();
    steps.element.remove();
    shell.boardMenu?.setUndoTurn(null);
    card.querySelector("h1")?.replaceChildren("Lesson ended");
    card.querySelector(".nomi-app-lede")?.replaceChildren(stopped?.text ?? "Thanks for learning with Nomi.");
    input.hidden = true;
    begin.textContent = "Start another lesson";
    begin.disabled = false;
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
    const tavusGateway = tavus.gateway ?? httpGateway({ url: gateway, code });
    let fallback: FallbackSpeaker | null = null;
    call = new TavusCall({
      gateway: tavusGateway,
      daily: tavus.daily ?? realDaily,
      capSeconds: tavus.capSeconds ?? 140,
      video: tavus.video ?? true,
      ...(tavus.audioSource === undefined ? {} : { audioSource: tavus.audioSource }),
      onTrack: (kind, track) => {
        face.attach(kind, track);
      },
      onEnd: (reason) => {
        mark("call-ended", reason);
        if (reason !== "leave" && !ended) {
          fallback?.fallBack();
          controller?.alwaysListen(false);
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
      call = null;
      tavusSpeaker = null;
      return;
    }
    call.subscribe((event) => {
      if (event.kind === "pal_speaking" && !event.on && event.interrupted) face.interrupted();
    });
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

  const refitOnInsets = () => {
    requestAnimationFrame(() => {
      const now = canvas.insets();
      const used = canvas.fittedWith;
      if (Math.abs(now.right - used.right) < 8 && Math.abs(now.bottom - used.bottom) < 24) return;
      controller?.refit();
    });
  };
  const insetWatch = new MutationObserver(refitOnInsets);
  insetWatch.observe(face.element, { attributes: true, attributeFilter: ["data-state", "data-size"] });
  new ResizeObserver(refitOnInsets).observe(viewport.element);
  const syncPanel = () => {
    if (!controller) return;
    refitOnInsets();
    const ui = controller.state;
    shell.corner.setFollowing(ui.following);
    const lines = ui.visibleTranscript.map(lineOf);
    const current = ui.caption !== null && ui.caption !== "";
    const all = current ? [...lines, { id: "now", who: "nomi" as const, text: ui.caption ?? "" }] : lines;
    shell.panel.transcript.set(all, current ? "now" : null);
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

  const run = async (): Promise<void> => {
    if (begun) return;
    begun = true;
    begin.disabled = true;
    root.dataset["app"] = "starting";
    say("Starting the board...");
    try {
      await load();
      await canvas.ready();
      const prompt = options.prompt ?? (options.replay ? undefined : await loadPromptAssets());
      const clock = options.clock ?? new RealClock();
      const base =
        options.transport ??
        (options.replay
          ? new ReplayTransport({ fixtures: options.replay, clock })
          : new GatewayTransport({ url: gateway, code }));
      const transport = tapFailures(base, (failure) => {
        mark("model-failed", failure.detail.slice(0, 80));
        stopped = failure;
        tell(failure.text);
      });
      const pictures = options.pictures ? await openPictures(options.pictures) : undefined;
      say(options.voice === "tavus" ? "Starting the video call..." : "Starting the lesson...");
      await speakerFor();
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
        setDock: (state) => {
          shell.setDock(withoutUpgrade(state, stopped?.limit ? stopped.resetAt : undefined));
          face.look(
            state.status === "talking" ? "speaking" : state.status === "listening" ? "listening" : "idle",
          );
        },
        speaking: () =>
          tavusSpeaker?.speaking === true || (speaker?.kind === "system" && window.speechSynthesis.speaking),
        karaoke: options.voice !== "tavus",
        listening: () => call?.phase === "live" && tavusSpeaker?.speaking !== true,
        onMute: () => undefined,
        onFocusBoard: () => {
          viewport.element.focus();
        },
      });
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
      cover.hidden = true;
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
      if (call || ears) wired.alwaysListen(true);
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
