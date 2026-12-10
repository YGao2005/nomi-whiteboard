export interface DemoPrompt {
  label: string;
  topic: string;
}

const prompt = (text: string): DemoPrompt => ({ label: text, topic: text });

export const DEMO_PROMPTS: DemoPrompt[] = [
  prompt("How do supply and demand set a price?"),
  prompt("How does probability work with two dice?"),
  prompt("How does binary search work?"),
  prompt("Explain how an electric circuit works with a battery and a bulb"),
  prompt("How does the internet route a packet from my laptop to a website?"),
  prompt("Why is the sky blue?"),
  prompt("How do plate tectonics cause earthquakes and volcanoes?"),
  prompt("How does the Moon cause the tides?"),
];
