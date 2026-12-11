import { el } from "./dom";
import { icon } from "./icons";
import { createBoardSidePanel, createSidePanelCard } from "./panel/board-side-panel";
import { PanelModel, type PanelPolicy } from "./panel/model";
import { IDLE_DOCK, type DockState } from "./dock/lesson-dock";
import type { TimelineState } from "./dock/timeline";
import { TIP_ORDER, createTips, memoryStore, TIP_KEY, type TipName } from "./dock/tips";
import { createLessonBar } from "./shell/lesson-bar";
import { createLessonSteps } from "./shell/lesson-steps";
import { createFace, shrinkWhileOpen, type FaceLook, type FaceSize } from "../tavus/face";
import { createShell, type ChromeState } from "./shell/shell";
import type { TranscriptLine, TranscriptSlide } from "./panel/transcript";

const POLICY: PanelPolicy = { width: 280, keptWidth: 480 };

const drawing = () => el("div", { class: "fx-drawing nomi-body", text: "Drawing" });

const content = () =>
  el(
    "div",
    { class: "fx-content" },
    el("p", { class: "nomi-body fx-primary", text: "Draw a binary search tree." }),
    el("p", { class: "nomi-secondary-body fx-secondary", text: "A sketch with 5 nodes." }),
  );

const button = (name: Parameters<typeof icon>[0], label: string) =>
  el(
    "button",
    { class: "nomi-icon-button", attrs: { type: "button", "aria-label": label }, tip: label },
    icon(name),
  );

const composer = (lines: number) =>
  el(
    "div",
    { class: "fx-composer" },
    button("add", "Add"),
    el("span", { class: "nomi-secondary-body fx-text", text: Array(lines).fill("Ask or draw").join("\n") }),
    button("microphone", "Dictate"),
    button("stop", "Stop"),
  );

const frame = (width: number, height: number, ...children: Node[]) =>
  el(
    "div",
    { class: "fx-frame" },
    el(
      "div",
      { class: "fx-size", attrs: { style: `width: ${width.toString()}px; height: ${height.toString()}px` } },
      ...children,
    ),
  );

const panel = (width: number, open: boolean, lines: number) => {
  const model = new PanelModel(open);
  if (!open) model.close();
  const built = createBoardSidePanel({
    policy: POLICY,
    title: "Whiteboard",
    label: "Whiteboard",
    drawing: drawing(),
    content: content(),
    composer: composer(lines),
    model,
  });
  return frame(width, 360, built.element);
};

const card = (lines: number) =>
  frame(
    POLICY.width,
    320,
    el(
      "div",
      { class: "fx-card" },
      createSidePanelCard({
        title: "Whiteboard",
        label: "Whiteboard",
        onClose: () => undefined,
        content: content(),
        composer: composer(lines),
      }),
    ),
  );

export const FIXTURES: Record<string, () => HTMLElement> = {
  beside: () => panel(800, true, 1),
  over: () => {
    const model = new PanelModel();
    model.open();
    const built = createBoardSidePanel({
      policy: POLICY,
      title: "Whiteboard",
      label: "Whiteboard",
      drawing: drawing(),
      content: content(),
      composer: composer(1),
      model,
    });
    return frame(600, 360, built.element);
  },
  closed: () => panel(600, false, 1),
  card: () => card(1),
  card4: () => card(4),
};

const TURNS = [
  ["nomi", "A CPU repeats three steps for every instruction: fetch, decode, execute."],
  ["nomi", "First it fetches the instruction from memory, at the address in the program counter."],
  ["person", "So the program counter points at the next one?"],
  ["nomi", "Yes. After each fetch it moves on to the next address."],
  ["nomi", "Then the control unit decodes the bits into signals."],
  ["person", "Decode turns the bits into signals for the ALU"],
  ["nomi", "Right. Now watch the execute step."],
] as const;

const LESSON_START = new Date(2026, 11, 10, 14, 14).getTime();
const MINUTE = 60_000;
const S1: TranscriptSlide = { id: "t1s1", n: 1, title: "Fetch, decode, execute" };
const S2: TranscriptSlide = { id: "t3s1", n: 2, title: "Two boxes" };
const S3: TranscriptSlide = { id: "t5s1", n: 3, title: "Slowest step sets speed" };
const S4: TranscriptSlide = { id: "t8s1", n: 4, title: "Draw it" };
const ADD_BOX = { x: 2200, y: 180, w: 420, h: 90 };
const HALF_BEAT: [number, number][][] = [
  [
    [720, 120],
    [720, 560],
  ],
  [
    [600, 600],
    [720, 640],
    [840, 600],
  ],
];

const said = (
  id: string,
  who: TranscriptLine["who"],
  minute: number,
  slide: TranscriptSlide,
  text: string,
  more: Partial<TranscriptLine> = {},
): TranscriptLine => ({
  id,
  who,
  text,
  at: LESSON_START + minute * MINUTE,
  slide,
  target: { slide: slide.id },
  ...more,
});

export const CHAT_LESSON: TranscriptLine[] = [
  said("t1-0", "nomi", 0, S1, "A CPU runs one instruction per beat of its clock: fetch, decode, execute."),
  said("t1-1", "nomi", 0, S1, "Each step has to finish inside one beat."),
  said("p1", "person", 1, S1, "So the slowest step decides the beat?", { via: "voice" }),
  said("t2-0", "nomi", 1, S1, "Yes. Hold that thought, we'll see it on the next slide."),
  said("p2", "person", 2, S2, "I circled the green add box. What is it?", {
    via: "circle",
    thing: "the green add box",
    ask: "What is it?",
    target: { slide: S2.id, area: ADD_BOX },
  }),
  said(
    "t3-0",
    "nomi",
    2,
    S2,
    "That's the add step. The ALU adds two numbers there, and it takes the longest.",
  ),
  said("t3-1", "nomi", 3, S2, "Now watch what happens when the clock ticks before the add step is", {
    cut: true,
  }),
  said("p3", "person", 3, S2, "wait, what's the red X?", { via: "typed" }),
  said("t4-0", "nomi", 3, S2, "The red X is where the beat ended too early, so the add step got cut off."),
  said("t5-0", "nomi", 4, S3, "If the add step got faster, what would happen to the shortest safe beat?", {
    tag: "question",
  }),
  said(
    "t6-0",
    "nomi",
    5,
    S3,
    "Look at the green add box. The beat waits for it. What if it took half as long?",
    {
      tag: "hint",
    },
  ),
  said("p4", "person", 5, S3, "It could get shorter", { via: "choice" }),
  said("t7-0", "nomi", 5, S3, "Yes. The add step was holding the beat back, so the beat can shrink."),
  said("n1", "note", 6, S3, "Nomi could not answer."),
  said("t8-0", "nomi", 8, S4, "Draw where the beat would end if the add step took half as long.", {
    tag: "question",
  }),
  said("p5", "person", 9, S4, "Drew an answer", { via: "drawing", ink: HALF_BEAT }),
  said("t9-0", "nomi", 9, S4, "Good. The beat now ends in the middle of the old add box."),
];

export const CHAT_LIVE: TranscriptLine = said(
  "t10-0",
  "nomi",
  10,
  S4,
  "Now one beat can be as short as the next slowest",
  { live: true },
);

export const shellFixture = (): HTMLElement => {
  const canvas = el("div", { class: "fx-canvas" });
  const shell = createShell({
    canvas,
    onFollow: () => undefined,
    onZoom: () => undefined,
    onBack: () => undefined,
    onSend: (text) => {
      const id = `p${(shell.panel.transcript.lines().length + 1).toString()}`;
      shell.panel.transcript.set([...shell.panel.transcript.lines(), { id, who: "person", text }]);
    },
  });
  const lines = TURNS.map(([who, text], n) => ({ id: `t${n.toString()}`, who, text }));
  shell.panel.transcript.set(lines, "t6");
  shell.corner.setPercent(85);
  shell.panel.open();
  const root = el("div", { class: "fx-shell" }, shell.element);
  return root;
};

const CAPTION = "Every instruction starts in memory, at the address the program counter holds.";

export const DOCK_SCENARIOS: Record<string, Partial<DockState>> = {
  talking: { running: true, caption: CAPTION, said: 34, captionShown: true, status: "talking" },
  listening: {
    running: true,
    caption: CAPTION,
    said: CAPTION.length,
    captionShown: true,
    status: "listening",
  },
  muted: { running: true, caption: CAPTION, said: CAPTION.length, captionShown: true, status: "muted" },
  thinking: { running: true, status: "thinking" },
  drawing: { running: true, caption: CAPTION, said: CAPTION.length, captionShown: true, status: "drawing" },
  heard: {
    running: true,
    caption: CAPTION,
    said: CAPTION.length,
    captionShown: true,
    status: "listening",
    heard: "so is it the cdn",
  },
  notice: {
    running: true,
    caption: CAPTION,
    said: CAPTION.length,
    captionShown: true,
    status: "waiting",
    notice: { text: "Nomi is quiet. Turn on the voice?", button: "Speak aloud", disabled: false },
  },
  offer: {
    running: true,
    caption: "Where would you put a cache for a busy read API?",
    said: 49,
    captionShown: true,
    status: "yourTurn",
    hears: false,
    questionOpen: true,
    options: ["In the browser", "At a CDN", "In front of the database"],
    notice: { text: "Want a hint?", button: "Hint", disabled: false, hint: true },
  },
  fault: {
    running: true,
    status: "none",
    caption: "Every instruction starts in memory.",
    said: 10,
    captionShown: true,
    notice: { text: "Nomi could not answer.", button: "Try again", disabled: false, fault: "error" },
  },
  question: {
    running: true,
    caption: "Where would you put a cache for a busy read API?",
    said: 49,
    captionShown: true,
    status: "listening",
    questionOpen: true,
    options: ["In the browser", "At a CDN", "In front of the database", "I don't know"],
  },
  choice: {
    running: true,
    caption: "Where would you put a cache for a busy read API?",
    said: 49,
    captionShown: true,
    status: "yourTurn",
    hears: false,
    questionOpen: true,
    options: ["In the browser", "At a CDN", "In front of the database"],
  },
  hint: {
    running: true,
    caption: "Where would you put a cache for a busy read API?",
    said: 49,
    captionShown: true,
    status: "yourTurn",
    hears: false,
    questionOpen: true,
    options: ["In the browser", "At a CDN", "In front of the database"],
    hint: "Think about which hop is slowest when nothing is cached.",
  },
  draw: {
    running: true,
    caption: "Draw how a request travels to the cache.",
    said: 40,
    captionShown: true,
    status: "waiting",
    questionOpen: true,
    drawQuestion: true,
  },
};

const SENTENCES = [
  "A CPU repeats three steps for every instruction.",
  "First it fetches the instruction from memory.",
  "Then the control unit decodes the bits into signals.",
  "Decode turns the bits into signals for the ALU.",
  "Now watch the execute step.",
  "The result goes back to a register.",
  "A cache keeps the busy reads close to the CPU.",
  "It answers in one cycle when it holds the data.",
  "Otherwise memory answers, and it is slower.",
];

export const TIMELINE_SCENARIOS: Record<string, Partial<TimelineState>> = {
  live: {
    clips: SENTENCES.map((text) => ({ words: text.split(" ").length, ms: 3400, text })),
    chapters: [
      { id: 0, start: 0, end: 3, asks: [1] },
      { id: 1, start: 3, end: 6, asks: [] },
      { id: 2, start: 6, end: 9, asks: [8] },
    ],
    ahead: 2,
    head: null,
    caretWord: 4,
  },
  behind: {
    clips: SENTENCES.map((text) => ({ words: text.split(" ").length, ms: 3400, text })),
    chapters: [
      { id: 0, start: 0, end: 3, asks: [1] },
      { id: 1, start: 3, end: 6, asks: [] },
      { id: 2, start: 6, end: 9, asks: [8] },
    ],
    ahead: 0,
    head: { clip: 4, word: 2 },
    behind: true,
  },
};

export interface FaceFixture {
  size: FaceSize;
  look: FaceLook;
}

export const dockFixture = (
  scenario: string,
  tip: string | null,
  timeline: string | null = null,
  chrome = false,
  faceFixture: FaceFixture | null = null,
  chat: string | null = null,
): HTMLElement => {
  const store = memoryStore();
  const first = TIP_ORDER.indexOf((tip ?? "") as TipName);
  const seen = tip === "none" || first < 0 ? [...TIP_ORDER] : TIP_ORDER.slice(0, first);
  store.setItem(TIP_KEY, JSON.stringify(seen));
  const canvas = el("div", { class: "fx-canvas", attrs: { tabindex: "-1" } });
  const events: string[] = [];
  const note = (name: string) => () => {
    events.push(name);
  };
  Object.assign(window, {
    __dockEvents: events,
    __setDock: (state: Partial<DockState>) => {
      shell.setDock(state);
    },
    __setChrome: (state: Partial<ChromeState>) => {
      shell.setChrome(state);
    },
  });
  const shell = createShell({
    canvas,
    tips: createTips(store),
    timeline: {
      onBack: note("back"),
      onForward: note("forward"),
      onScrub: (at) => {
        events.push(`scrub:${at.clip.toString()}.${at.word.toString()}`);
      },
      onRelease: note("release"),
      onGoLive: note("live"),
      onSpeed: (speed) => {
        events.push(`speed:${speed.toString()}`);
      },
      onPeek: (at) => {
        events.push(at ? `peek:${at.clip.toString()}` : "peek:none");
      },
    },
    ...(chrome
      ? {
          chrome: {
            onTool: (id: string) => {
              events.push(`tool:${id}`);
            },
            onBrush: (brush: string) => {
              events.push(`brush:${brush}`);
            },
            onColor: (index: number) => {
              events.push(`color:${index.toString()}`);
            },
            onDashed: (dashed: boolean) => {
              events.push(`dashed:${String(dashed)}`);
            },
            onFill: (index: number | null) => {
              events.push(`fill:${String(index)}`);
            },
            onWidth: (index: number) => {
              events.push(`width:${index.toString()}`);
            },
            onDelete: note("delete"),
          },
          onUndo: note("undo"),
          onRedo: note("redo"),
        }
      : {}),
    dock: {
      onAnswer: (option) => {
        events.push(`answer:${option}`);
      },
      onHint: note("hint"),
      onMute: (on) => {
        events.push(`mute:${String(on)}`);
      },
      onDropHeard: note("drop"),
      onDraw: note("draw"),
      onDone: note("done"),
      onNotice: note("notice"),
      onTyping: (on) => {
        events.push(`typing:${String(on)}`);
      },
      onSubmit: (text) => {
        events.push(`submit:${text}`);
      },
      onFocusBoard: note("board"),
      onLost: note("lost"),
    },
    onFollow: () => undefined,
    onZoom: () => undefined,
    onBack: () => undefined,
    onSend: () => undefined,
  });
  if (chrome) {
    const bar = createLessonBar({
      onPause: note("pause"),
      onContinue: note("continue"),
      onVoice: (on) => {
        events.push(`voice:${String(on)}`);
      },
      onCaptions: (on) => {
        events.push(`captions:${String(on)}`);
      },
      onChat: () => {
        events.push("chat");
        shell.panel.toggle();
      },
      onEnd: note("end"),
    });
    shell.slots.lessonBar.append(bar.element);
    shell.panel.model.subscribe(() => {
      bar.set({ chat: shell.panel.model.isOpen });
    });
    const steps = createLessonSteps();
    steps.set({ step: "Practice", stepKey: "practice", skipped: [] });
    shell.slots.topRight.append(steps.element);
    shell.setTitle("How CPUs run programs");
    const go: string[] = [];
    shell.panel.transcript.onGo((target) => go.push(target.area ? `${target.slide}:area` : target.slide));
    const lines =
      chat === "empty"
        ? []
        : chat === "live"
          ? [...CHAT_LESSON, CHAT_LIVE]
          : chat === "short"
            ? CHAT_LESSON.slice(0, 4)
            : CHAT_LESSON;
    shell.panel.transcript.set(lines, chat === "live" ? CHAT_LIVE.id : null);
    Object.assign(window, { __chatGo: go, __transcript: shell.panel.transcript, __chatLesson: CHAT_LESSON });
    Object.assign(window, { __lessonBar: bar });
  }
  if (faceFixture) {
    const face = createFace();
    face.setSize(faceFixture.size);
    if (faceFixture.look === "interrupted") face.interrupted();
    else face.look(faceFixture.look);
    shell.slots.face.append(face.element);
    shrinkWhileOpen(face, shell.panel.model);
    Object.assign(window, { __face: face });
  }
  shell.setDock({ ...IDLE_DOCK, ...(DOCK_SCENARIOS[scenario] ?? {}) });
  if (timeline !== null) shell.dock.timeline.set(TIMELINE_SCENARIOS[timeline] ?? {});
  return el("div", { class: "fx-shell" }, shell.element);
};
