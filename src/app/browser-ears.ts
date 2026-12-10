import type { Ears, EarsHandlers } from "../lesson/controller/ports";

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  abort(): void;
}

interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

type Ctor = new () => Recognition;

const ctorOf = (): Ctor | null => {
  const scope = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
};

export const hasBrowserEars = (): boolean => ctorOf() !== null;

export class BrowserEars implements Ears {
  muted = false;
  private active: Recognition | null = null;

  start(on: EarsHandlers): boolean {
    const Recognizer = ctorOf();
    if (!Recognizer || this.muted) return false;
    this.stop();
    const recognition = new Recognizer();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = navigator.language;
    recognition.onresult = (event) => {
      if (this.active !== recognition) return;
      let settled = "";
      let pending = "";
      for (let n = 0; n < event.results.length; n += 1) {
        const result = event.results[n];
        const text = result?.[0]?.transcript ?? "";
        if (result?.isFinal) settled += text;
        else pending += text;
      }
      on.words(settled.trim(), pending.trim());
    };
    const end = () => {
      if (this.active !== recognition) return;
      this.active = null;
      on.ended();
    };
    recognition.onend = end;
    recognition.onerror = end;
    this.active = recognition;
    try {
      recognition.start();
    } catch {
      this.active = null;
      return false;
    }
    return true;
  }

  stop(): void {
    const recognition = this.active;
    this.active = null;
    recognition?.abort();
  }
}
