import { el } from "../ui/dom";
import { DEMO_PROMPTS, type DemoPrompt } from "../demo-prompts";
import { forgetKeys, hasKeys, loadKeys, saveKeys } from "../keys/store";
import { explainError, type Explained } from "./errors";
import { CODE_KEY, MODE_KEY, type Chosen } from "./handoff";
import { checkInvite, checkKeys, type Probes } from "./probe";

export interface StartOptions {
  onReady: (choice: Chosen) => void;
  probes?: Probes;
  prompts?: DemoPrompt[];
  storage?: Storage;
  session?: Storage;
  initialCode?: string | undefined;
}

const PRIVACY = "Your keys stay in this browser. They are sent only to Anthropic and Tavus, never to Nomi.";

type Mode = "invite" | "keys";

const field = (id: string, label: string, input: HTMLInputElement, hint?: Node): HTMLElement =>
  el(
    "div",
    { class: "start-field" },
    el("label", { class: "start-label", text: label, attrs: { for: id } }),
    input,
    hint,
  );

const textInput = (id: string, name: string, secret: boolean, placeholder: string): HTMLInputElement =>
  el("input", {
    class: "start-input",
    attrs: {
      id,
      name,
      type: secret ? "password" : "text",
      placeholder,
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
    },
  });

const link = (href: string, text: string): HTMLAnchorElement =>
  el("a", { class: "start-link", text, attrs: { href, target: "_blank", rel: "noopener noreferrer" } });

export const mountStart = (root: HTMLElement, options: StartOptions): void => {
  const storage = options.storage ?? localStorage;
  const session = options.session ?? sessionStorage;
  const prompts = options.prompts ?? DEMO_PROMPTS;
  const saved = loadKeys(storage);

  const fromLink = (options.initialCode ?? "") !== "";
  const code = textInput("start-code", "invite", true, "Paste your invite code");
  code.value = options.initialCode ?? session.getItem(CODE_KEY) ?? "";
  const anthropic = textInput("start-anthropic", "anthropic", true, "sk-ant-...");
  anthropic.value = saved.anthropic;
  const tavus = textInput("start-tavus", "tavus", true, "Your Tavus API key");
  tavus.value = saved.tavus;
  const topic = el("textarea", {
    class: "start-input start-topic",
    attrs: { id: "start-topic", name: "topic", rows: "2", placeholder: "What do you want to learn?" },
  });

  const status = el("p", { class: "start-status", attrs: { role: "status", "aria-live": "polite" } });
  const problem = el("div", { class: "start-problem", attrs: { role: "alert" } });
  problem.hidden = true;
  const go = el("button", { class: "start-go", text: "Start the lesson", attrs: { type: "button" } });
  const forget = el("button", {
    class: "start-forget",
    text: "Forget keys",
    attrs: { type: "button" },
    on: {
      click: () => {
        forgetKeys(storage);
        anthropic.value = "";
        tavus.value = "";
        status.textContent = "Keys removed from this browser.";
      },
    },
  });

  const tabs: Record<Mode, HTMLButtonElement> = {
    invite: el("button", {
      class: "start-tab",
      text: "Use an invite code",
      attrs: { type: "button", role: "tab" },
    }),
    keys: el("button", {
      class: "start-tab",
      text: "Use your own keys",
      attrs: { type: "button", role: "tab" },
    }),
  };
  const panels: Record<Mode, HTMLElement> = {
    invite: el(
      "div",
      { class: "start-panel", attrs: { role: "tabpanel" } },
      field("start-code", "Invite code", code),
      el("p", {
        class: "start-note",
        text: fromLink
          ? "Your invite link filled this in. Now pick a topic."
          : "The invite covers the AI and the video tutor.",
      }),
    ),
    keys: el(
      "div",
      { class: "start-panel", attrs: { role: "tabpanel" } },
      field(
        "start-anthropic",
        "Anthropic API key (the tutor's brain)",
        anthropic,
        el(
          "p",
          { class: "start-note" },
          link("https://console.anthropic.com/settings/keys", "Get a key"),
          " at console.anthropic.com.",
        ),
      ),
      field(
        "start-tavus",
        "Tavus API key (the tutor's face and voice)",
        tavus,
        el(
          "p",
          { class: "start-note" },
          link("https://platform.tavus.io/api-keys", "Get a key"),
          " at platform.tavus.io.",
        ),
      ),
      el("p", { class: "start-privacy", text: PRIVACY }, " ", forget),
    ),
  };

  const remembered = session.getItem(MODE_KEY);
  let mode: Mode = fromLink
    ? "invite"
    : remembered === "keys" || remembered === "invite"
      ? remembered
      : hasKeys(saved) && code.value === ""
        ? "keys"
        : "invite";
  const showMode = (next: Mode): void => {
    mode = next;
    session.setItem(MODE_KEY, next);
    for (const name of ["invite", "keys"] as const) {
      tabs[name].setAttribute("aria-selected", String(name === next));
      panels[name].hidden = name !== next;
    }
    problem.hidden = true;
  };
  for (const name of ["invite", "keys"] as const) {
    tabs[name].addEventListener("click", () => {
      showMode(name);
    });
  }

  const tablist = el("div", { class: "start-tabs", attrs: { role: "tablist" } }, tabs.invite, tabs.keys);
  tablist.hidden = fromLink;

  const chips = el(
    "div",
    { class: "start-chips", attrs: { "aria-label": "Suggested lessons" } },
    ...prompts.map((prompt) =>
      el("button", {
        class: "start-chip",
        text: prompt.label,
        attrs: { type: "button", title: prompt.topic },
        on: {
          click: () => {
            topic.value = prompt.topic;
            topic.focus();
          },
        },
      }),
    ),
  );

  const show = (found: Explained): void => {
    problem.replaceChildren(
      el("strong", { class: "start-problem-title", text: found.title }),
      el("span", { class: "start-problem-fix", text: found.fix }),
    );
    problem.hidden = false;
    status.textContent = "";
  };

  const submit = async (): Promise<void> => {
    const subject = topic.value.trim();
    problem.hidden = true;
    if (subject === "") {
      show({
        kind: "other",
        title: "Say what you want to learn.",
        fix: "Type a topic, or pick one of the suggestions.",
      });
      topic.focus();
      return;
    }
    go.disabled = true;
    try {
      if (mode === "invite") {
        const value = code.value.trim();
        if (value === "") {
          show({
            kind: "invite",
            title: "Paste your invite code first.",
            fix: "The person who invited you sent it.",
          });
          return;
        }
        status.textContent = "Checking your invite...";
        await checkInvite(value, options.probes);
        session.setItem(CODE_KEY, value);
        options.onReady({ mode: "invite", code: value, topic: subject });
        return;
      }
      const keys = { anthropic: anthropic.value.trim(), tavus: tavus.value.trim() };
      if (!hasKeys(keys)) {
        show({
          kind: "key",
          title: "Both keys are needed.",
          fix: "Paste an Anthropic key and a Tavus key. The video tutor needs the Tavus key.",
        });
        return;
      }
      status.textContent = "Checking your keys...";
      await checkKeys(keys, options.probes);
      saveKeys(keys, storage);
      options.onReady({ mode: "keys", keys, topic: subject });
    } catch (error) {
      show(explainError(error, mode === "invite" ? "gateway" : "anthropic"));
    } finally {
      go.disabled = false;
    }
  };
  go.addEventListener("click", () => {
    void submit();
  });

  const card = el(
    "main",
    { class: "start-card" },
    el("h1", { class: "start-title", text: "Learn anything on a whiteboard" }),
    el("p", {
      class: "start-lede",
      text: "Nomi is a tutor that talks with you and draws as it explains. Pick a way in, then pick a topic.",
    }),
    tablist,
    panels.invite,
    panels.keys,
    el(
      "div",
      { class: "start-field" },
      el("label", { class: "start-label", text: "Topic", attrs: { for: "start-topic" } }),
      topic,
    ),
    chips,
    problem,
    el("div", { class: "start-actions" }, go, status),
  );
  root.replaceChildren(card);
  showMode(mode);
};
