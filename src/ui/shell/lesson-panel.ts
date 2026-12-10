import { el } from "../dom";
import { createBoardSidePanel, type BoardSidePanel } from "../panel/board-side-panel";
import { createChatThread, type ChatThread } from "../panel/chat-thread";
import { createComposer, type Composer } from "../panel/composer";
import { PanelModel, type PanelPolicy } from "../panel/model";
import { createTranscript, type Transcript } from "../panel/transcript";

export type PanelView = "transcript" | "chat";

export const LESSON_PANEL_POLICY: PanelPolicy = {
  width: 340,
  keptWidth: Number.POSITIVE_INFINITY,
  startsClosedWhenOver: false,
};

export const COMPOSER_PLACEHOLDER = "Answer, or ask anything";

const TITLES: Record<PanelView, string> = { transcript: "Transcript", chat: "Chat" };

export interface LessonPanelProps {
  drawing: HTMLElement;
  policy?: PanelPolicy;
  onSend: (text: string, view: PanelView) => void;
  onTyping?: (typing: boolean) => void;
  onCovered?: (width: number) => void;
}

export interface LessonPanel {
  element: HTMLElement;
  panel: BoardSidePanel;
  model: PanelModel;
  transcript: Transcript;
  chat: ChatThread;
  composer: Composer;
  view: () => PanelView;
  show: (view: PanelView) => void;
  open: (view?: PanelView) => void;
  close: () => void;
  toggle: () => void;
  destroy: () => void;
}

export const createLessonPanel = ({
  drawing,
  policy = LESSON_PANEL_POLICY,
  onSend,
  onTyping,
  onCovered,
}: LessonPanelProps): LessonPanel => {
  const transcript = createTranscript();
  const chat = createChatThread();
  const composer = createComposer({
    placeholder: COMPOSER_PLACEHOLDER,
    onSend: (text) => {
      onSend(text, view);
    },
    ...(onTyping ? { onTyping } : {}),
  });
  const model = new PanelModel(false);
  let view: PanelView = "transcript";

  const content = el("div", { class: "nomi-panel-views" }, transcript.element, chat.element);
  const tabs = (Object.keys(TITLES) as PanelView[]).map((name) =>
    el("button", {
      class: "nomi-panel-tab nomi-h3",
      text: TITLES[name],
      attrs: { type: "button", role: "tab" },
      data: { view: name },
      on: {
        click: () => {
          show(name);
        },
      },
    }),
  );
  const title = el(
    "div",
    { class: "nomi-panel-tabs", attrs: { role: "tablist", "aria-label": "Panel" } },
    ...tabs,
  );

  const show = (next: PanelView) => {
    view = next;
    content.dataset["view"] = next;
    for (const tab of tabs) {
      const selected = tab.dataset["view"] === next;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    panel.element.dataset["view"] = next;
    transcript.reveal();
    chat.reveal();
  };

  const panel = createBoardSidePanel({
    policy,
    title,
    label: "Lesson",
    drawing,
    content,
    composer: composer.element,
    model,
    ...(onCovered ? { onCovered } : {}),
  });
  show("transcript");

  return {
    element: panel.element,
    panel,
    model,
    transcript,
    chat,
    composer,
    view: () => view,
    show,
    open: (next) => {
      if (next) show(next);
      model.open();
    },
    close: () => {
      model.close();
    },
    toggle: () => {
      model.toggle();
    },
    destroy: panel.destroy,
  };
};
