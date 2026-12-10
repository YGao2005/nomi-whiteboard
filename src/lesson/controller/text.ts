const SPACE = /\p{White_Space}/u;
const RUNS = /\P{White_Space}+/gu;

export const words = (text: string): number => text.match(RUNS)?.length ?? 0;

export const wordIndex = (text: string, at: number): number =>
  words(text.slice(0, Math.min(Math.max(at, 0), text.length)));

export const offset = (text: string, word: number): number => {
  if (word <= 0) return 0;
  let count = 0;
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    const space = SPACE.test(text.charAt(i));
    if (!space && !inWord) {
      if (count === word) return i;
      count++;
    }
    inWord = !space;
  }
  return text.length;
};
