export type MicState = "ok" | "blocked" | "missing";

export type MicResult = { state: "ok"; track: MediaStreamTrack } | { state: "blocked" | "missing" };

type Devices = Pick<MediaDevices, "getUserMedia"> | undefined;

export const micStateOf = (error: unknown): Exclude<MicState, "ok"> => {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "missing";
};

export const askMic = async (
  devices: Devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices,
): Promise<MicResult> => {
  if (devices === undefined) return { state: "missing" };
  try {
    const stream = await devices.getUserMedia({ audio: true });
    const track = stream.getAudioTracks()[0];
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
    const status = await permissions?.query({ name: "microphone" });
    return status?.state === "granted";
  } catch {
    return false;
  }
};
