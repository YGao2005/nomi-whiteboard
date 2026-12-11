import { createGhostPen, textTarget } from "./ghost-pen";
import {
  joiningCard,
  onboard,
  playTour,
  slowCard,
  SLOW_JOIN_MS,
  tipLine,
  wantsTip,
  type Glow,
  type SessionKind,
  type TourPorts,
} from "./tour";

export interface OnboardingOptions {
  joined: Promise<void>;
  calling: boolean;
  kind: SessionKind;
  intro: HTMLElement;
  note: HTMLElement;
  shell: HTMLElement;
  say: (text: string) => void;
  voiceOnly: () => void;
  quietTips: (on: boolean) => void;
  storage?: Pick<Storage, "getItem" | "setItem">;
  wait?: (ms: number) => Promise<void>;
  onNote?: (name: string, detail?: string) => void;
}

export interface Onboarding {
  ready: Promise<void>;
  follow: (ui: { caption: string | null; questionOpen: boolean }) => void;
  replay: () => Promise<void>;
  touring: () => boolean;
  listening: () => boolean;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export const startOnboarding = (options: OnboardingOptions): Onboarding => {
  const storage = options.storage ?? localStorage;
  const wait = options.wait ?? sleep;
  const note = options.onNote ?? (() => undefined);
  const show = (node: HTMLElement | null) => {
    options.intro.replaceChildren(...(node ? [node] : []));
  };
  const ports: TourPorts = {
    show,
    say: options.say,
    glow: (what: Glow | null) => {
      if (what) options.shell.dataset["tourGlow"] = what;
      else delete options.shell.dataset["tourGlow"];
    },
    pen: createGhostPen(document.body, () => textTarget(document.querySelector(".slot-title"))),
    storage,
    wait,
  };
  let touring = false;
  let settled = false;
  let choice = "returning";
  let talked = false;
  let asked: "no" | "open" | "done" = "no";

  const join = async () => {
    if (!options.calling) return;
    show(joiningCard());
    let slow: ReturnType<typeof setTimeout> | undefined;
    const armSlow = () => {
      slow = setTimeout(() => {
        note("join-slow");
        show(
          slowCard(
            () => {
              show(joiningCard());
              armSlow();
            },
            () => {
              note("join-voice-only");
              options.voiceOnly();
            },
          ),
        );
      }, SLOW_JOIN_MS);
    };
    armSlow();
    await options.joined;
    clearTimeout(slow);
  };

  const ready = (async () => {
    options.quietTips(true);
    try {
      await join();
      touring = true;
      choice = await onboard(ports, options.kind);
      touring = false;
      note("onboarding", choice);
      settled = true;
      if (choice !== "skip") show(null);
    } finally {
      options.quietTips(false);
    }
  })();

  return {
    ready,
    follow: (ui) => {
      if (touring) return;
      if (!talked && (ui.caption !== null || ui.questionOpen)) {
        talked = true;
        show(null);
      }
      if (asked === "no" && ui.questionOpen) {
        asked = "open";
        if (wantsTip(storage, choice)) options.note.replaceChildren(tipLine(options.kind));
      } else if (asked === "open" && !ui.questionOpen) {
        asked = "done";
        options.note.replaceChildren();
      }
    },
    replay: async () => {
      if (touring) return;
      touring = true;
      note("tour-replay");
      await playTour(ports, "Close");
      show(null);
      touring = false;
    },
    touring: () => touring,
    listening: () => settled && !touring,
  };
};
