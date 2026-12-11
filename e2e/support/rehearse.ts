import { expect, type Page, type Route } from "@playwright/test";
import { open, rig } from "./entry";
import { CORS } from "./mock-api";

export const GW = "https://gw.test/demo";
export const RESET = new Date(Date.now() + 5 * 3600_000);
export const RESET_CLOCK = RESET.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const FACE_ENDED = "The video time is up. The lesson goes on with voice only.";

export const LESSON = [
  "say: A vaccine shows your body a harmless piece of a germ.",
  "```js",
  'slide("Practice run", 3, (g, t) => { K.tag(g, "vaccine", [300, 360]); });',
  'thing("germ", 2, (g, t) => { g.strokeStyle = "#d1453b"; g.lineWidth = 5; g.beginPath(); g.arc(1000, 360, 80, 0, 7); g.stroke(); });',
  "```",
  "say: Your body learns its shape.",
  '<ask format="choice">After the practice run, what is your body ready to do?<option>Spot the real germ fast</option><option>Make more germs</option></ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");
export const VOICE_ONLY = 'say: Voice only now.\n<done grade="null" finished="false"/>\n';

export type Answer = Parameters<Route["fulfill"]>[0];
export type Script = (path: string, n: number, body: string) => Answer | undefined;

export interface Seen {
  path: string;
  body: string;
}

export const refusal = (
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Answer => ({
  status,
  headers: { ...CORS, "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

export const dayLimit = (): Answer =>
  refusal(
    429,
    { error: "rate_limited", limit: "daily_limit", reset_at: RESET.toISOString() },
    { "retry-after": "18000" },
  );

export const status =
  (body: Record<string, unknown>): Script =>
  (path) =>
    path === "/status"
      ? { status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(body) }
      : undefined;

export const turn = (nth: number, answer: () => Answer): Script => {
  let seen = 0;
  return (path, _n, body) => {
    if (path !== "/ai/chat" || (JSON.parse(body) as { role: string }).role === "fast") return undefined;
    seen += 1;
    return seen === nth ? answer() : undefined;
  };
};

export const stubs = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    localStorage.setItem("nomi.tour", "skip");
    localStorage.setItem("nomi.tour.tip", "shown");
    const spoken: string[] = [];
    const ears = { starts: 0 };
    Object.assign(window, { __spoken: spoken, __ears: ears });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (utterance: SpeechSynthesisUtterance) => {
          spoken.push(utterance.text);
          setTimeout(() => {
            utterance.onend?.(new Event("end") as SpeechSynthesisEvent);
          }, 20);
        },
        cancel: () => undefined,
        speaking: false,
      },
    });
    class Recognition {
      continuous = false;
      interimResults = false;
      lang = "en";
      onresult: unknown = null;
      onend: unknown = null;
      onerror: unknown = null;
      start() {
        ears.starts += 1;
      }
      abort() {
        return undefined;
      }
    }
    Object.defineProperty(window, "webkitSpeechRecognition", {
      value: Recognition,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, "SpeechRecognition", {
      value: Recognition,
      configurable: true,
      writable: true,
    });
  });
};

export const rehearse = async (
  page: Page,
  scripts: Script[] = [],
  query = "",
  enter = true,
): Promise<{ seen: Seen[]; roles: () => string[] }> => {
  const seen: Seen[] = [];
  const counts = new Map<string, number>();
  let turns = 0;
  await stubs(page);
  await rig(page, "allow", "granted", "granted", (role) => {
    if (role === "fast") return "";
    turns += 1;
    return turns === 1 ? LESSON : VOICE_ONLY;
  });
  await page.route(`${GW}/**`, (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = request.url().replace(GW, "");
    const n = counts.get(path) ?? 0;
    counts.set(path, n + 1);
    seen.push({ path, body: request.postData() ?? "" });
    for (const script of scripts) {
      const answer = script(path, n, request.postData() ?? "");
      if (answer) return route.fulfill(answer);
    }
    return route.fallback();
  });
  if (enter) await open(page, query);
  return {
    seen,
    roles: () =>
      seen
        .filter((call) => call.path === "/ai/chat")
        .map((call) => (JSON.parse(call.body) as { role: string }).role),
  };
};

export const reach = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  await expect(page.locator(".slot-label")).toHaveCount(1, { timeout: 30_000 });
};

export const faceSpeaks = (page: Page) =>
  page.evaluate(() => {
    const rig = (window as unknown as { __mic: { emit: (data: unknown) => void } }).__mic;
    rig.emit({
      message_type: "conversation",
      event_type: "conversation.replica.started_speaking",
      properties: { role: "replica" },
    });
  });

export const marks = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __app: { marks: () => { name: string; detail?: string }[] } }).__app.marks(),
  );

export const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
export const earsStarted = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ears: { starts: number } }).__ears.starts);
export const toast = (page: Page) => page.locator(".nomi-app-toast");
export const card = (page: Page) => page.locator(".nomi-dock-intro");

export const typeText = async (page: Page, text: string): Promise<void> => {
  const box = page.getByLabel("Message to Nomi").getByRole("textbox");
  await box.fill(text);
  await box.press("Enter");
};
