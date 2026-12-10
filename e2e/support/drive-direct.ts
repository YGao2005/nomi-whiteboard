import { load } from "../../src/lesson/brain";
import { RealClock } from "../../src/lesson/clock";
import { DirectTransport } from "../../src/direct/anthropic";
import { LessonHost } from "../../src/lesson/host";
import type { ModelCall, Effect, Step } from "../../src/lesson/types";
import type { ModelSink, ModelTransport } from "../../src/lesson/transport";

export interface Driven {
  steps: Step[];
  effects: Effect[];
}

const withChat = (inner: ModelTransport, system: string, user: string): ModelTransport => ({
  open: (call: ModelCall, sink: ModelSink) =>
    inner.open({ ...call, chat: { role: "tutor", system, user } }, sink),
});

export const driveDirect = async (
  key: string,
  chat: { system: string; user: string },
  stop: string,
  waitMs: number,
): Promise<Driven> => {
  await load();
  const steps: Step[] = [];
  const effects: Effect[] = [];
  const host = new LessonHost({
    clock: new RealClock(),
    transport: withChat(new DirectTransport({ key }), chat.system, chat.user),
    view: () => ({ view: [0, 0, 1280, 720], focus: null }),
    onStep: (step) => steps.push(step),
    onEffect: (effect) => effects.push(effect),
    onAction: () => undefined,
    onFatal: (error) => {
      throw error;
    },
  });
  host.start({
    kind: "lesson",
    concept: "levers",
    conceptual: true,
    pace: "now",
    learner: { background: ["levers"] },
  });
  for (let waited = 0; !steps.some((step) => step.event.type === stop) && waited < waitMs; waited += 50) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  host.dispose();
  return { steps, effects };
};
