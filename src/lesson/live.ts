import { load } from "./brain";
import { RealClock } from "./clock";
import { GatewayTransport } from "./gateway";
import { LessonHost } from "./host";
import { loadPromptAssets } from "./prompt";

const params = (search: URLSearchParams) => ({
  gateway: search.get("gateway") ?? "",
  code: search.get("code") ?? "",
  concept: search.get("concept") ?? "caching",
  cancel: search.get("cancel") === "1",
});

export const runLive = async (root: HTMLElement, search: URLSearchParams): Promise<LessonHost | null> => {
  const { gateway, code, concept, cancel } = params(search);
  const set = (key: string, value: string) => {
    root.dataset[key] = value;
  };
  set("live", "starting");
  set("applies", "0");
  set("interrupt", "no");
  set("cancelled", "no");
  set("error", "");
  if (!gateway || !code) {
    set("live", "error");
    set("error", "set the gateway and code in the address, for example ?live=1&gateway=URL&code=CODE");
    return null;
  }
  await load();
  let applies = 0;
  let host: LessonHost | null = null;
  const next = new LessonHost({
    clock: new RealClock(),
    transport: new GatewayTransport({ url: gateway, code }),
    prompt: await loadPromptAssets(),
    view: () => ({ view: [0, 0, 1280, 720], focus: null }),
    onStep: (step) => {
      if (step.event.type === "stream_error" || step.event.type === "limit_reached") {
        set("live", "error");
        const reason = step.event["message"];
        set("error", typeof reason === "string" ? reason : step.event.type);
      }
      if (step.event.type === "stream_end") set("live", "done");
    },
    onEffect: (effect) => {
      if (effect.type === "apply") set("applies", String(++applies));
      if (effect.type === "cancel_stream") set("cancelled", "yes");
      if (effect.type === "narrate") {
        set("live", "streaming");
        if (cancel && host && root.dataset["interrupt"] === "no") {
          set("interrupt", "sent");
          host.send({ type: "interrupt" });
        }
      }
    },
    onAction: () => undefined,
    onFatal: (error) => {
      set("live", "error");
      set("error", error.message);
    },
  });
  host = next;
  next.start({
    kind: "lesson",
    concept,
    conceptual: true,
    pace: "now",
    learner: { background: [concept] },
  });
  return next;
};
