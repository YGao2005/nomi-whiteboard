import { el } from "./dom";
import { icon } from "./icons";
import { createBoardSidePanel, createSidePanelCard } from "./panel/board-side-panel";
import { PanelModel, type PanelPolicy } from "./panel/model";
import { createShell } from "./shell/shell";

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
    { class: "nomi-icon-button", attrs: { type: "button", "aria-label": label, title: label } },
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

export const shellFixture = (view: "transcript" | "chat"): HTMLElement => {
  const canvas = el("div", { class: "fx-canvas" });
  const shell = createShell({
    canvas,
    onFollow: () => undefined,
    onZoom: () => undefined,
    onBack: () => undefined,
    onSend: (text) => {
      const id = `p${(shell.panel.transcript.lines().length + 1).toString()}`;
      shell.panel.transcript.set([...shell.panel.transcript.lines(), { id, who: "person", text }]);
      shell.panel.chat.set([...shell.panel.chat.turns(), { id, who: "person", text }]);
    },
  });
  const lines = TURNS.map(([who, text], n) => ({ id: `t${n.toString()}`, who, text }));
  shell.panel.transcript.set(lines, "t6");
  shell.panel.chat.set(lines);
  shell.corner.setPercent(85);
  shell.panel.open(view);
  const root = el("div", { class: "fx-shell" }, shell.element);
  return root;
};
