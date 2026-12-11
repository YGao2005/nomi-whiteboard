import type { DailyStartScreenShareFromStream } from "@daily-co/daily-js";

export interface DailyOptions {
  audioSource: MediaStreamTrack | boolean;
  video: boolean;
}

export interface DailyPort {
  join(url: string): Promise<void>;
  send(message: unknown): void;
  leave(): Promise<void>;
  setLocalAudio?(on: boolean): void;
  startScreenShare?(stream: MediaStream): Promise<void>;
  stopScreenShare?(): void;
  setLocalVideo?(on: boolean): void;
  onLocalVideo?(fn: (track: MediaStreamTrack | null) => void): void;
  onMessage(fn: (data: unknown) => void): void;
  onTrack(fn: (kind: "video" | "audio", track: MediaStreamTrack) => void): void;
  onError(fn: (message: string) => void): void;
  onLeft(fn: () => void): void;
}

export type DailyFactory = (options: DailyOptions) => Promise<DailyPort>;

export const realDaily: DailyFactory = async ({ audioSource, video }) => {
  const { default: Daily } = await import("@daily-co/daily-js");
  const call = Daily.createCallObject({
    audioSource,
    videoSource: video,
    subscribeToTracksAutomatically: true,
  });
  return {
    async join(url) {
      await call.join({
        url,
        userName: "learner",
        startVideoOff: !video,
        startAudioOff: audioSource === false,
      });
      await call.updateReceiveSettings({ "*": { video: { layer: 2 } } }).catch(() => undefined);
    },
    send(message) {
      call.sendAppMessage(message, "*");
    },
    setLocalAudio(on) {
      call.setLocalAudio(on);
    },
    startScreenShare(mediaStream) {
      const share: DailyStartScreenShareFromStream = { mediaStream };
      call.startScreenShare(share);
      return Promise.resolve();
    },
    stopScreenShare() {
      call.stopScreenShare();
    },
    setLocalVideo(on) {
      call.setLocalVideo(on);
    },
    onLocalVideo(fn) {
      const own = (event: unknown): boolean => {
        const { participant, track, type } = event as {
          participant?: { local?: boolean };
          track: MediaStreamTrack;
          type?: string;
        };
        return participant?.local === true && track.kind === "video" && type !== "screenVideo";
      };
      call.on("track-started", (event) => {
        if (own(event)) fn((event as { track: MediaStreamTrack }).track);
      });
      call.on("track-stopped", (event) => {
        if (own(event)) fn(null);
      });
    },
    async leave() {
      await call.leave().catch(() => undefined);
      await call.destroy().catch(() => undefined);
    },
    onMessage(fn) {
      call.on("app-message", (event) => {
        fn((event as { data?: unknown }).data);
      });
    },
    onTrack(fn) {
      call.on("track-started", (event) => {
        const { participant, track } = event as {
          participant?: { local?: boolean };
          track: MediaStreamTrack;
        };
        if (participant?.local) return;
        if (track.kind === "video" || track.kind === "audio") fn(track.kind, track);
      });
    },
    onLeft(fn) {
      call.on("left-meeting", () => {
        fn();
      });
      call.on("participant-left", (event) => {
        if (!(event as { participant?: { local?: boolean } }).participant?.local) fn();
      });
    },
    onError(fn) {
      call.on("error", (event) => {
        const e = event as { errorMsg?: string };
        fn(e.errorMsg ?? "daily error");
      });
    },
  };
};
