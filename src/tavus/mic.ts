export type MicState = "ok" | "blocked" | "missing";

type Devices = Pick<MediaDevices, "getUserMedia"> | undefined;

const ask = async (devices: NonNullable<Devices>, video: boolean): Promise<void> => {
  const stream = await devices.getUserMedia({ audio: true, video });
  for (const track of stream.getTracks()) track.stop();
};

const nameOf = (error: unknown): string => (error instanceof DOMException ? error.name : "");

export const probeMic = async (
  video = false,
  devices: Devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices,
): Promise<MicState> => {
  if (devices === undefined) return "missing";
  try {
    await ask(devices, video);
    return "ok";
  } catch (error) {
    const name = nameOf(error);
    if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
    if (!video) return "missing";
  }
  try {
    await ask(devices, false);
    return "ok";
  } catch (error) {
    const name = nameOf(error);
    return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "missing";
  }
};

export const NO_MIC_TEXT = "Nomi cannot hear you. Type your answer in the box.";
export const MIC_FIRST_TEXT =
  "Your browser will ask to use your microphone. Press Allow to talk with Nomi. You can also type.";
export const CONNECTING_TEXT = "Connecting your tutor...";
export const JOINING_TEXT = "Your tutor is joining...";
export const PLANNING_TEXT = "Nomi is planning your first drawing...";
