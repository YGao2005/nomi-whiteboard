import type { Page } from "@playwright/test";
import { CORS } from "./mock-api";
import type { Answer, Script } from "./rehearse";

export interface Socket {
  url: string;
  frames: { silent: boolean; at: number }[];
  texts: string[];
  closed: boolean;
  send: (text: string, final: boolean) => void;
  raw: (message: Record<string, unknown>) => void;
  end: (code: number) => void;
}

export interface Rig {
  sockets: Socket[];
  speaks: { text: string; voice: string; at: number }[];
  constraints: () => Promise<MediaTrackConstraints[]>;
  constructed: () => Promise<{ url: string; protocols: string[] }[]>;
  fetched: () => Promise<{ text: string; aborted: boolean }[]>;
  loud: (on: boolean) => Promise<void>;
  say: (text: string, final?: boolean) => void;
}

export const KEEP_ALIVE = '{"type":"KeepAlive"}';

export const pcm = (ms: number): Buffer => Buffer.alloc(Math.round(ms * 48));

export const ticket =
  (over: Record<string, unknown> = {}): Script =>
  (path, n) =>
    path === "/speech/ticket"
      ? {
          status: 200,
          headers: { ...CORS, "content-type": "application/json" },
          body: JSON.stringify({ ticket: `ticket-${String(n)}`, expires_in: 30, max_seconds: 60, ...over }),
        }
      : undefined;

export const ticketRefused =
  (answer: Answer): Script =>
  (path) =>
    path === "/speech/ticket" ? answer : undefined;

export interface Speak {
  ms?: number;
  fail?: Answer;
  after?: (text: string) => void;
}

export const speak =
  (rig: Rig, options: Speak = {}): Script =>
  (path, _n, body) => {
    if (path !== "/speech/speak") return undefined;
    const asked = JSON.parse(body) as { text: string; voice: string };
    rig.speaks.push({ text: asked.text, voice: asked.voice, at: Date.now() });
    options.after?.(asked.text);
    if (options.fail) return options.fail;
    return {
      status: 200,
      headers: { ...CORS, "content-type": "application/octet-stream" },
      body: pcm(options.ms ?? 400),
    };
  };

export const dayLimitSocket = (resetAt: string) => ({
  type: "NomiRefused",
  status: 429,
  error: "rate_limited",
  limit: "daily_limit",
  reset_at: resetAt,
});

export interface RigOptions {
  aec?: boolean;
  refuse?: Record<string, unknown>;
  quiet?: boolean;
  inputLabel?: string;
  outputLabel?: string | null;
}

export const deepgram = async (page: Page, options: RigOptions = {}): Promise<Rig> => {
  const rig: Rig = {
    sockets: [],
    speaks: [],
    constraints: () =>
      page.evaluate(() => (window as unknown as { __constraints: MediaTrackConstraints[] }).__constraints),
    constructed: () =>
      page.evaluate(
        () => (window as unknown as { __sockets: { url: string; protocols: string[] }[] }).__sockets,
      ),
    fetched: () =>
      page.evaluate(
        () => (window as unknown as { __speakCalls: { text: string; aborted: boolean }[] }).__speakCalls,
      ),
    loud: (on) =>
      page.evaluate(
        (level) => {
          (window as unknown as { __tone: GainNode }).__tone.gain.value = level;
        },
        on ? 0.4 : 0,
      ),
    say: (text, final = false) => {
      rig.sockets.at(-1)?.send(text, final);
    },
  };
  await page.addInitScript(
    (set) => {
      const asked: MediaTrackConstraints[] = [];
      Object.assign(window, { __constraints: asked, __sockets: [], __speakCalls: [] });
      const logged = window as unknown as {
        __speakCalls: { text: string; aborted: boolean }[];
      };
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const target = input instanceof Request ? input.url : String(input);
        if (target.includes("/speech/speak") && typeof init?.body === "string") {
          const entry = { text: (JSON.parse(init.body) as { text: string }).text, aborted: false };
          logged.__speakCalls.push(entry);
          init.signal?.addEventListener("abort", () => {
            entry.aborted = true;
          });
        }
        return nativeFetch(input, init);
      };
      const devices = navigator.mediaDevices as unknown as {
        getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream>;
        enumerateDevices: () => Promise<Partial<MediaDeviceInfo>[]>;
        addEventListener?: () => void;
        removeEventListener?: () => void;
      };
      devices.addEventListener ??= () => undefined;
      devices.removeEventListener ??= () => undefined;
      devices.enumerateDevices = () =>
        Promise.resolve(
          set.outputLabel === null
            ? []
            : [{ kind: "audiooutput", deviceId: "default", label: set.outputLabel, groupId: "g" }],
        );
      const inner = devices.getUserMedia.bind(devices);
      devices.getUserMedia = async (constraints) => {
        if (constraints.video) return inner(constraints);
        if (typeof constraints.audio === "object") asked.push(constraints.audio);
        const context = new AudioContext();
        const tone = context.createOscillator();
        tone.frequency.value = 220;
        const level = context.createGain();
        level.gain.value = set.quiet ? 0 : 0.4;
        Object.assign(window, { __tone: level });
        const sink = context.createMediaStreamDestination();
        tone.connect(level);
        level.connect(sink);
        tone.start();
        await context.resume().catch(() => undefined);
        const track = sink.stream.getAudioTracks()[0];
        if (track) {
          const settings = track.getSettings.bind(track);
          track.getSettings = () => ({ ...settings(), echoCancellation: set.aec });
          Object.defineProperty(track, "label", { value: set.inputLabel });
        }
        return sink.stream;
      };
    },
    {
      aec: options.aec ?? true,
      quiet: options.quiet ?? false,
      inputLabel: options.inputLabel ?? "Fake Default Audio Input",
      outputLabel: options.outputLabel === undefined ? "Default - Speakers (Built-in)" : options.outputLabel,
    },
  );
  await page.routeWebSocket(/\/speech\/listen/, (ws) => {
    const socket: Socket = {
      url: ws.url(),
      frames: [],
      texts: [],
      closed: false,
      send: (text, final) => {
        ws.send(
          JSON.stringify({
            type: "Results",
            is_final: final,
            channel: { alternatives: [{ transcript: text }] },
          }),
        );
      },
      raw: (message) => {
        ws.send(JSON.stringify(message));
      },
      end: (code) => {
        void ws.close({ code });
      },
    };
    rig.sockets.push(socket);
    ws.onMessage((message) => {
      if (typeof message === "string") {
        socket.texts.push(message);
        return;
      }
      socket.frames.push({ silent: message.every((byte) => byte === 0), at: Date.now() });
    });
    ws.onClose(() => {
      socket.closed = true;
    });
    if (options.refuse) {
      socket.raw(options.refuse);
      void ws.close({ code: 4005 });
    }
  });
  await page.addInitScript(() => {
    const logged = window as unknown as { __sockets: { url: string; protocols: string[] }[] };
    const Native = window.WebSocket;
    window.WebSocket = new Proxy(Native, {
      construct(target, args: [string | URL, (string | string[])?]) {
        const [url, protocols] = args;
        logged.__sockets.push({
          url: String(url),
          protocols: protocols === undefined ? [] : Array.isArray(protocols) ? protocols : [protocols],
        });
        return Reflect.construct(target, args);
      },
    });
  });
  return rig;
};
