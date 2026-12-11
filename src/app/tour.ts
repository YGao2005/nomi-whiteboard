import { el } from "../ui/dom";
import { icon } from "../ui/icons";

export type SessionKind = "lesson" | "free";

export const TOUR_KEY = "nomi.tour";
export const TIP_KEY = "nomi.tour.tip";
export const OFFER_MS = 5000;
export const SLOW_JOIN_MS = 20_000;
export const FADE_MS = 400;

export const TOUR_BEATS = [
  { text: "Hi, I'm Nomi. Talk to me any time. Just speak.", ms: 3400 },
  { text: "You can draw on the board too.", ms: 2800 },
  { text: "And if something is confusing, circle it and ask me.", ms: 3800 },
] as const;

export const SKIP_LINE: Record<SessionKind, string> = {
  lesson: "OK, let's start. I'm drawing the first part now.",
  free: "OK, let's start. I'm sketching it now.",
};

export const TIP_LINE: Record<SessionKind, string> = {
  lesson: "Say your answer, pick one, or circle any part of the board to ask about it.",
  free: "Say your answer, or circle any part of the board to ask about it.",
};

export type Glow = "mic" | "draw";

export interface GhostPen {
  underline(): void;
  circle(): void;
  fade(): void;
  clear(): void;
}

export interface TourPorts {
  show: (node: HTMLElement | null) => void;
  say: (text: string) => void;
  glow: (what: Glow | null) => void;
  pen: GhostPen;
  storage: Pick<Storage, "getItem" | "setItem">;
  wait: (ms: number) => Promise<void>;
}

const button = (text: string, kind: "primary" | "secondary" | "ghost", onClick: () => void) =>
  el("button", {
    class: `${kind === "ghost" ? "nomi-ghost" : `nomi-${kind}-button`} nomi-control`,
    text,
    attrs: { type: "button" },
    on: { click: onClick },
  });

const line = (text: string, ...rest: (HTMLElement | null)[]) =>
  el(
    "div",
    { class: "tour-row" },
    el("div", { class: "tour-say" }, el("p", { class: "tour-line", text }), ...rest),
  );

export const joiningCard = (): HTMLElement =>
  el(
    "div",
    { class: "tour-row", attrs: { "data-tour": "joining" } },
    el(
      "div",
      { class: "tour-say" },
      el(
        "p",
        { class: "tour-line" },
        "Nomi is joining",
        el("span", { class: "tour-dots", attrs: { "aria-hidden": "true" } }, el("i"), el("i"), el("i")),
      ),
      el("p", { class: "tour-quiet", text: "This takes a few seconds." }),
    ),
  );

export const slowCard = (onWait: () => void, onVoice: () => void): HTMLElement => {
  const card = line(
    "This is taking longer than usual.",
    el(
      "div",
      { class: "tour-actions" },
      button("Keep waiting", "secondary", onWait),
      button("Go on with voice only", "ghost", onVoice),
    ),
  );
  card.dataset["tour"] = "slow";
  return card;
};

export const tipLine = (kind: SessionKind): HTMLElement =>
  el(
    "p",
    { class: "tour-tip", attrs: { "data-tour": "tip" } },
    icon("info", { size: "s" }),
    el("span", { text: TIP_LINE[kind] }),
  );

export const offerTour = (ports: TourPorts, auto = OFFER_MS): Promise<"tour" | "skip"> =>
  new Promise((resolve) => {
    let done = false;
    const pick = (choice: "tour" | "skip") => {
      if (done) return;
      done = true;
      resolve(choice);
    };
    const skip = button("Skip, just start", "primary", () => {
      pick("skip");
    });
    skip.classList.add("tour-fill");
    skip.style.setProperty("--tour-fill-ms", `${auto.toString()}ms`);
    const card = line(
      "Nomi is ready. Want a 10-second tour first?",
      el(
        "div",
        { class: "tour-actions" },
        button("Take the tour", "secondary", () => {
          pick("tour");
        }),
        skip,
      ),
    );
    card.dataset["tour"] = "offer";
    ports.show(card);
    void ports.wait(auto).then(() => {
      pick("skip");
    });
  });

export const playTour = async (ports: TourPorts, skipLabel: string): Promise<"done" | "skipped"> => {
  const run = { skipped: false };
  let wake: () => void = () => undefined;
  const woken = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const caption = el("p", { class: "tour-line" });
  const card = el(
    "div",
    { class: "tour-row", attrs: { "data-tour": "tour" } },
    el("div", { class: "tour-say" }, caption),
    button(skipLabel, "ghost", () => {
      run.skipped = true;
      wake();
    }),
  );
  ports.show(card);
  const steps: (() => void)[] = [
    () => {
      ports.glow("mic");
    },
    () => {
      ports.glow("draw");
      ports.pen.underline();
    },
    () => {
      ports.glow(null);
      ports.pen.circle();
    },
  ];
  for (const [index, beat] of TOUR_BEATS.entries()) {
    caption.textContent = beat.text;
    ports.say(beat.text);
    steps[index]?.();
    await Promise.race([ports.wait(beat.ms), woken]);
    if (run.skipped) break;
  }
  ports.glow(null);
  ports.pen.fade();
  if (!run.skipped) await ports.wait(FADE_MS);
  ports.pen.clear();
  return run.skipped ? "skipped" : "done";
};

export const onboard = async (
  ports: TourPorts,
  kind: SessionKind,
): Promise<"returning" | "tour" | "skip"> => {
  if (ports.storage.getItem(TOUR_KEY) !== null) return "returning";
  const choice = await offerTour(ports);
  ports.storage.setItem(TOUR_KEY, choice);
  if (choice === "tour") {
    await playTour(ports, "Skip, start my topic");
    return "tour";
  }
  ports.say(SKIP_LINE[kind]);
  const card = line(SKIP_LINE[kind]);
  card.dataset["tour"] = "skipped";
  ports.show(card);
  return "skip";
};

export const wantsTip = (storage: Pick<Storage, "getItem" | "setItem">, choice: string): boolean => {
  if (choice !== "skip" || storage.getItem(TIP_KEY) !== null) return false;
  storage.setItem(TIP_KEY, "shown");
  return true;
};
