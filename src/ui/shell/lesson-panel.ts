import { createBoardSidePanel, type BoardSidePanel } from "../panel/board-side-panel";
import { createComposer, type Composer } from "../panel/composer";
import { PanelModel, type PanelPolicy } from "../panel/model";
import { createTranscript, type Transcript } from "../panel/transcript";

export const LESSON_PANEL_POLICY: PanelPolicy = {
  width: 340,
  keptWidth: Number.POSITIVE_INFINITY,
  startsClosedWhenOver: false,
};

export const PANEL_TITLE = "Chat";

export const COMPOSER_PLACEHOLDER = "Answer, or ask anything";

export interface LessonPanelProps {
  drawing: HTMLElement;
  policy?: PanelPolicy;
  onSend?: (text: string) => void;
  onTyping?: (typing: boolean) => void;
}

export interface LessonPanel {
  element: HTMLElement;
  panel: BoardSidePanel;
  model: PanelModel;
  transcript: Transcript;
  composer: Composer | null;
  open: () => void;
  close: () => void;
  toggle: () => void;
  destroy: () => void;
}

export const createLessonPanel = ({
  drawing,
  policy = LESSON_PANEL_POLICY,
  onSend,
  onTyping,
}: LessonPanelProps): LessonPanel => {
  const transcript = createTranscript();
  const composer = onSend
    ? createComposer({ placeholder: COMPOSER_PLACEHOLDER, onSend, ...(onTyping ? { onTyping } : {}) })
    : null;
  const model = new PanelModel(false);
  const panel = createBoardSidePanel({
    policy,
    title: PANEL_TITLE,
    label: PANEL_TITLE,
    drawing,
    content: transcript.element,
    ...(composer ? { composer: composer.element } : {}),
    model,
  });
  model.subscribe(() => {
    if (model.isOpen) transcript.reveal();
  });

  return {
    element: panel.element,
    panel,
    model,
    transcript,
    composer,
    open: () => {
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
