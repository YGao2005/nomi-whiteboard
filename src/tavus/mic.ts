export type MicState = "ok" | "blocked" | "missing";

type Devices = Pick<MediaDevices, "getUserMedia"> | undefined;

const ask = async (devices: NonNullable<Devices>, video: boolean): Promise<void> => {
  const stream = await devices.getUserMedia({ audio: true, video });
  for (const track of stream.getTracks()) track.stop();
};

export const micStateOf = (error: unknown): Exclude<MicState, "ok"> => {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "missing";
};

export type MicResult = { state: "ok"; track: MediaStreamTrack } | { state: Exclude<MicState, "ok"> };

export const askMic = async (
  devices: Devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices,
): Promise<MicResult> => {
  if (devices === undefined) return { state: "missing" };
  try {
    const track = (await devices.getUserMedia({ audio: true })).getAudioTracks()[0];
    return track ? { state: "ok", track } : { state: "missing" };
  } catch (error) {
    return { state: micStateOf(error) };
  }
};

export const micGranted = async (
  permissions: Pick<Permissions, "query"> | undefined = (navigator as { permissions?: Permissions })
    .permissions,
): Promise<boolean> => {
  try {
    return (await permissions?.query({ name: "microphone" }))?.state === "granted";
  } catch {
    return false;
  }
};

export const probeMic = async (
  video = false,
  devices: Devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices,
): Promise<MicState> => {
  if (devices === undefined) return "missing";
  try {
    await ask(devices, video);
    return "ok";
  } catch (error) {
    const state = micStateOf(error);
    if (state === "blocked" || !video) return state;
  }
  try {
    await ask(devices, false);
    return "ok";
  } catch (error) {
    return micStateOf(error);
  }
};

export const NO_MIC_TEXT = "Nomi cannot hear you. Type your answer in the box.";
export const MIC_FIRST_TEXT =
  "Your browser will ask to use your microphone. Press Allow to talk with Nomi. You can also type.";
export const GETTING_READY_TEXT = "Getting your tutor ready. This takes about 10 seconds.";
