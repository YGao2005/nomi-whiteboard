import { el } from "../ui/dom";
import { startPrompts } from "../demo-prompts";
import { forgetKeys, hasKeys, loadKeys, saveKeys, type Keys } from "../keys/store";
import { explainError, type Explained } from "./errors";
import { CODE_KEY, MODE_KEY, type Chosen } from "./handoff";
import { codeFrom } from "./link";
import { checkInvite, checkKeys, type Probes, type ServedVoice } from "./probe";
import { resetClock } from "./reset";

export interface StartOptions {
  onReady: (choice: Chosen) => void;
  code?: string | undefined;
  probes?: Probes;
  prompts?: readonly string[];
  storage?: Storage;
  session?: Storage;
}

export const PRIVACY =
  "Your voice and camera go to our video partner, Tavus. Please don't share private details.";

type Way =
  | { mode: "invite"; code: string; face?: boolean; voice?: ServedVoice; speech?: boolean }
  | { mode: "keys"; keys: Keys };

type LinkCase = "bad" | "missing" | "usedup" | "off" | "trouble";

const LINK_COPY = (): Record<
  Exclude<LinkCase, "trouble">,
  { title: string; text: string; paste: boolean }
> => ({
  bad: {
    title: "This link didn't work",
    text: "It may be cut off, or the invite has ended. Paste the whole link again, or ask the person who sent it for a new one.",
    paste: true,
  },
  missing: {
    title: "This link didn't work",
    text: "It is missing its invite. Paste the whole link from the message, or ask the person who sent it.",
    paste: true,
  },
  usedup: {
    title: "This invite is out of time for today",
    text: `It works again at ${resetClock()}. Or ask the person who sent it for a new link.`,
    paste: false,
  },
  off: {
    title: "The demo is switched off right now",
    text: "Nothing is wrong with your link. Try it again later.",
    paste: false,
  },
});

const caseOf = (found: Explained): LinkCase =>
  found.kind === "invite"
    ? "bad"
    : found.kind === "limit"
      ? "usedup"
      : found.kind === "off"
        ? "off"
        : "trouble";

const SVG = "http://www.w3.org/2000/svg";

const brokenLink = (): SVGSVGElement => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 220 120");
  svg.setAttribute("class", "start-broken");
  svg.setAttribute("aria-hidden", "true");
  const strokes: [string, string, number, number][] = [
    ["M92 46H62a22 22 0 0 0 0 44h30", "#E07B1F", 5, 100],
    ["M128 46h30a22 22 0 0 1 0 44h-30", "#2F6FD6", 5, 500],
    ["M70 68h22M128 68h22", "#1F1F1F", 5, 900],
    ["M110 26v10M96 30l5 8M124 30l-5 8M110 100v10M96 106l5-8M124 106l-5-8", "#A3A39E", 3, 1200],
  ];
  for (const [d, color, width, delay] of strokes) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    path.setAttribute("stroke", color);
    path.setAttribute("stroke-width", String(width));
    path.setAttribute("pathLength", "1");
    path.setAttribute("style", `--start-delay:${delay.toString()}ms`);
    svg.append(path);
  }
  return svg;
};

const button = (text: string, kind: "primary" | "secondary" | "ghost", onClick: () => void) =>
  el("button", {
    class: `start-button start-button-${kind}`,
    text,
    attrs: { type: "button" },
    on: { click: onClick },
  });

const topRow = (right?: string | null): HTMLElement =>
  el(
    "header",
    { class: "start-top" },
    el("span", { class: "start-mark" }, el("i", { attrs: { "aria-hidden": "true" } }), "Nomi"),
    right ? el("span", { class: "start-left", text: right }) : null,
  );

const keyField = (id: string, label: string, placeholder: string, value: string): HTMLInputElement => {
  const input = el("input", {
    class: "start-key",
    attrs: {
      id,
      type: "password",
      placeholder,
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
    },
  });
  input.value = value;
  return input;
};

export const mountStart = (root: HTMLElement, options: StartOptions): void => {
  const storage = options.storage ?? localStorage;
  const session = options.session ?? sessionStorage;
  const prompts = options.prompts ?? startPrompts();
  let way: Way | null = null;

  const show = (page: HTMLElement) => {
    root.replaceChildren(page);
  };

  const entry = (chosen: Way, lessonsLeft: number | null) => {
    way = chosen;
    session.setItem(MODE_KEY, chosen.mode);
    if (chosen.mode === "invite") session.setItem(CODE_KEY, chosen.code);
    const draft = el("textarea", {
      class: "start-draft",
      attrs: {
        rows: "2",
        placeholder: "Type anything you want to learn",
        "aria-label": "What do you want to learn?",
      },
    });
    const hint = el("span", { class: "start-hint" });
    const go = el("button", {
      class: "start-button start-button-primary start-button-big",
      text: "Start",
      attrs: { type: "button", disabled: "" },
    });
    let started = false;
    const begin = (topic: string) => {
      const text = topic.trim();
      if (started || text === "" || !way) return;
      started = true;
      for (const control of page.querySelectorAll("button, textarea")) control.setAttribute("disabled", "");
      options.onReady(
        way.mode === "invite"
          ? {
              mode: "invite",
              code: way.code,
              topic: text,
              ...(way.face === false ? { face: false } : {}),
              ...(way.voice === undefined ? {} : { voice: way.voice }),
              ...(way.speech === true ? { speech: true } : {}),
            }
          : { mode: "keys", keys: way.keys, topic: text },
      );
    };
    const sync = () => {
      const ready = draft.value.trim() !== "";
      go.disabled = !ready;
      hint.textContent = ready ? "Press Return or Start" : "";
    };
    draft.addEventListener("input", sync);
    draft.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      begin(draft.value);
    });
    go.addEventListener("click", () => {
      begin(draft.value);
    });
    const ask = el("div", { class: "start-ask" }, draft, el("div", { class: "start-ask-row" }, hint, go));
    draft.addEventListener("focus", () => {
      ask.classList.add("start-ask-focus");
    });
    draft.addEventListener("blur", () => {
      ask.classList.remove("start-ask-focus");
    });
    const left =
      chosen.mode === "invite" && lessonsLeft !== null
        ? `${lessonsLeft.toString()} ${lessonsLeft === 1 ? "session" : "sessions"} left on this invite`
        : null;
    const page = el(
      "div",
      { class: "start-entry", attrs: { "data-start": "entry" } },
      topRow(left),
      el(
        "main",
        { class: "start-col" },
        el("h1", { class: "start-h1", text: "What do you want to learn?" }),
        el("p", {
          class: "start-lede",
          text: "Nomi talks with you and draws on a whiteboard as it explains. Pick a topic, or type your own.",
        }),
        ask,
        el(
          "div",
          { class: "start-chips", attrs: { "aria-label": "Examples" } },
          ...prompts.map((topic) =>
            el("button", {
              class: "start-chip",
              text: topic,
              attrs: { type: "button" },
              on: {
                click: () => {
                  begin(topic);
                },
              },
            }),
          ),
        ),
      ),
    );
    show(page);
  };

  const sheetPage = (name: string, sheet: HTMLElement, foot?: HTMLElement) =>
    el("div", { class: "start-grid", attrs: { "data-start": name } }, topRow(), sheet, foot ?? null);

  const tryInvite = async (code: string, onFail: (found: Explained) => void) => {
    try {
      const status = await checkInvite(code, options.probes);
      entry(
        {
          mode: "invite",
          code,
          face: status.face,
          ...(status.voice === undefined ? {} : { voice: status.voice }),
          speech: status.speech,
        },
        status.lessonsLeft,
      );
    } catch (error) {
      onFail(explainError(error, "gateway"));
    }
  };

  const linkPage = (kind: LinkCase, code: string, found?: Explained) => {
    session.removeItem(MODE_KEY);
    const copy =
      kind === "trouble"
        ? { title: found?.title ?? "Nomi cannot connect right now.", text: found?.fix ?? "", paste: false }
        : LINK_COPY()[kind];
    const problem = el("p", { class: "start-problem", attrs: { role: "alert" } });
    problem.hidden = true;
    let action: HTMLElement;
    if (copy.paste) {
      const field = el("input", {
        class: "start-paste",
        attrs: {
          type: "text",
          placeholder: "Paste the link",
          "aria-label": "Paste the link",
          autocomplete: "off",
          spellcheck: "false",
        },
      });
      const open = button("Open", "primary", () => {
        void submit();
      });
      const submit = async () => {
        const pasted = codeFrom(field.value);
        if (pasted === "") {
          problem.textContent = "Paste the whole link from the message.";
          problem.hidden = false;
          field.focus();
          return;
        }
        open.setAttribute("disabled", "");
        problem.hidden = true;
        await tryInvite(pasted, (again) => {
          linkPage(caseOf(again), pasted, again);
        });
      };
      field.addEventListener("keydown", (event) => {
        if (event.key === "Enter") void submit();
      });
      action = el("div", { class: "start-paste-row" }, field, open);
    } else {
      const again = button("Try again", "secondary", () => {
        again.setAttribute("disabled", "");
        void tryInvite(code, (next) => {
          linkPage(caseOf(next), code, next);
        });
      });
      again.classList.add("start-button-big");
      action = el("div", { class: "start-acts start-acts-center" }, again);
    }
    show(
      sheetPage(
        "link",
        el(
          "section",
          { class: "start-sheet start-sheet-center", attrs: { "data-case": kind } },
          brokenLink(),
          el("h2", { class: "start-h2", text: copy.title }),
          copy.text ? el("p", { class: "start-text", text: copy.text }) : null,
          action,
          problem,
        ),
        button("Developer? Use your own keys", "ghost", () => {
          keysPage(kind, code, found);
        }),
      ),
    );
  };

  const keysPage = (backTo: LinkCase, code: string, found?: Explained) => {
    const saved = loadKeys(storage);
    const anthropic = keyField("start-anthropic", "Anthropic API key", "sk-ant-…", saved.anthropic);
    const tavus = keyField("start-tavus", "Tavus API key", "Tavus key", saved.tavus);
    const problem = el("div", { class: "start-problem", attrs: { role: "alert" } });
    problem.hidden = true;
    const say = (found: Explained) => {
      problem.replaceChildren(
        el("strong", { class: "start-problem-title", text: found.title }),
        el("span", { class: "start-problem-fix", text: found.fix }),
      );
      problem.hidden = false;
    };
    const status = el("p", { class: "start-status", attrs: { role: "status", "aria-live": "polite" } });
    const proceed = button("Continue", "primary", () => {
      void submit();
    });
    proceed.classList.add("start-button-big");
    const submit = async () => {
      const keys = { anthropic: anthropic.value.trim(), tavus: tavus.value.trim() };
      problem.hidden = true;
      if (!hasKeys(keys)) {
        say({
          kind: "key",
          title: "Both keys are needed.",
          fix: "Paste an Anthropic key and a Tavus key. The video tutor needs the Tavus key.",
        });
        return;
      }
      proceed.setAttribute("disabled", "");
      status.textContent = "Checking your keys…";
      try {
        await checkKeys(keys, options.probes);
        saveKeys(keys, storage);
        entry({ mode: "keys", keys }, null);
      } catch (error) {
        status.textContent = "";
        say(explainError(error, "anthropic"));
        proceed.removeAttribute("disabled");
      }
    };
    const back = button("Back", "ghost", () => {
      linkPage(backTo, code, found);
    });
    back.classList.add("start-button-big");
    const forget = hasKeys(saved)
      ? button("Forget keys", "ghost", () => {
          forgetKeys(storage);
          anthropic.value = "";
          tavus.value = "";
          status.textContent = "Keys removed from this browser.";
          forget?.remove();
        })
      : null;
    const label = (input: HTMLInputElement, text: string) =>
      el(
        "label",
        { class: "start-label", attrs: { for: input.id } },
        text,
        el("span", { class: "start-key-box" }, input),
      );
    show(
      sheetPage(
        "keys",
        el(
          "section",
          { class: "start-sheet" },
          el("h2", { class: "start-h2", text: "Use your own keys" }),
          el("p", {
            class: "start-text",
            text: "They stay in this browser and go only to Anthropic and Tavus.",
          }),
          label(anthropic, "Anthropic API key"),
          label(tavus, "Tavus API key"),
          problem,
          el("div", { class: "start-acts" }, proceed, back, forget),
          status,
        ),
      ),
    );
  };

  const saved = loadKeys(storage);
  const code = options.code ?? session.getItem(CODE_KEY) ?? "";
  if (code !== "") {
    show(sheetPage("checking", el("p", { class: "start-status", text: "Opening your invite…" })));
    void tryInvite(code, (found) => {
      if (caseOf(found) === "bad") session.removeItem(CODE_KEY);
      linkPage(caseOf(found), code, found);
    });
    return;
  }
  if (session.getItem(MODE_KEY) === "keys" && hasKeys(saved)) {
    entry({ mode: "keys", keys: saved }, null);
    return;
  }
  linkPage("missing", "");
};
