export interface FakeMic {
  track: MediaStreamTrack;
  play: (file: string) => Promise<void>;
}

export const createFakeMic = (note: (name: string, detail?: string) => void): FakeMic => {
  const ctx = new AudioContext({ sampleRate: 48000 });
  const dest = ctx.createMediaStreamDestination();
  const silence = ctx.createConstantSource();
  silence.offset.value = 0;
  silence.connect(dest);
  silence.start();
  const buffers = new Map<string, AudioBuffer>();
  return {
    track: dest.stream.getAudioTracks()[0] as MediaStreamTrack,
    async play(file) {
      await ctx.resume();
      let buffer = buffers.get(file);
      if (!buffer) {
        buffer = await ctx.decodeAudioData(
          await (await fetch(`${import.meta.env.BASE_URL}${file}`)).arrayBuffer(),
        );
        buffers.set(file, buffer);
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(dest);
      note("voice:start", file);
      const ended = new Promise<void>((resolve) => {
        source.onended = () => {
          resolve();
        };
      });
      source.start();
      await ended;
      note("voice:end", file);
    },
  };
};
