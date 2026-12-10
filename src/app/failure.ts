import type { ModelSink, ModelTransport } from "../lesson/transport";
import type { ModelCall } from "../lesson/types";

export const describeModelFailure = (message: string, limit: boolean): string => {
  if (limit) return "The daily limit for this invite is used up. Try again tomorrow.";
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
