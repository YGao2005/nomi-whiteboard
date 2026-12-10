import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { Learner, browserArgs } from "./learner";
import { appendFileSync } from "node:fs";
import { inviteCode } from "./kit";

const live = process.env["S6_LIVE"] === "1";
const hostedBase = process.env["S6_BASE"] ?? "";
const label = process.env["S6_LABEL"] ?? "interrupt";
const ledger = `${process.env["HOME"] ?? ""}/.cache/nomi-eval/spend/b36-failover-1210.ledger`;
const interrupts = ["wait, why does that happen?", "can you show that with a number?"];

test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { args: hostedBase ? browserArgs : [...browserArgs, "--disable-web-security"] },
});

test.skip(!live, "set S6_LIVE=1 to run against the demo gateway");

interface Row {
  startedAt: number;
  status: number;
  firstByteAt: number;
  endedAt: number;
  error: boolean;
  cut: boolean;
  bytes: number;
}

test("typing a question while the tutor works gets a reply, with no provider error", async ({ page }) => {
  test.setTimeout(420_000);
  const code = inviteCode(process.env["S6_INVITE"] ?? "overnight-test-2");
  expect(code).not.toBe("");
  await page.addInitScript((value) => {
    sessionStorage.setItem("nomi.invite", value);
    const rows: unknown[] = [];
    (window as unknown as { __rows: unknown[] }).__rows = rows;
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes("/ai/chat")) return original(input, init);
      const row = {
        startedAt: Date.now(),
        status: 0,
        firstByteAt: 0,
        endedAt: 0,
        error: false,
        cut: false,
        bytes: 0,
      };
      rows.push(row);
      const response = await original(input, init);
      row.status = response.status;
      const reader = response.clone().body?.getReader();
      void (async () => {
        const decoder = new TextDecoder();
        let text = "";
        try {
          for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader?.read()) {
            row.firstByteAt ||= Date.now();
            row.bytes += chunk.value.length;
            text += decoder.decode(chunk.value, { stream: true });
          }
        } catch {
          row.cut = true;
        }
        row.error = /^event: error$/m.test(text);
        row.endedAt = Date.now();
      })();
      return response;
    };
  }, code);
  const learner = new Learner(page);
  const rowsNow = () => page.evaluate(() => (window as unknown as { __rows: Row[] }).__rows.slice());
  const query = "voice=none&topic=How%20do%20supply%20and%20demand%20set%20a%20price%3F";
  await learner.start(hostedBase ? `${hostedBase}/lesson.html?${query}` : `lesson.html?${query}`);
  const results: {
    question: string;
    typedAt: number;
    replyStartMs: number | null;
    replyEndMs: number | null;
  }[] = [];
  for (const question of interrupts) {
    await expect
      .poll(async () => (await learner.state()).caption.length, { timeout: 90_000 })
      .toBeGreaterThan(0);
    const before = (await rowsNow()).length;
    await page.waitForTimeout(1500);
    const typedAt = Date.now();
    await learner.type(question);
    let reply: Row | undefined;
    await expect
      .poll(async () => (reply = (await rowsNow())[before]) !== undefined && reply.endedAt > 0, {
        timeout: 90_000,
      })
      .toBe(true);
    const all = await rowsNow();
    const next = all.slice(before).find((row) => row.startedAt >= typedAt - 50) ?? all[before];
    results.push({
      question,
      typedAt,
      replyStartMs: next ? next.startedAt - typedAt : null,
      replyEndMs: next && next.endedAt ? next.endedAt - typedAt : null,
    });
    await page.waitForTimeout(4000);
  }
  const rows = await rowsNow();
  const failed = rows.filter((row) => row.status !== 200 || row.error);
  const out = join("/Users/yang/Nomi/local/design/demo/overnight/browser-shots", "b36");
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, `${label}.json`),
    JSON.stringify(
      {
        calls: rows.map((r) => ({
          status: r.status,
          error: r.error,
          cut: r.cut,
          firstByteMs: r.firstByteAt ? r.firstByteAt - r.startedAt : null,
          totalMs: r.endedAt ? r.endedAt - r.startedAt : null,
          bytes: r.bytes,
        })),
        results,
        failed: failed.length,
        bodyText: (await page.locator("body").innerText()).includes("could not answer"),
      },
      null,
      2,
    ),
  );
  appendFileSync(ledger, `${label} ${(0.05 * rows.length).toFixed(4)}\n`);
  expect(failed).toHaveLength(0);
  await page.screenshot({ path: join(out, `${label}.png`) });
});
