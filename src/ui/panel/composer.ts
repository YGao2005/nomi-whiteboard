import { el } from "../dom";
import { icon } from "../icons";

export interface ComposerProps {
  placeholder: string;
  onSend: (text: string) => void;
  onTyping?: (typing: boolean) => void;
  disabled?: boolean;
}

export interface Composer {
  element: HTMLElement;
  input: HTMLTextAreaElement;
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
  const element = el("div", { class: "nomi-composer" }, input, send);
  let typing = false;

  const ready = () => input.value.trim() !== "" && !input.disabled;

  const resize = () => {
    input.style.height = "auto";
    const line = parseFloat(getComputedStyle(input).lineHeight);
    input.style.height = `${Math.min(input.scrollHeight, line * MAX_LINES + 10).toString()}px`;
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
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      submit();
    }
  });
  send.addEventListener("click", submit);
  element.addEventListener("pointerdown", (event) => {
    if (event.target === element) {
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
