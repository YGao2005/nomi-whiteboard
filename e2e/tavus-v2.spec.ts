import { expect, test } from "@playwright/test";
import {
  askLineOf,
  briefOf,
  doneLineOf,
  drawerLimit,
  found,
  normalize,
  Reveal,
  TalkSse,
  termsIn,
  termsOfBlock,
  turnsOf,
} from "../src/tavus/lines2";
import { authorBrief, partOf, stepsOfBlocks } from "../src/tavus/steps";

const DRAW = {
  frame: "new" as const,
  idea: "a big gear drives a small gear",
  terms: ["Big gear", "small gear!", "big gear"],
};
const block = (name: string, tag: string) =>
  `thing("${name}", 2, (g, t) => { K.tag(g, "${tag}", [1, 2]); });\n`;

test("brief: the idea and one name per term, unique, one lowercase word", () => {
  const brief = briefOf(DRAW);
  expect(brief).toContain('<brief frame="new"');
  expect(brief).toContain("show: a big gear drives a small gear");
  expect(brief).toContain("- big | Big gear | your choice");
  expect(brief).toContain("- small | small gear! | your choice");
  expect(brief).toContain("- big3 | big gear | your choice");
  expect(briefOf({ ...DRAW, frame: "open" })).toContain('<brief frame="open"');
});

test("terms are found in a sentence on word edges, in any case", () => {
  const said = normalize("The Big, gear turns once.");
  expect(found(said, "big gear", 0)).toBeGreaterThan(0);
  expect(found(said, "ear turns", 0)).toBe(-1);
  expect(
    termsIn("The small gear spins and the big gear waits.", ["big gear", "small gear", "chain"]),
  ).toEqual([0, 1]);
  expect(normalize("  A, b!  c ")).toBe("a b c");
});

test("block terms: the tags of a block map to term numbers, and an unknown tag maps to none", () => {
  const terms = ["big gear", "small gear", "chain"];
  expect(termsOfBlock(terms, ["small gear", "Big gear"])).toEqual([0, 1]);
  expect(termsOfBlock(terms, ["the chain"])).toEqual([2]);
  expect(termsOfBlock(terms, ["pedal"])).toEqual([]);
});

test("reveal: the first block comes out at once, the others before the sentence that names their term, and the rest at the end", () => {
  const reveal = new Reveal(["big gear", "small gear", "chain"]);
  const blocks = [block("big", "big gear"), block("small", "small gear"), block("loose", "pedal")];
  expect(reveal.sentence("Gears trade speed for force.")).toEqual([]);
  expect(reveal.arrive(blocks.slice(0, 2))).toEqual([blocks[0]]);
  expect(reveal.sentence("The big gear turns once.")).toEqual([]);
  expect(reveal.sentence("The small gear turns four times.")).toEqual([blocks[1]]);
  expect(reveal.arrive(blocks)).toEqual([]);
  expect(reveal.complete).toBe(false);
  expect(reveal.finish()).toEqual([blocks[2]]);
  expect(reveal.complete).toBe(true);
});

test("reveal: a block that arrives late is pushed at once when its term was already said", () => {
  const reveal = new Reveal(["big gear", "small gear"]);
  reveal.sentence("The big gear turns once.");
  reveal.sentence("The small gear turns four times.");
  expect(reveal.arrive([block("big", "big gear")])).toEqual([block("big", "big gear")]);
  expect(reveal.arrive([block("big", "big gear"), block("small", "small gear")])).toEqual([
    block("small", "small gear"),
  ]);
});

test("talk stream: frames split across chunks become events, and a bad frame is skipped", () => {
  const sse = new TalkSse();
  const first = sse.push('event: say\ndata: {"text":"One."}\n\nevent: dr');
  expect(first).toEqual([{ name: "say", data: { text: "One." } }]);
  const next = sse.push(
    'aw\ndata: {"idea":"x","terms":["a"]}\n\nevent: x\ndata: nope\n\nevent: end\ndata: {}',
  );
  expect(next).toEqual([{ name: "draw", data: { idea: "x", terms: ["a"] } }]);
  expect(sse.finish()).toEqual([{ name: "end", data: {} }]);
});

test("ask and done lines: the model's calls become the lesson app's lines", () => {
  expect(askLineOf({ format: "choice", question: "Which turns faster?", options: ["Big", "Small"] })).toBe(
    '<ask format="choice">Which turns faster?<option>Big</option><option>Small</option></ask>',
  );
  expect(askLineOf({ format: "choice", question: "Why?", options: ["One"] })).toBe(
    '<ask format="talk">Why?</ask>',
  );
  expect(askLineOf({ format: "type", question: "Name it" })).toBe('<ask format="type">Name it</ask>');
  expect(doneLineOf({})).toBe('<done grade="null" finished="false"/>');
  expect(doneLineOf({ grade: "partly", finished: true })).toBe('<done grade="partly" finished="true"/>');
  expect(doneLineOf({ grade: "great" })).toBe('<done grade="null" finished="false"/>');
});

test("drawer limit: 3D asks get 120 s, others 60 s", () => {
  expect(drawerLimit(DRAW)).toBe(60_000);
  expect(drawerLimit({ ...DRAW, idea: "a cube that rotates" })).toBe(120_000);
  expect(drawerLimit({ ...DRAW, terms: ["the model", "orbit"] })).toBe(120_000);
});

test("turns: Nomi lines are the tutor's turns and Person lines are the learner's, never Nomi's own words as the user", () => {
  expect(turnsOf(["Nomi: Hi there.", "Nomi: What do you know?", "Person: not much", "Nomi: Fine."])).toEqual([
    { role: "assistant", content: "Hi there. What do you know?" },
    { role: "user", content: "not much" },
    { role: "assistant", content: "Fine." },
  ]);
  expect(turnsOf([])).toEqual([]);
});

test("steps: blocks group by the part prefix of their things, a step is complete when a later one starts, and labels come from tags", () => {
  const blocks = [
    'slide("t", 3, d); thing("s1_a", 2, (g) => { K.tag(g, "two strands", [1, 2]); });\n',
    'thing("s1_b", 2, (g) => {});\n',
    'thing("s2_c", 2, (g) => { K.tag(g, "base pairs", [1, 2]); });\n',
  ];
  const open = stepsOfBlocks(blocks, false);
  expect(open.map((s) => [s.k, s.blocks.length, s.complete])).toEqual([
    [1, 2, true],
    [2, 1, false],
  ]);
  expect(open[0]?.labels).toEqual(["two strands"]);
  expect(open[0]?.things).toEqual(["s1_a", "s1_b"]);
  expect(stepsOfBlocks(blocks, true).every((s) => s.complete)).toBe(true);
  expect(stepsOfBlocks(['thing("loose", 1, d);\n'], true)[0]?.k).toBe(1);
});

test("part and brief: the teach stage names its part, and the author brief asks for three parts on one slide", () => {
  expect(partOf("teach, part 2 of 3: no question yet")).toBe(2);
  expect(partOf("prime")).toBeNull();
  expect(authorBrief("DNA")).toContain("show: DNA");
  expect(authorBrief("DNA")).toContain("- s3 | part 3");
});

test("tags: a 3D place.tag label counts like a K.tag label", () => {
  const code =
    'thing("s1_x", 2, (g) => { place.tag(g, "two strands", p); K.tag(g, "base pairs", [1, 2]); });\n';
  expect(stepsOfBlocks([code], true)[0]?.labels).toEqual(["two strands", "base pairs"]);
  expect(termsOfBlock(["two strands", "base pairs"], ["two strands"])).toEqual([0]);
});
