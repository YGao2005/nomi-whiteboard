import type { VoiceMode } from "./app";

export const retryUrl = (current: string, topic: string, voice: VoiceMode, speech: boolean): URL => {
  const again = new URL(current);
  again.searchParams.set("topic", topic);
  again.searchParams.set("autostart", "1");
  if (voice !== "none") again.searchParams.set("voice", voice);
  if (speech) again.searchParams.set("speech", "1");
  return again;
};
