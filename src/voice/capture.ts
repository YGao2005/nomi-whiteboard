export const SEND_RATE = 16_000;
export const CHUNK_SAMPLES = 1_600;

const WORKLET = `
class Downsample extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.ratio = sampleRate / options.processorOptions.target;
    this.size = options.processorOptions.chunk;
    this.out = new Int16Array(this.size);
    this.filled = 0;
    this.position = 0;
    this.last = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let n = 0; n < channel.length; n += 1) {
      const sample = channel[n];
      while (this.position < 1) {
        const value = this.last + (sample - this.last) * this.position;
        const clipped = Math.max(-1, Math.min(1, value));
        this.out[this.filled] = clipped < 0 ? clipped * 32768 : clipped * 32767;
        this.filled += 1;
        if (this.filled === this.size) {
          this.port.postMessage(this.out.buffer.slice(0));
          this.filled = 0;
        }
        this.position += this.ratio;
      }
      this.position -= 1;
      this.last = sample;
    }
    return true;
  }
}
registerProcessor("nomi-downsample", Downsample);
`;

export interface Capture {
  echoCancel: boolean;
  label: string;
  stop(): void;
}

export interface CaptureOptions {
  context: AudioContext;
  devices?: Pick<MediaDevices, "getUserMedia">;
  onChunk: (pcm: ArrayBuffer) => void;
  onConstraints?: (audio: MediaTrackConstraints) => void;
}

export const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export const startCapture = async (options: CaptureOptions): Promise<Capture> => {
  const devices = options.devices ?? navigator.mediaDevices;
  options.onConstraints?.(AUDIO_CONSTRAINTS);
  const stream = await devices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
  const track = stream.getAudioTracks()[0];
  if (!track) {
    for (const each of stream.getTracks()) each.stop();
    throw new DOMException("no audio track", "NotFoundError");
  }
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  try {
    await options.context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const source = options.context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(options.context, "nomi-downsample", {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    processorOptions: { target: SEND_RATE, chunk: CHUNK_SAMPLES },
  });
  node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
    options.onChunk(event.data);
  };
  source.connect(node);
  return {
    echoCancel: track.getSettings().echoCancellation === true,
    label: track.label,
    stop: () => {
      source.disconnect();
      node.port.onmessage = null;
      node.disconnect();
      for (const each of stream.getTracks()) each.stop();
    },
  };
};
