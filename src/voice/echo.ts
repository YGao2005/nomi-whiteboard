export const FILLERS: readonly string[] = ["um", "uh", "hmm", "mm", "mhm", "huh"];

export interface SaidLines {
  current: string;
  before: string;
}

export const tokens = (text: string): string[] =>
  text
    .split(/\s+/)
    .map((word) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((word) => word !== "");

const within = (line: string[], heard: string[]): boolean => {
  for (let at = 0; at + heard.length <= line.length; at += 1) {
    if (heard.every((word, n) => line[at + n] === word)) return true;
  }
  return false;
};

export const isEcho = (text: string, said: SaidLines | null): boolean => {
  const heard = tokens(text);
  if (heard.length === 0 || heard.every((word) => FILLERS.includes(word))) return true;
  if (!said) return false;
  return [said.current, said.before].some((line) => within(tokens(line), heard));
};

export interface Word {
  at: number;
  text: string;
}

export const wordsOf = (text: string): Word[] =>
  [...text.matchAll(/\S+/g)].map((found) => ({ at: found.index, text: found[0] }));

export const dropWords = (text: string, count: number): string => {
  const words = wordsOf(text);
  const next = words[count];
  return next === undefined ? "" : text.slice(next.at);
};
