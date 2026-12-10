import { load } from "../../src/lesson/brain";
import { RealClock } from "../../src/lesson/clock";
import { GatewayTransport } from "../../src/lesson/gateway";
import { LessonHost } from "../../src/lesson/host";
import type { ModelSink, ModelTransport } from "../../src/lesson/transport";
import type { Effect, ModelCall, Step } from "../../src/lesson/types";

export interface Drive {
  steps: Step[];
  effects: Effect[];
  host: LessonHost;
}

const withChat = (inner: ModelTransport): ModelTransport => ({
  open: (call: ModelCall, sink: ModelSink) =>
    inner.open({ ...call, chat: { role: "tutor", system: "You teach on a board.", user: "Start." } }, sink),
});

export const drive = async (url: string, code: string, until: (steps: Step[]) => boolean): Promise<Drive> => {
  await load();
  const steps: Step[] = [];
  const effects: Effect[] = [];
  const host = new LessonHost({
    clock: new RealClock(),
    transport: withChat(new GatewayTransport({ url, code })),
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
    concept: "caching",
    conceptual: true,
    pace: "now",
    learner: { background: ["caching"] },
  });
  for (let waited = 0; !until(steps) && waited < 5000; waited += 20) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  host.dispose();
  return { steps, effects, host };
};
