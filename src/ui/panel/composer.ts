import { el } from "../dom";
import { icon } from "../icons";

export interface ComposerProps {
  placeholder: string;
  onSend: (text: string) => void;
  onTyping?: (typing: boolean) => void;
  disabled?: boolean;
  variant?: "panel" | "dock";
  maxLines?: number;
  onEscape?: () => void;
}

export interface Composer {
  element: HTMLElement;
  input: HTMLTextAreaElement;
  value: () => string;
  focus: () => void;
  setPlaceholder: (text: string) => void;
  setDisabled: (disabled: boolean) => void;
  clear: () => void;
}

const MAX_LINES = 6;

export const createComposer = ({
  placeholder,
  onSend,
  onTyping,
  disabled = false,
  variant = "panel",
  maxLines = MAX_LINES,
  onEscape,
}: ComposerProps): Composer => {
  const input = el("textarea", {
    class: "nomi-composer-input",
    attrs: { rows: "1", placeholder, "aria-label": placeholder, enterkeyhint: "send" },
  });
  const send = el(
    "button",
    { class: "nomi-send-button", attrs: { type: "button", "aria-label": "Send", title: "Send" } },
    icon("send"),
  );
  const field = variant === "dock" ? el("div", { class: "nomi-composer-field" }, input, send) : null;
  const element = field
    ? el("div", { class: "nomi-composer", data: { variant } }, field)
    : el("div", { class: "nomi-composer", data: { variant } }, input, send);
  let typing = false;

  const ready = () => input.value.trim() !== "" && !input.disabled;

  const resize = () => {
    input.style.height = "auto";
    const line = parseFloat(getComputedStyle(input).lineHeight);
    input.style.height = `${Math.min(input.scrollHeight, line * maxLines + 10).toString()}px`;
  };

  const refresh = () => {
    send.dataset["ready"] = String(ready());
    send.disabled = !ready();
    element.dataset["filled"] = String(input.value !== "");
    resize();
    const now = input.value !== "";
    if (now !== typing) {
      typing = now;
      onTyping?.(now);
    }
  };

  const submit = () => {
    if (!ready()) return;
    const text = input.value.trim();
    input.value = "";
    refresh();
    onSend(text);
  };

  input.addEventListener("input", refresh);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      onEscape();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submit();
    }
  });
  send.addEventListener("click", submit);
  element.addEventListener("pointerdown", (event) => {
    if (event.target === element || event.target === field) {
      event.preventDefault();
      input.focus();
    }
  });

  const setDisabled = (value: boolean) => {
    input.disabled = value;
    element.dataset["disabled"] = String(value);
    refresh();
  };
  setDisabled(disabled);

  return {
    element,
    input,
    value: () => input.value,
    focus: () => {
      input.focus();
    },
    setPlaceholder: (text) => {
      input.placeholder = text;
      input.setAttribute("aria-label", text);
    },
    setDisabled,
    clear: () => {
      input.value = "";
      refresh();
    },
  };
};
