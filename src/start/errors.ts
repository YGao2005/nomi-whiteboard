import { NETWORK, ProblemError, type Problem } from "../keys/providers";

export interface Explained {
  title: string;
  fix: string;
  kind: "key" | "credit" | "limit" | "busy" | "network" | "invite" | "off" | "other";
}

const has = (detail: string, ...words: string[]): boolean => {
  const text = detail.toLowerCase();
  return words.some((word) => text.includes(word));
};

const anthropic = ({ status, detail }: Problem): Explained => {
  if (has(detail, "credit balance", "usage limit")) {
    return {
      kind: "credit",
      title: "Your Anthropic account has no credit left or has reached its usage limit.",
      fix: "Add credit or raise the limit at console.anthropic.com under Plans and Billing, then try again.",
    };
  }
  if (status === 401 || status === 403) {
    return {
      kind: "key",
      title: "Anthropic did not accept this key.",
      fix: "Check that you copied the whole key (it starts with sk-ant-). You can make a new one at console.anthropic.com under API keys.",
    };
  }
  if (status === 429) {
    return {
      kind: "limit",
      title: "Anthropic says you are sending too many requests.",
      fix: "Wait one minute, then try again.",
    };
  }
  if (status === 529 || status >= 500) {
    return {
      kind: "busy",
      title: "Anthropic is busy right now.",
      fix: "Wait a moment and try again.",
    };
  }
  return {
    kind: "other",
    title: "Anthropic refused the request.",
    fix: `It said: ${detail.slice(0, 160) || `status ${status.toString()}`}`,
  };
};

const tavus = ({ status, detail }: Problem): Explained => {
  if (status === 401 || status === 403) {
    return {
      kind: "key",
      title: "Tavus did not accept this key.",
      fix: "Check that you copied the whole key. You can make a new one at platform.tavus.io under API keys.",
    };
  }
  if (status === 429 || has(detail, "concurrent", "maximum")) {
    return {
      kind: "limit",
      title: "Your Tavus account is already in a video call or at its limit.",
      fix: "End other Tavus calls (or wait one minute), then try again.",
    };
  }
  if (has(detail, "credit", "minutes", "quota", "usage limit", "plan")) {
    return {
      kind: "credit",
      title: "Your Tavus account has no video minutes left.",
      fix: "Add minutes or upgrade your plan at platform.tavus.io, then try again.",
    };
  }
  if (status >= 500) {
    return {
      kind: "busy",
      title: "Tavus is busy right now.",
      fix: "Wait a moment and try again.",
    };
  }
  return {
    kind: "other",
    title: "Tavus refused the request.",
    fix: `It said: ${detail.slice(0, 160) || `status ${status.toString()}`}`,
  };
};

const gateway = ({ status, detail }: Problem): Explained => {
  if (status === 401) {
    return {
      kind: "invite",
      title: "This invite code is not valid.",
      fix: "Check the code for typing mistakes. It may have expired. Ask the person who sent it for a new one.",
    };
  }
  if (status === 403 || status === 503) {
    return {
      kind: "off",
      title: "The demo is switched off right now.",
      fix: "Try again later, or use your own keys instead.",
    };
  }
  if (status === 429 || has(detail, "tavus_cap", "daily_limit", "rate_limited")) {
    return {
      kind: "limit",
      title: has(detail, "tavus_cap")
        ? "The video minutes of this invite are used up."
        : "This invite has reached its limit for today.",
      fix: "Try again tomorrow, ask for a new invite, or use your own keys.",
    };
  }
  return {
    kind: "other",
    title: "The demo server refused the request.",
    fix: `It said: ${detail.slice(0, 160) || `status ${status.toString()}`}`,
  };
};

export const explain = (problem: Problem): Explained => {
  if (problem.status === NETWORK) {
    const name =
      problem.provider === "tavus"
        ? "Tavus"
        : problem.provider === "anthropic"
          ? "Anthropic"
          : "the demo server";
    return {
      kind: "network",
      title: `Nomi cannot reach ${name}.`,
      fix: "Check your internet connection. If you use an ad blocker or a company network, allow this page to reach it, then try again.",
    };
  }
  if (problem.provider === "anthropic") return anthropic(problem);
  if (problem.provider === "tavus") return tavus(problem);
  return gateway(problem);
};

const FROM_TEXT = /^HTTP (\d{3}):\s*([\s\S]*)$/;

export const explainError = (error: unknown, fallback: Problem["provider"] = "gateway"): Explained => {
  if (error instanceof ProblemError) return explain(error.problem);
  const message = error instanceof Error ? error.message : String(error);
  const match = FROM_TEXT.exec(message);
  if (match) return explain({ provider: fallback, status: Number(match[1]), detail: match[2] ?? "" });
  return { kind: "other", title: "Something went wrong.", fix: message.slice(0, 200) };
};

export const VOICE_ONLY = "The video tutor is unavailable; continuing with voice only.";
