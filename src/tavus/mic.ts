export type MicState = "ok" | "blocked" | "missing";

type Devices = Pick<MediaDevices, "getUserMedia"> | undefined;

export const probeMic = async (
  devices: Devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices,
): Promise<MicState> => {
  if (devices === undefined) return "missing";
  try {
    const stream = await devices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return "ok";
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "missing";
  }
};

export const NO_MIC_TEXT = "Nomi cannot hear you. Type your answer in the box.";
export const MIC_FIRST_TEXT =
  "Your browser will ask to use your microphone. Press Allow to talk with Nomi. You can also type.";
export const GETTING_READY_TEXT = "Getting your tutor ready. This takes about 10 seconds.";
