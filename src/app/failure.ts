import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { ModelCall } from "../lesson/types";
import type { DockState } from "../ui/dock/lesson-dock";

const clock = (at: Date): string => at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const nextMidnightUtc = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

export const demoLimitText = (resetAt?: number, now: Date = new Date()): string =>
  `Your invite has used today's lessons. You can start again at ${clock(resetAt === undefined ? nextMidnightUtc(now) : new Date(resetAt))}.`;

export const describeModelFailure = (message: string, limit: boolean, resetAt?: number): string => {
  if (limit) return `${demoLimitText(resetAt)} Or ask the person who sent your invite.`;
  const status = /HTTP (\d{3})/.exec(message)?.[1];
  if (status === "401") return "This invite code is not valid, or it has ended.";
  if (status === "403") return "The tutor is switched off for now.";
  if (status === "429") return "Too many requests right now. Wait a minute and try again.";
  if (status !== undefined) return "The tutor is not available right now. Try again in a minute.";
  if (/failed to fetch|network|load failed/i.test(message))
    return "Nomi lost its connection. Check that you are online, then try again.";
  return "The tutor did not answer. Try again in a moment.";
};

export interface ModelFailure {
  text: string;
  detail: string;
  limit: boolean;
  resetAt?: number;
}

export const tapFailures = (
  transport: ModelTransport,
  onFailure: (failure: ModelFailure) => void,
): ModelTransport => ({
  ...(transport.complete ? { complete: transport.complete.bind(transport) } : {}),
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
        onFailure({
          text: error.text ?? describeModelFailure(error.message, error.limit, error.resetAt),
          detail: error.message,
          limit: error.limit,
          ...(error.resetAt === undefined ? {} : { resetAt: error.resetAt }),
        });
        sink.fail(error);
      },
    }),
});

export const withoutUpgrade = (state: DockState, resetAt?: number): DockState =>
  state.notice?.button === "Upgrade"
    ? { ...state, notice: { ...state.notice, text: demoLimitText(resetAt), button: null } }
    : state;
