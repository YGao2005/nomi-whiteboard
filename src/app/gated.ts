import type { ModelSink, ModelTransport } from "../lesson/transport";

export const gated = (transport: ModelTransport, gate: Promise<unknown>): ModelTransport => {
  let open = false;
  void gate.then(() => {
    open = true;
  });
  return {
    ...(transport.complete ? { complete: transport.complete.bind(transport) } : {}),
    open: (call, sink) => {
      if (open) return transport.open(call, sink);
      const held: (() => void)[] = [];
      let live = true;
      const hold =
        <A extends unknown[]>(fn: (...args: A) => void) =>
        (...args: A) => {
          if (open) fn(...args);
          else
            held.push(() => {
              fn(...args);
            });
        };
      const waiting: ModelSink = {
        budget: hold((low: boolean) => {
          sink.budget(low);
        }),
        delta: hold((text: string) => {
          sink.delta(text);
        }),
        end: hold(() => {
          sink.end();
        }),
        fail: hold((error: Parameters<ModelSink["fail"]>[0]) => {
          sink.fail(error);
        }),
      };
      const cancel = transport.open(call, waiting);
      void gate.then(() => {
        if (live) for (const fn of held.splice(0)) fn();
      });
      return () => {
        live = false;
        cancel();
      };
    },
  };
};
