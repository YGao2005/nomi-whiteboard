import type { CallPort, TalkerFeed } from "./talker";

const BY_GRADE: Record<string, string> = { right: "happiness", partly: "neutral", wrong: "neutral" };
const GRADE = /grade="([^"]*)"/;

export const watchEmotion = (feed: Pick<TalkerFeed, "subscribe">, call: CallPort): (() => void) => {
  let shown = false;
  return feed.subscribe((event) => {
    if (event.event === "seg" && event.kind === "done") {
      const emotion = BY_GRADE[GRADE.exec(event.text ?? "")?.[1] ?? ""];
      if (emotion === undefined) return;
      shown = true;
      call.send("conversation.set_emotion", { emotion });
      return;
    }
    if (event.event === "turn" && event.cue !== true && shown) {
      shown = false;
      call.send("conversation.set_emotion", { emotion: "" });
    }
  });
};
