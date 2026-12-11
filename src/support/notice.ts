import "../ui/tokens.css";
import "./notice.css";
import { el } from "../ui/dom";
import { browserProblem, NOTICE_TITLE, noticeText } from "./browser";

const problem = browserProblem(navigator);

if (problem !== null) {
  const close = () => {
    notice.remove();
  };
  const notice = el(
    "div",
    {
      class: "nomi-support",
      attrs: { role: "alertdialog", "aria-labelledby": "nomi-support-title" },
      data: { problem },
    },
    el(
      "div",
      { class: "nomi-support-card" },
      el("h1", { class: "nomi-support-title", text: NOTICE_TITLE, attrs: { id: "nomi-support-title" } }),
      el("p", { class: "nomi-support-text", text: noticeText(problem) }),
      el("button", {
        class: "nomi-support-go",
        text: "Continue anyway",
        attrs: { type: "button" },
        on: { click: close },
      }),
    ),
  );
  document.body.append(notice);
}
