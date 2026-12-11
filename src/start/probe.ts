import {
  ANTHROPIC_URL,
  GATEWAY_URL,
  TAVUS_URL,
  ProblemError,
  anthropicHeaders,
  send,
  tavusHeaders,
} from "../keys/providers";
import type { Keys } from "../keys/store";

export interface Probes {
  fetch?: typeof fetch;
  gateway?: string;
}

const CHECK_MODEL = "claude-haiku-5-5";

export const checkAnthropic = async (key: string, options: Probes = {}): Promise<void> => {
  const response = await send(
    "anthropic",
    options.fetch ?? ((i, n) => fetch(i, n)),
    `${ANTHROPIC_URL}/messages`,
    {
      method: "POST",
      headers: anthropicHeaders(key),
      body: JSON.stringify({
        model: CHECK_MODEL,
        max_tokens: 1,
        messages: [{ role: "user", content: "hi" }],
      }),
    },
  );
  await response.body?.cancel();
};

export const checkTavus = async (key: string, options: Probes = {}): Promise<void> => {
  const response = await send(
    "tavus",
    options.fetch ?? ((i, n) => fetch(i, n)),
    `${TAVUS_URL}/pals?limit=1`,
    {
      headers: tavusHeaders(key),
    },
  );
  await response.body?.cancel();
};

export const checkKeys = async (keys: Keys, options: Probes = {}): Promise<void> => {
  await Promise.all([checkAnthropic(keys.anthropic, options), checkTavus(keys.tavus, options)]);
};

export type ServedVoice = "tavus" | "deepgram" | "browser";

export interface InviteStatus {
  lessonsLeft: number | null;
  face: boolean;
  voice?: ServedVoice;
  speech: boolean;
}

export const checkInvite = async (code: string, options: Probes = {}): Promise<InviteStatus> => {
  const base = (options.gateway ?? GATEWAY_URL).replace(/\/+$/, "");
  const response = await send("gateway", options.fetch ?? ((i, n) => fetch(i, n)), `${base}/status`, {
    headers: { authorization: `Bearer ${code}` },
  });
  const body = (await response.json().catch(() => ({}))) as {
    ai?: unknown;
    tavus?: unknown;
    lessons_left?: unknown;
    tavus_seconds_left?: unknown;
    budget_left_usd?: unknown;
    voice?: unknown;
    speech?: unknown;
  };
  if (body.ai !== true) {
    throw new ProblemError({ provider: "gateway", status: 403, detail: "demo_off" });
  }
  const lessonsLeft = typeof body.lessons_left === "number" ? body.lessons_left : null;
  const budgetLeft = typeof body.budget_left_usd === "number" ? body.budget_left_usd : null;
  if (lessonsLeft === 0 || (budgetLeft !== null && budgetLeft <= 0)) {
    throw new ProblemError({ provider: "gateway", status: 429, detail: "daily_limit" });
  }
  const seconds = typeof body.tavus_seconds_left === "number" ? body.tavus_seconds_left : null;
  const voice =
    body.voice === "tavus" || body.voice === "deepgram" || body.voice === "browser" ? body.voice : undefined;
  return {
    lessonsLeft,
    face: body.tavus === true && (seconds === null || seconds > 0),
    ...(voice === undefined ? {} : { voice }),
    speech: body.speech === true,
  };
};
