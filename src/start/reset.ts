const clock = (at: Date): string => at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const nextMidnightUtc = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

export const resetClock = (resetAt?: number, now: Date = new Date()): string =>
  clock(resetAt === undefined ? nextMidnightUtc(now) : new Date(resetAt));
