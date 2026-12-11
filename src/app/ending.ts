import { loopOf } from "../lesson/controller/circle";
import type { Chat } from "../lesson/types";
import type { ReportThing, Stroke } from "../host/messages";
import { el } from "../ui/dom";
import { icon } from "../ui/icons";

export type CheckItem =
  | { kind: "choice"; q: string; options: string[]; right: number; ok: string; no: string; topic: string }
  | { kind: "type"; q: string; answer: string; ok: string; topic: string }
  | { kind: "circle"; q: string; thing: string; ok: string; no: string; topic: string };

export type Mark = "solid" | "look" | "none";

export type Complete = (chat: Chat, signal: AbortSignal) => Promise<string>;

export const CHECK_WRITER = [
  "You write a 3-question check for a learner who just finished a short whiteboard lesson.",
  "Use only what the lesson covered. Reply with JSON only, no other words:",
  '{"items":[',
  '{"kind":"choice","q":"...","options":["...","...","..."],"right":0,"ok":"...","no":"...","topic":"..."},',
  '{"kind":"type","q":"In your own words: ...","answer":"...","ok":"...","topic":"..."},',
  '{"kind":"circle","q":"Circle the part of the board where ...","thing":"<one name from THINGS>","ok":"...","no":"...","topic":"..."}',
  "]}",
  "Each question has 15 words or fewer. ok and no are one short, gentle sentence each, never a score.",
  "topic names the idea in 3 to 6 words. If THINGS is empty, make the third item a second choice question.",
].join("\n");

export const GRADER = [
  "You check one short typed answer against the expected idea.",
  'Reply with JSON only: {"ok":true,"line":"..."}.',
  "ok is true when the answer has the main idea, even in other words. line is one short, gentle sentence, never a score.",
].join("\n");

const json = (text: string): unknown => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
};

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const itemOf = (raw: unknown, things: readonly string[]): CheckItem | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const q = str(item["q"]);
  const topic = str(item["topic"]) || q;
  const ok = str(item["ok"]) || "Yes, that's it.";
  if (q === "") return null;
  if (item["kind"] === "choice") {
    const options = Array.isArray(item["options"]) ? item["options"].map(str).filter(Boolean) : [];
    const right = typeof item["right"] === "number" ? item["right"] : -1;
    if (options.length < 2 || right < 0 || right >= options.length) return null;
    return { kind: "choice", q, options, right, ok, no: str(item["no"]) || "Not quite.", topic };
  }
  if (item["kind"] === "type") return { kind: "type", q, answer: str(item["answer"]), ok, topic };
  if (item["kind"] === "circle") {
    const thing = str(item["thing"]);
    if (!things.includes(thing)) return null;
    return { kind: "circle", q, thing, ok, no: str(item["no"]) || "Not quite. Look again.", topic };
  }
  return null;
};

export const writeCheck = async (
  complete: Complete,
  lesson: { topic: string; transcript: readonly string[]; things: readonly string[] },
  signal: AbortSignal,
): Promise<CheckItem[]> => {
  const text = await complete(
    {
      role: "fast",
      system: CHECK_WRITER,
      user: [
        `LESSON: ${lesson.topic}`,
        "TRANSCRIPT:",
        ...lesson.transcript.slice(-40),
        `THINGS: ${lesson.things.join(", ")}`,
      ].join("\n"),
    },
    signal,
  );
  const parsed = json(text) as { items?: unknown } | null;
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  return items.flatMap((raw) => {
    const item = itemOf(raw, lesson.things);
    return item ? [item] : [];
  });
};

export const gradeTyped = async (
  complete: Complete,
  item: Extract<CheckItem, { kind: "type" }>,
  answer: string,
  signal: AbortSignal,
): Promise<{ ok: boolean; line: string }> => {
  const text = await complete(
    {
      role: "fast",
      system: GRADER,
      user: `QUESTION: ${item.q}\nEXPECTED: ${item.answer}\nANSWER: ${answer}`,
    },
    signal,
  ).catch(() => "");
  const parsed = json(text) as { ok?: unknown; line?: unknown } | null;
  const ok = parsed?.ok === true;
  return { ok, line: str(parsed?.line) || (ok ? item.ok : "Not quite. Have another look at the board.") };
};

export const loopHits = (stroke: Stroke, thing: ReportThing | undefined): boolean => {
  const loop = loopOf(stroke.pts);
  if (!loop || !thing) return false;
  const xs = loop.map((point) => point[0]);
  const ys = loop.map((point) => point[1]);
  const box = thing.box;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return Math.min(...xs) <= cx && cx <= Math.max(...xs) && Math.min(...ys) <= cy && cy <= Math.max(...ys);
};

export interface EndingPorts {
  show: (node: HTMLElement) => void;
  complete: Complete | null;
  topic: string;
  transcript: () => readonly string[];
  things: () => readonly ReportThing[];
  pen: (on: boolean) => void;
  onStroke: (handler: ((stroke: Stroke) => void) | null) => void;
  onTyped: (handler: ((text: string) => void) | null) => void;
  save: () => Promise<boolean>;
  startNew: () => void;
  note?: (name: string, detail?: string) => void;
}

const TAGS: Record<Mark, string> = { solid: "Solid", look: "One more look", none: "Not checked" };

const button = (text: string, kind: "primary" | "secondary" | "ghost", onClick: () => void) =>
  el("button", {
    class: `${kind === "ghost" ? "nomi-ghost" : `nomi-${kind}-button`} nomi-control`,
    text,
    attrs: { type: "button" },
    on: { click: onClick },
  });

const feedback = (ok: boolean, text: string) =>
  el(
    "p",
    { class: `end-feedback ${ok ? "end-ok" : "end-no"}`, attrs: { role: "status" } },
    icon(ok ? "check" : "info", { size: "s" }),
    el("span", { text }),
  );

export const endCard = (
  ports: EndingPorts,
  head: string,
  rows: readonly { topic: string; mark: Mark }[] | null,
): HTMLElement => {
  const toast = el("p", { class: "end-saved", attrs: { role: "status" } });
  const save = button("Save the board as a picture", "primary", () => {
    void ports.save().then((saved) => {
      toast.textContent = saved
        ? "Saved. The picture is in your Downloads."
        : "There is nothing on the board to save yet.";
    });
  });
  save.prepend(icon("download", { size: "s" }));
  return el(
    "div",
    { class: "end-card", attrs: { "data-ending": rows ? "result" : "ended" } },
    el("p", { class: "end-head", text: head }),
    el("p", {
      class: "end-sub",
      text: rows
        ? `From ${rows.length.toString()} quick question${rows.length === 1 ? "" : "s"}. Nothing is scored.`
        : "Your board stays here. Move around it, or save it as a picture.",
    }),
    rows
      ? el(
          "div",
          { class: "end-rows" },
          ...rows.map((row) =>
            el(
              "div",
              { class: "end-row" },
              el("span", { text: row.topic }),
              el("span", { class: `end-tag end-tag-${row.mark}`, text: TAGS[row.mark] }),
            ),
          ),
        )
      : null,
    el(
      "div",
      { class: "end-actions" },
      save,
      button("Start something new", "secondary", () => {
        ports.startNew();
      }),
    ),
    toast,
  );
};

export const runEnding = async (ports: EndingPorts, capped: boolean): Promise<Mark[]> => {
  const note = ports.note ?? (() => undefined);
  const lead = capped ? "Our time is up. " : "";
  const controller = new AbortController();
  ports.show(
    el(
      "div",
      { class: "end-card", attrs: { "data-ending": "writing" } },
      el("p", { class: "end-label", text: `${lead}Before you go: 3 quick questions` }),
      el("p", { class: "end-sub", text: "Writing them from what we covered…" }),
    ),
  );
  const items = ports.complete
    ? await writeCheck(
        ports.complete,
        {
          topic: ports.topic,
          transcript: ports.transcript(),
          things: ports.things().map((thing) => thing.name),
        },
        controller.signal,
      ).catch(() => [])
    : [];
  note("check-items", items.map((item) => item.kind).join(","));
  if (items.length === 0) {
    ports.show(endCard(ports, capped ? "Our time is up" : "Session ended", null));
    return [];
  }
  const marks: Mark[] = items.map(() => "none");
  let skipped = false;
  for (const [index, item] of items.entries()) {
    if (skipped) break;
    const outcome = await new Promise<"next" | "skip">((resolve) => {
      const body = el("div", { class: "end-body" });
      const next = button(
        index === items.length - 1 ? "See where you are" : "Next question",
        "primary",
        () => {
          resolve("next");
        },
      );
      const actions = el("div", { class: "end-actions" });
      const done = (ok: boolean, line: string) => {
        marks[index] = ok ? "solid" : "look";
        body.append(feedback(ok, line));
        actions.replaceChildren(next);
        ports.pen(false);
        ports.onStroke(null);
        ports.onTyped(null);
        note("check-answer", `${item.kind}:${ok ? "ok" : "no"}`);
      };
      if (item.kind === "choice") {
        const rows = item.options.map((option, k) =>
          el("button", {
            class: "end-option",
            text: option,
            attrs: { type: "button" },
            on: {
              click: () => {
                for (const row of rows) row.disabled = true;
                rows[item.right]?.classList.add("end-right");
                if (k !== item.right) rows[k]?.classList.add("end-wrong");
                done(k === item.right, k === item.right ? item.ok : item.no);
              },
            },
          }),
        );
        body.append(el("div", { class: "end-options" }, ...rows));
      } else if (item.kind === "type") {
        body.append(
          el("p", { class: "end-hint" }, icon("keyboard", { size: "s" }), "Type your answer below."),
        );
        ports.onTyped((text) => {
          ports.onTyped(null);
          body.replaceChildren(el("p", { class: "end-heard" }, el("b", { text: "You " }), text));
          const graded = ports.complete
            ? gradeTyped(ports.complete, item, text, controller.signal)
            : Promise.resolve({ ok: false, line: "Not checked." });
          void graded.then((result) => {
            done(result.ok, result.ok ? result.line || item.ok : result.line);
          });
        });
      } else {
        body.append(
          el(
            "p",
            { class: "end-hint" },
            icon("toolDraw", { size: "s" }),
            "Draw a loop around it with your mouse or finger.",
          ),
        );
        ports.pen(true);
        ports.onStroke((stroke) => {
          if (!loopOf(stroke.pts)) return;
          const hit = loopHits(
            stroke,
            ports.things().find((thing) => thing.name === item.thing),
          );
          done(hit, hit ? item.ok : item.no);
        });
      }
      ports.show(
        el(
          "div",
          { class: "end-card", attrs: { "data-ending": `check-${(index + 1).toString()}` } },
          el(
            "div",
            { class: "end-label" },
            el("span", {
              text: `${index === 0 ? lead : ""}Before you go: ${(index + 1).toString()} of ${items.length.toString()}`,
            }),
            button("Skip the check", "ghost", () => {
              resolve("skip");
            }),
          ),
          el("p", { class: "end-question", text: item.q }),
          body,
          actions,
        ),
      );
    });
    if (outcome === "skip") skipped = true;
  }
  ports.pen(false);
  ports.onStroke(null);
  ports.onTyped(null);
  controller.abort();
  ports.show(
    endCard(
      ports,
      "Here's where you are",
      items.map((item, k) => ({ topic: item.topic, mark: marks[k] ?? "none" })),
    ),
  );
  return marks;
};
