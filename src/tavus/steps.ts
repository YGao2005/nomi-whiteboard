export interface Step {
  k: number;
  blocks: string[];
  things: string[];
  labels: string[];
  complete: boolean;
}

const CODE = /```js\n([\s\S]*?)```/g;
const THING = /thing\(\s*"([^"]+)"/g;
const TAG = /\.tag\(\s*\w+\s*,\s*"([^"]+)"/g;
const PREFIX = /^s(\d+)_/;

export const blocksOf = (text: string): string[] => [...text.matchAll(CODE)].map((m) => m[1] ?? "");

export const thingsOf = (code: string): string[] => [...code.matchAll(THING)].map((m) => m[1] ?? "");

export const labelsOf = (code: string): string[] => [...code.matchAll(TAG)].map((m) => m[1] ?? "");

export const stepOf = (code: string): number | null => {
  for (const name of thingsOf(code)) {
    const found = PREFIX.exec(name);
    if (found) return Number(found[1]);
  }
  return null;
};

export const stepsOfBlocks = (blocks: string[], finished: boolean): Step[] => {
  const steps: Step[] = [];
  let k = 1;
  for (const code of blocks) {
    k = stepOf(code) ?? k;
    let step = steps.find((s) => s.k === k);
    if (!step) {
      step = { k, blocks: [], things: [], labels: [], complete: false };
      steps.push(step);
    }
    step.blocks.push(code);
    step.things.push(...thingsOf(code));
    step.labels.push(...labelsOf(code));
  }
  const last = steps.at(-1)?.k ?? 0;
  for (const step of steps) step.complete = finished || step.k < last;
  return steps.sort((a, b) => a.k - b.k);
};

export const partOf = (stage: unknown): number | null => {
  const found = typeof stage === "string" ? /^teach, part (\d+)/i.exec(stage) : null;
  return found ? Number(found[1]) : null;
};

export const authorBrief = (topic: string): string =>
  [
    '<brief frame="new" title="your choice, 2 to 6 words">',
    `show: ${topic.replace(/[<>\n\r]+/g, " ").trim()}`,
    "- s1 | part 1 | your choice",
    "- s2 | part 2 | your choice",
    "- s3 | part 3 | your choice",
    "end: the three parts are drawn on one slide.",
    "</brief>",
  ].join("\n");

export const AUTHOR_RULE =
  'The tutor teaches this topic in three parts, with ONE picture that grows on one slide. You choose the slide title, the layout, 3D or 2D, and real pictures (`K.picture`, `K.image`) over boxes. Draw the real thing, rich and exact, like 3Blue1Brown. Write the parts in order, each as one or more blocks. Part 1 shows the main object only: its first block calls `slide(` and draws that one object small and fast, so ink starts within seconds. Part 2 adds the next piece into the same picture. Part 3 adds the last. Name every `thing` with the prefix of its part, then one lowercase word: `thing("s1_strand", ...)`, `thing("s2_rung", ...)`. Label each thing with a `K.tag` of 1 to 4 plain words, the term the tutor will say; at most two labels per part. Never redraw an earlier part: later parts only add.';
