import { TavusCall, type CallOptions } from "../../src/tavus/call";
import type { DailyFactory } from "../../src/tavus/daily";
import type { TavusGateway } from "../../src/tavus/gateway";

export interface RigOptions {
  maxSeconds?: number;
  capSeconds?: number;
  call?: Partial<CallOptions>;
}

type Message = { event_type: string; properties?: Record<string, unknown> };

export const makeRig = (options: RigOptions = {}) => {
  const log: string[] = [];
  const sent: Message[] = [];
  let deliver: (data: unknown) => void = () => undefined;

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
    });

  const call = new TavusCall({
    gateway,
    daily,
    ...(options.capSeconds === undefined ? {} : { capSeconds: options.capSeconds }),
    ...options.call,
  });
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

  return { call, log, sent, pal, user, raw, echoes, interrupts };
};

export type Rig = ReturnType<typeof makeRig>;
