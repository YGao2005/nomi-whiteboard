import { canRenderWebgl } from "./host/webgl";

interface DemoPrompt {
  readonly text: string;
  readonly flat?: string;
}

const PROMPTS: readonly DemoPrompt[] = [
  { text: "Draw how a Tavus video avatar sees, hears and answers you on a call" },
  {
    text: "What does the DNA double helix look like in 3D?",
    flat: "What does the DNA double helix look like?",
  },
  {
    text: "How does a CPU's cache hierarchy work? Show it in 3D",
    flat: "How does a CPU's cache hierarchy work?",
  },
  {
    text: "How do the planets orbit the Sun? Show it in 3D",
    flat: "How do the planets orbit the Sun?",
  },
  { text: "How do the gears on a bicycle work?" },
];

export const demoPrompts = (webgl: boolean): readonly string[] =>
  PROMPTS.map((prompt) => (webgl ? prompt.text : (prompt.flat ?? prompt.text)));

export const DEMO_PROMPTS = demoPrompts(true);

export const startPrompts = (): readonly string[] => demoPrompts(canRenderWebgl());
