export interface MicLevel {
  read: () => number;
  dispose: () => void;
}

const GAIN = 5;

export const openMicLevel = (track: MediaStreamTrack): MicLevel | null => {
  if (typeof AudioContext === "undefined" || track.kind !== "audio") return null;
  try {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(new MediaStream([track])).connect(analyser);
    void context.resume().catch(() => undefined);
    const samples = new Float32Array(analyser.fftSize);
    return {
      read: () => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        return Math.min(1, Math.sqrt(sum / samples.length) * GAIN);
      },
      dispose: () => {
        void context.close().catch(() => undefined);
      },
    };
  } catch {
    return null;
  }
};
