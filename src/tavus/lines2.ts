export interface DrawCall {
  frame: "new" | "open";
  idea: string;
  terms: string[];
}

export interface AskCall {
  format: string;
  question: string;
  options?: string[];
}

export interface DoneCall {
  grade?: string;
  finished?: boolean;
}

const DRAWER_MS = 60_000;
const DRAWER_3D_MS = 120_000;
const THREE_D = /\b(3d|three-dimensional|rotate|rotates|rotating|cube|sphere|model|solid|orbit|view3d)\b/i;

export const normalize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const found = (heard: string, wanted: string, from: number): number => {
  const target = normalize(wanted);
  if (target === "") return -1;
  const at = heard.indexOf(target, from);
  if (at < 0) return -1;
  if (at > 0 && heard[at - 1] !== " ") return found(heard, wanted, at + 1);
  return at + target.length;
};

export const clean = (text: unknown): string =>
  typeof text === "string" ? text.replace(/[<>\n\r]+/g, " ").trim() : "";

const termName = (term: string, at: number, taken: string[]): string => {
  const word =
    clean(term)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(" ")[0] ?? "";
  const base = word === "" ? `t${(at + 1).toString()}` : word;
  return taken.includes(base) ? `${base}${(at + 1).toString()}` : base;
};

export const briefOf = (draw: DrawCall): string => {
  const names: string[] = [];
  draw.terms.forEach((term, at) => {
    names.push(termName(term, at, names));
  });
  return [
    `<brief frame="${draw.frame === "open" ? "open" : "new"}" title="your choice, 2 to 6 words">`,
    `show: ${clean(draw.idea)}`,
    ...draw.terms.map((term, at) => `- ${names[at] ?? ""} | ${clean(term)} | your choice`),
    "end: every term is drawn.",
    "</brief>",
  ].join("\n");
};

export const drawerLimit = (draw: DrawCall): number =>
  THREE_D.test([draw.idea, ...draw.terms].join(" ")) ? DRAWER_3D_MS : DRAWER_MS;

export const askLineOf = (ask: AskCall): string => {
  const options = (ask.options ?? []).map(clean).filter(Boolean).slice(0, 4);
  const format = ask.format === "type" ? "type" : options.length >= 2 ? "choice" : "talk";
  const body = format === "choice" ? options.map((o) => `<option>${o}</option>`).join("") : "";
  return `<ask format="${format}">${clean(ask.question)}${body}</ask>`;
};

export const doneLineOf = (done: DoneCall): string => {
  const grade =
    done.grade === "right" || done.grade === "partly" || done.grade === "wrong" ? done.grade : "null";
  return `<done grade="${grade}" finished="${done.finished === true ? "true" : "false"}"/>`;
};

export const parsed = (text: string | undefined): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export const drawOf = (data: Record<string, unknown>): DrawCall | null => {
  const draw = data as Partial<DrawCall>;
  if (!Array.isArray(draw.terms) || typeof draw.idea !== "string") return null;
  const terms = draw.terms.filter((t): t is string => typeof t === "string" && normalize(t) !== "");
  return terms.length === 0
    ? null
    : { frame: draw.frame === "open" ? "open" : "new", idea: draw.idea, terms };
};

export const termsOfBlock = (terms: string[], tags: string[]): number[] => {
  const wanted = terms.map(normalize);
  return [
    ...new Set(
      tags.flatMap((tag) => {
        const t = normalize(tag);
        const at = wanted.findIndex((w) => t !== "" && (w === t || w.includes(t) || t.includes(w)));
        return at < 0 ? [] : [at];
      }),
    ),
  ].sort((a, b) => a - b);
};

const TAG = /K\.tag\(\s*\w+\s*,\s*"([^"]+)"/g;

export const tagsOfBlock = (code: string): string[] => [...code.matchAll(TAG)].map((m) => m[1] ?? "");

export const termsIn = (sentence: string, terms: string[]): number[] => {
  const said = normalize(sentence);
  return terms.flatMap((term, at) => (found(said, term, 0) >= 0 ? [at] : []));
};

export interface TalkEvent {
  name: string;
  data: Record<string, unknown>;
}

export class TalkSse {
  private buffer = "";

  push(chunk: string): TalkEvent[] {
    this.buffer += chunk;
    const out: TalkEvent[] = [];
    for (let at = this.buffer.indexOf("\n\n"); at >= 0; at = this.buffer.indexOf("\n\n")) {
      const frame = this.buffer.slice(0, at);
      this.buffer = this.buffer.slice(at + 2);
      const event = this.frame(frame);
      if (event) out.push(event);
    }
    return out;
  }

  finish(): TalkEvent[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    const event = rest === "" ? null : this.frame(rest);
    return event ? [event] : [];
  }

  private frame(frame: string): TalkEvent | null {
    let name = "";
    let data = "";
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    const parsedData = parsed(data === "" ? "{}" : data);
    return name === "" || !parsedData ? null : { name, data: parsedData };
  }
}

export class Reveal {
  private said = "";
  private next = 0;
  private blocks: string[] = [];
  private done = false;

  constructor(readonly terms: string[]) {}

  get pushed(): number {
    return this.next;
  }

  get complete(): boolean {
    return this.done && this.next >= this.blocks.length;
  }

  keyOf(code: string): number | undefined {
    return termsOfBlock(this.terms, tagsOfBlock(code))[0];
  }

  termsOf(code: string): number[] {
    return termsOfBlock(this.terms, tagsOfBlock(code));
  }

  sentence(text: string): string[] {
    this.said = `${this.said} ${normalize(text)}`.trim();
    return this.due();
  }

  arrive(blocks: string[]): string[] {
    this.blocks = blocks;
    return this.due();
  }

  finish(): string[] {
    this.done = true;
    return this.due();
  }

  private due(): string[] {
    const out: string[] = [];
    for (let code = this.blocks[this.next]; code !== undefined; code = this.blocks[this.next]) {
      const key = this.keyOf(code);
      const seen = this.next === 0 || (key !== undefined && found(this.said, this.terms[key] ?? "", 0) >= 0);
      if (!seen && !this.done) break;
      out.push(code);
      this.next += 1;
    }
    return out;
  }
}

export interface Said {
  role: "user" | "assistant";
  content: string;
}

export const turnsOf = (talk: string[]): Said[] => {
  const turns: Said[] = [];
  for (const line of talk) {
    const nomi = /^Nomi:\s*/.exec(line);
    const person = /^Person:\s*/.exec(line);
    const role = nomi ? "assistant" : "user";
    const content = line.slice((nomi ?? person)?.[0].length ?? 0).trim();
    if (content === "") continue;
    const last = turns.at(-1);
    if (last?.role === role) last.content += ` ${content}`;
    else turns.push({ role, content });
  }
  return turns;
};
