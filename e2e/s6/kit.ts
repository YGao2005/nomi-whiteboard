import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";

const invitesFile = "/Users/yang/Nomi/local/design/demo/overnight/invites.txt";
const ledgerFile = `${process.env["HOME"] ?? ""}/.cache/nomi-eval/spend/browser-e2e-1210.ledger`;
const capUsd = Number(process.env["S6_CAP_USD"] ?? 3);

export const gatewayUrl =
  process.env["NOMI_GATEWAY_URL"] ?? "https://asyacbakrmlfqchykyki.supabase.co/functions/v1/demo";

export const inviteCode = (label = "browser-e2e"): string => {
  const fromEnv = process.env["NOMI_INVITE_CODE"];
  if (fromEnv) return fromEnv;
  if (!existsSync(invitesFile)) return "";
  const row = readFileSync(invitesFile, "utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find((cols) => cols[0] === label);
  return row?.[1] ?? "";
};

export const spentUsd = (): number => {
  if (!existsSync(ledgerFile)) return 0;
  return readFileSync(ledgerFile, "utf8")
    .split("\n")
    .map((line) => Number(line.trim().split(/\s+/)[1] ?? 0))
    .filter((n) => Number.isFinite(n))
    .reduce((a, b) => a + b, 0);
};

export const addSpend = (label: string, usd: number): void => {
  mkdirSync(join(ledgerFile, ".."), { recursive: true });
  appendFileSync(ledgerFile, `${label} ${usd.toFixed(4)}\n`);
};

export const liveAllowed = (estimateUsd: number): boolean => spentUsd() + estimateUsd <= capUsd;

export const fakeMediaArgs = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];

export const liveArgs = ["--disable-web-security"];

export interface Recorder {
  shot: (name: string) => Promise<string>;
  errors: string[];
  console: string[];
}

export const record = (page: Page, info: TestInfo, round = process.env["S6_ROUND"] ?? "dev"): Recorder => {
  const dir = join(
    "/Users/yang/Nomi/local/design/demo/overnight/browser-shots",
    round,
    info.title.replace(/\W+/g, "-").slice(0, 60),
  );
  mkdirSync(dir, { recursive: true });
  const errors: string[] = [];
  const log: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    log.push(`${m.type()}: ${m.text()}`);
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  page.on("requestfailed", (r) => {
    if (!r.url().includes("/ai/chat"))
      errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ""}`);
  });
  let n = 0;
  const shot = async (name: string) => {
    n += 1;
    const path = join(dir, `${String(n).padStart(2, "0")}-${name}.png`);
    await page.screenshot({ path });
    return path;
  };
  return { shot, errors, console: log };
};

export const canvasHash = async (page: Page): Promise<string> => {
  const buf = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1280, height: 800 } });
  let h = 0;
  for (const b of buf) h = (h * 31 + b) >>> 0;
  return h.toString(16);
};
