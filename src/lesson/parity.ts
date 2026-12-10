import { ManualClock } from "./clock";
import { LessonHost } from "./host";
import { ReplayTransport } from "./transport";
import type { Event, FakeLearner, Fixtures, LogLine, Plan } from "./types";

interface Setup {
  pace?: "now" | "quiet" | "speech";
  learner?: FakeLearner;
  line_ms?: number;
}

interface Script {
  setup: Setup;
  steps: { at: number; event: Event }[];
}

export const readScript = (text: string): Script => {
  const script: Script = { setup: {}, steps: [] };
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const value = JSON.parse(line) as { setup?: Setup; at?: number; event?: Event };
    if (value.setup) script.setup = value.setup;
    else if (value.event) script.steps.push({ at: value.at ?? 0, event: value.event });
  }
  return script;
};

export const runParity = (text: string, fixtures: Fixtures): LogLine[] => {
  const { setup, steps } = readScript(text);
  const clock = new ManualClock();
  const log: LogLine[] = [];
  const host = new LessonHost({
    clock,
    transport: new ReplayTransport({ fixtures, clock, lineMs: setup.line_ms ?? 200 }),
    view: () => ({ view: [0, 0, 1280, 720], focus: null }),
    onStep: (step) => log.push({ ...step, effects: [] }),
    onEffect: (effect) => log.at(-1)?.effects.push(effect),
    onAction: () => undefined,
    onFatal: (error) => {
      throw error;
    },
  });
  for (const { at, event } of steps) {
    clock.after(at, () => {
      if (event.type !== "start") {
        host.send(event);
        return;
      }
      host.start({
        kind: String(event["kind"]),
        concept: String(event["concept"]),
        conceptual: event["conceptual"] === true,
        plan: event["plan"] as Plan | undefined,
        pace: setup.pace ?? "now",
        learner: setup.learner ?? {},
      });
    });
  }
  clock.run();
  host.dispose();
  return log;
};
