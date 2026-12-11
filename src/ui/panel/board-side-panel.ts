import { el } from "../dom";
import { icon } from "../icons";
import { PanelModel, coveredBy, placementOf, type PanelPolicy, type Placement } from "./model";

export interface SidePanelCardProps {
  title: string | HTMLElement;
  label: string;
  onClose: () => void;
  content: HTMLElement;
  composer?: HTMLElement;
}

export const createSidePanelCard = ({
  title,
  label,
  onClose,
  content,
  composer,
}: SidePanelCardProps): HTMLElement => {
  const close = el(
    "button",
    {
      class: "nomi-icon-button",
      attrs: { type: "button", "aria-label": "Close" },
      tip: "Close",
      data: { style: "square", size: "small" },
      on: { click: onClose },
    },
    icon("close", { size: "s" }),
  );
  const heading =
    typeof title === "string" ? el("h3", { class: "nomi-side-panel-title", text: title }) : title;
  return el(
    "section",
    { class: "nomi-side-panel-card", attrs: { "aria-label": label } },
    el("header", { class: "nomi-side-panel-header" }, heading, close),
    el("hr", { class: "nomi-hairline" }),
    el("div", { class: "nomi-side-panel-content" }, content),
    composer ? el("div", { class: "nomi-side-panel-composer" }, composer) : null,
  );
};

export interface BoardSidePanelProps {
  policy: PanelPolicy;
  title: string | HTMLElement;
  label: string;
  drawing: HTMLElement;
  content: HTMLElement;
  composer?: HTMLElement;
  model?: PanelModel;
  onCovered?: (width: number) => void;
}

export interface BoardSidePanel {
  element: HTMLElement;
  model: PanelModel;
  placement: () => Placement;
  setTitle: (title: string | HTMLElement) => void;
  destroy: () => void;
}

export const createBoardSidePanel = ({
  policy,
  title,
  label,
  drawing,
  content,
  composer,
  model = new PanelModel(),
  onCovered,
}: BoardSidePanelProps): BoardSidePanel => {
  const root = el("div", { class: "nomi-board-panel" });
  root.style.setProperty("--nomi-panel-width", `${policy.width.toString()}px`);
  const drawingSlot = el("div", { class: "nomi-board-panel-drawing" }, drawing);
  const slot = el("div", { class: "nomi-board-panel-slot" });
  const card = createSidePanelCard({
    title,
    label,
    onClose: () => {
      model.close();
    },
    content,
    ...(composer ? { composer } : {}),
  });
  slot.append(card);
  root.append(drawingSlot, slot);

  let placement: Placement = "beside";
  let covered = -1;

  const apply = () => {
    const shown = model.isShown(placement, policy);
    root.dataset["placement"] = placement;
    root.dataset["shown"] = String(shown);
    slot.inert = !shown;
    const next = coveredBy(policy, placement, shown);
    if (next !== covered) {
      covered = next;
      onCovered?.(next);
    }
  };

  const measure = () => {
    const width = root.clientWidth;
    if (width <= 0) return;
    placement = placementOf(policy, width);
    model.settle(placement, policy);
    apply();
  };

  const observer = new ResizeObserver(measure);
  observer.observe(root);
  const unsubscribe = model.subscribe(() => {
    apply();
    if (model.focusRequest) composer?.querySelector<HTMLElement>("textarea, input")?.focus();
  });
  slot.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && placement === "over") model.close();
  });
  apply();

  return {
    element: root,
    model,
    placement: () => placement,
    setTitle: (next) => {
      const header = card.querySelector(".nomi-side-panel-header");
      const current = header?.firstElementChild;
      const replacement =
        typeof next === "string" ? el("h3", { class: "nomi-side-panel-title", text: next }) : next;
      if (current) current.replaceWith(replacement);
    },
    destroy: () => {
      observer.disconnect();
      unsubscribe();
    },
  };
};
