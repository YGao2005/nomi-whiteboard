export type BrowserProblem = "phone" | "browser" | null;

interface ClientHints {
  mobile: boolean;
  brands: { brand: string }[];
}

export interface Client {
  userAgent: string;
  maxTouchPoints: number;
  userAgentData?: ClientHints;
}

const PHONE = /Android|iPhone|iPad|iPod|Mobile/i;

export const browserProblem = (client: Client): BrowserProblem => {
  const hints = client.userAgentData;
  const tabletAsMac = /Macintosh/.test(client.userAgent) && client.maxTouchPoints > 1;
  if (hints?.mobile === true || PHONE.test(client.userAgent) || tabletAsMac) return "phone";
  if (!hints?.brands.some(({ brand }) => brand === "Chromium")) return "browser";
  return null;
};

export const NOTICE_TITLE = "Use Chrome on a computer";

export const noticeText = (problem: Exclude<BrowserProblem, null>): string =>
  problem === "phone"
    ? "This lesson needs a computer: a big screen for the board, a mouse or trackpad, and a microphone. Open this link in Chrome on a computer."
    : "This lesson is tested in Chrome and other Chromium browsers, such as Edge, Brave and Arc. In this browser the voice or the video tutor can stop working. Open this link in Chrome.";
