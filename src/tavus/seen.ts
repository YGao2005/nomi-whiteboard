import type { ModelTransport } from "../lesson/transport";

export const SEEN_HEADER =
  "SEEN AND HEARD: what Tavus notices on the call (the person's face and voice, and the shared board). These are notes, not the person's words. They can be late or wrong, and the person's words win. Use them only when they change how you teach: a mood note can change your pace or your next step. Never read them out, never tell the person how they feel, and never talk about how the person looks.";

export const seenBlock = (lines: readonly string[]): string =>
  lines.length === 0 ? "" : [SEEN_HEADER, ...lines].join("\n");

export const noted = (transport: ModelTransport, lines: () => readonly string[]): ModelTransport => ({
  ...(transport.complete ? { complete: transport.complete.bind(transport) } : {}),
  open: (call, sink) => {
    const block = seenBlock(lines());
    if (block === "" || !call.chat) return transport.open(call, sink);
    return transport.open({ ...call, chat: { ...call.chat, user: `${call.chat.user}\n\n${block}` } }, sink);
  },
});
