import { TavusCall, type CallOptions } from "../../src/tavus/call";
import type { DailyFactory } from "../../src/tavus/daily";
import type { TavusGateway } from "../../src/tavus/gateway";
import { TavusRelay, type LessonSide, type RelayOptions } from "../../src/tavus/relay";
import { TavusSpeaker, type SpeakerOptions } from "../../src/tavus/speaker";

export interface RigOptions {
  maxSeconds?: number;
  capSeconds?: number;
  speaker?: SpeakerOptions;
  relay?: RelayOptions;
  call?: Partial<CallOptions>;
}

type Message = { event_type: string; properties?: Record<string, unknown> };

export const makeRig = (options: RigOptions = {}) => {
  const log: string[] = [];
  const sent: Message[] = [];
  const lessonLog: string[] = [];
  const speechLog: string[] = [];
  let deliver: (data: unknown) => void = () => undefined;
  let drop: () => void = () => undefined;

  const gateway: TavusGateway = {
    start: () => {
      log.push("gateway:start");
      return Promise.resolve({
        conversationId: "c1",
        url: "https://room.test/r",
        maxSeconds: options.maxSeconds ?? 180,
      });
    },
    end: (id) => {
      log.push(`gateway:end:${id}`);
      return Promise.resolve();
    },
  };
  const daily: DailyFactory = () =>
    Promise.resolve({
      join: () => {
        log.push("daily:join");
        return Promise.resolve();
      },
      send: (message) => {
        sent.push(message as Message);
      },
      leave: () => {
        log.push("daily:leave");
        return Promise.resolve();
      },
      onMessage: (fn) => {
        deliver = fn;
      },
      onTrack: () => undefined,
      onError: () => undefined,
      onLeft: (fn) => {
        drop = fn;
      },
    });

  const call = new TavusCall({
    gateway,
    daily,
    ...(options.capSeconds === undefined ? {} : { capSeconds: options.capSeconds }),
    ...options.call,
  });
  const speaker = new TavusSpeaker(call, { ...options.speaker, onNote: (name) => speechLog.push(name) });
  const lesson: LessonSide = {
    talk: () => lessonLog.push("talk"),
    hear: (settled, pending) => lessonLog.push(`hear:${settled}|${pending}`),
    composing: () => lessonLog.push("composing"),
    stuck: () => lessonLog.push("stuck"),
  };
  const relay = new TavusRelay(call, speaker, lesson, options.relay);

  const pal = (event: string, properties: Record<string, unknown> = {}, inference = "i1") => {
    deliver({
      message_type: "conversation",
      event_type: event,
      conversation_id: "c1",
      inference_id: inference,
      properties: { role: "pal", ...properties },
    });
  };
  const user = (event: string, properties: Record<string, unknown> = {}) => {
    deliver({
      message_type: "conversation",
      event_type: event,
      conversation_id: "c1",
      properties: { role: "user", ...properties },
    });
  };
  const raw = (data: unknown) => {
    deliver(data);
  };
  const echoes = () =>
    sent.filter((m) => m.event_type === "conversation.echo").map((m) => String(m.properties?.["text"]));
  const interrupts = () => sent.filter((m) => m.event_type === "conversation.interrupt").length;

  return {
    drop: () => {
      drop();
    },
    call,
    speaker,
    relay,
    log,
    sent,
    lessonLog,
    speechLog,
    pal,
    user,
    raw,
    echoes,
    interrupts,
  };
};

export type Rig = ReturnType<typeof makeRig>;
