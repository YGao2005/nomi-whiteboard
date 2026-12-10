export type LessonStatus =
  "none" | "listening" | "muted" | "thinking" | "drawing" | "talking" | "waiting" | "yourTurn" | "paused";

export const STATUS_LABELS: Record<LessonStatus, string> = {
  none: "",
  listening: "Listening",
  muted: "Muted",
  thinking: "Nomi is thinking",
  drawing: "Nomi is drawing",
  talking: "Nomi is talking",
  waiting: "Your turn",
  yourTurn: "Your turn",
  paused: "Paused",
};
