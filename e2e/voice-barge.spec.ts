import { expect, test } from "@playwright/test";
import { BARGE_WINDOW_MS, BARGE_WORDS, BargeGuard, type Cut } from "../src/voice/barge";
import { isEcho, tokens, type SaidLines } from "../src/voice/echo";
import { Transcript } from "../src/voice/transcript";

const NOMI: SaidLines = { current: "The cache sits near the reader.", before: "" };

const hear = (guard: BargeGuard, settled: string, pending: string, now = 0, said: SaidLines | null = NOMI) =>
  guard.judge(settled, pending, now, said);

const heard = (cut: Cut | null): string | null => {
  if (!cut) return null;
  return `${cut.settled} ${cut.pending}`.trim();
};

test.describe("the barge-in rule: three real words within four seconds cut Nomi, its own words and fillers never do", () => {
  test("the numbers are the Mac app's", () => {
    expect([BARGE_WORDS, BARGE_WINDOW_MS]).toEqual([3, 4000]);
  });

  test("three real words take the floor and become the person's turn", () => {
    const guard = new BargeGuard();
    expect(hear(guard, "", "why does")).toBeNull();
    expect(heard(hear(guard, "", "why does it sit there"))).toBe("why does it sit there");
  });

  test("Nomi's own words never cut it, however many arrive", () => {
    const guard = new BargeGuard();
    for (const said of [
      "the cache sits near the reader",
      "the cache sits",
      "near the reader",
      "sits near the",
    ]) {
      expect(hear(guard, "", said)).toBeNull();
    }
  });

  test("echo of lines that are already judged does not add up to a cut", () => {
    const guard = new BargeGuard();
    let said: SaidLines = { current: "The cache sits near the reader.", before: "" };
    expect(hear(guard, "the cache sits near the reader", "", 0, said)).toBeNull();
    said = { current: "Reads get faster there.", before: "The cache sits near the reader." };
    expect(hear(guard, "the cache sits near the reader reads get faster there", "", 0, said)).toBeNull();
    said = { current: "Writes go the long way round.", before: "Reads get faster there." };
    expect(
      hear(
        guard,
        "the cache sits near the reader reads get faster there writes go the long way round",
        "",
        0,
        said,
      ),
    ).toBeNull();
  });

  test("fillers and one or two words never cut a lesson", () => {
    const guard = new BargeGuard();
    for (const said of ["mm", "um uh", "hmm mhm huh", "wait", "wait what", "no"]) {
      expect(hear(guard, "", said)).toBeNull();
    }
  });

  test("single words far apart never add up to a cut, and words close together do", () => {
    const guard = new BargeGuard();
    expect(hear(guard, "okay", "", 1_000)).toBeNull();
    expect(hear(guard, "okay right", "", 7_000)).toBeNull();
    expect(hear(guard, "okay right sure", "", 13_000)).toBeNull();
    expect(heard(hear(guard, "okay right sure", "hold on please", 14_000))).toBe("sure hold on please");
  });

  test("a cut drops the echo that came before the person's first real word", () => {
    const first = new BargeGuard();
    expect(hear(first, "the cache sits near", "")).toBeNull();
    expect(heard(hear(first, "the cache sits near", "the reader wait why not"))).toBe("wait why not");
    const second = new BargeGuard();
    hear(second, "the cache sits near", "");
    hear(second, "the cache sits near wait why", "");
    expect(heard(hear(second, "the cache sits near wait why", "not"))).toBe("wait why not");
  });

  test("with nothing being said by Nomi, every word is real", () => {
    const guard = new BargeGuard();
    expect(heard(hear(guard, "", "the cache sits", 0, null))).toBe("the cache sits");
  });

  test("a new stream, shorter than the one before, starts the count again", () => {
    const guard = new BargeGuard();
    hear(guard, "one two", "", 0, null);
    expect(hear(guard, "", "three", 100, null)).toBeNull();
    expect(heard(hear(guard, "", "three four five", 200, null))).toBe("three four five");
  });
});

test.describe("echo: fillers, tokens and the line Nomi is saying", () => {
  test("punctuation and case do not matter, and a window of the line matches", () => {
    expect(tokens("Hello, WORLD! it's")).toEqual(["hello", "world", "its"]);
    expect(isEcho("sits NEAR", NOMI)).toBe(true);
    expect(isEcho("near sits", NOMI)).toBe(false);
    expect(isEcho("um", null)).toBe(true);
    expect(isEcho("...", null)).toBe(true);
    expect(isEcho("cache", null)).toBe(false);
  });
});

test.describe("transcript: finals add up, interims replace, and a rebase hides what came before", () => {
  test("settled grows by final results and pending is the latest guess", () => {
    const t = new Transcript();
    t.push(false, "why does");
    expect(t.view()).toEqual({ settled: "", pending: "why does" });
    t.push(true, "why does it");
    expect(t.view()).toEqual({ settled: "why does it", pending: "" });
    t.push(true, "sit there");
    expect(t.settled).toBe("why does it sit there");
    t.rebase();
    expect(t.view()).toEqual({ settled: "", pending: "" });
    t.push(false, "and");
    t.push(true, "and then");
    expect(t.view()).toEqual({ settled: "and then", pending: "" });
  });

  test("a cut keeps the words from the first real word and drops the leading echo", () => {
    const t = new Transcript();
    t.push(true, "the cache sits near wait why");
    t.push(false, "not");
    t.rebaseAt("the cache sits near ".length, 0);
    expect(t.view()).toEqual({ settled: "wait why", pending: "not" });
    t.rebaseAt(0, 2);
    expect(t.view()).toEqual({ settled: "sits near wait why", pending: "not" });
    t.rebaseAt(t.settled.length, 1);
    expect(t.view().pending).toBe("");
  });
});
