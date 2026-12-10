import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { ModelCall } from "../lesson/types";
import type { DockState } from "../ui/dock/lesson-dock";

const resetTime = (now: Date): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

export const demoLimitText = (now: Date = new Date()): string =>
  `Today's demo lessons are used up. They reset at ${resetTime(now)}.`;

export const describeModelFailure = (message: string, limit: boolean): string => {
  if (limit) return `${demoLimitText()} Or ask the person who shared the link.`;
  const status = /HTTP (\d{3})/.exec(message)?.[1];
  if (status === "401") return "This invite code is not valid, or it has ended.";
  if (status === "403") return "The tutor is switched off for now.";
  if (status === "429") return "Too many requests right now. Wait a minute and try again.";
  if (status !== undefined) return "The tutor is not available right now. Try again in a minute.";
  if (/failed to fetch|network|load failed/i.test(message)) return "No network connection to the tutor.";
  return "The tutor did not answer. Try again in a moment.";
};

export const tapFailures = (
  transport: ModelTransport,
  onFailure: (text: string, message: string) => void,
): ModelTransport => ({
  open: (call: ModelCall, sink: ModelSink) =>
    transport.open(call, {
      ...sink,
      budget: (low) => {
        sink.budget(low);
      },
      delta: (text) => {
        sink.delta(text);
      },
      end: () => {
        sink.end();
      },
      fail: (error) => {
        onFailure(describeModelFailure(error.message, error.limit), error.message);
        sink.fail(error);
      },
    }),
});

export const withoutUpgrade = (state: DockState): DockState =>
  state.notice?.button === "Upgrade"
    ? { ...state, notice: { ...state.notice, text: demoLimitText(), button: null } }
    : state;
