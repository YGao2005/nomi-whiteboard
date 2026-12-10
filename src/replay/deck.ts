import type { Slide } from "../host/messages";

export interface DeckSlide {
  title: string;
  slide: Slide;
}

export interface Deck {
  title: string;
  slides: DeckSlide[];
}

export const loadDeck = async (name: string): Promise<Deck> => {
  const response = await fetch(`${import.meta.env.BASE_URL}fixtures/${encodeURIComponent(name)}.json`);
  if (!response.ok) throw new Error(`the deck ${name} did not load: ${response.status.toString()}`);
  return (await response.json()) as Deck;
};
