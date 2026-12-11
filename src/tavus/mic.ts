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

export type MicResult =
  { state: "ok"; track: MediaStreamTrack; camera: boolean } | { state: Exclude<MicState, "ok"> };

const audioOf = (stream: MediaStream): MediaStreamTrack | undefined => {
  for (const track of stream.getVideoTracks()) track.stop();
  return stream.getAudioTracks()[0];
};

export const askMic = async (
  devices: Devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices,
): Promise<MicResult> => {
  if (devices === undefined) return { state: "missing" };
  const both = await devices.getUserMedia({ audio: true, video: true }).catch(() => null);
  const withCamera = both ? audioOf(both) : undefined;
  if (withCamera) return { state: "ok", track: withCamera, camera: true };
  try {
    const track = audioOf(await devices.getUserMedia({ audio: true }));
    return track ? { state: "ok", track, camera: false } : { state: "missing" };
  } catch (error) {
    return { state: micStateOf(error) };
  }
};

export const promptsDone = async (
  permissions: Pick<Permissions, "query"> | undefined = (navigator as { permissions?: Permissions })
    .permissions,
): Promise<boolean> => {
  try {
    const [mic, camera] = await Promise.all([
      permissions?.query({ name: "microphone" }),
      permissions?.query({ name: "camera" }),
    ]);
    return mic?.state === "granted" && camera !== undefined && camera.state !== "prompt";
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
export const CONNECTING_TEXT = "Connecting...";
export const JOINING_TEXT = "Your tutor is joining...";
export const ALMOST_READY_TEXT = "Almost ready...";
