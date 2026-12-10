export interface DemoPrompt {
  label: string;
  topic: string;
}

export const DEMO_PROMPTS: DemoPrompt[] = [
  {
    label: "Why the American colonists wanted independence",
    topic: "Why did the American colonists want independence from Britain?",
  },
  { label: "How photosynthesis works", topic: "How does photosynthesis turn sunlight into food?" },
  { label: "How a solar eclipse happens", topic: "Why does a solar eclipse happen, and why is it rare?" },
  { label: "How the heart pumps blood", topic: "How does the human heart pump blood around the body?" },
  { label: "What a lever is", topic: "How do levers make work easier?" },
  { label: "The water cycle", topic: "How does water move between the sea, the sky and the land?" },
  { label: "Why the seasons change", topic: "Why do we have seasons?" },
  { label: "How the Roman Empire grew", topic: "How did Rome grow from a small city into an empire?" },
];
