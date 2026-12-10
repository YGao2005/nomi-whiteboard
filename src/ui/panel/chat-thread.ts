import { createTranscript } from "./transcript";

export interface ChatTurn {
  id: string;
  who: "person" | "nomi";
  text: string;
}

export interface ChatThread {
  element: HTMLElement;
  set: (turns: readonly ChatTurn[]) => void;
  turns: () => readonly ChatTurn[];
  reveal: () => void;
}

export const createChatThread = (): ChatThread => {
  const thread = createTranscript("Chat");
  return {
    element: thread.element,
    set: (turns) => {
      thread.set(turns);
    },
    turns: () => thread.lines(),
    reveal: thread.reveal,
  };
};
