import { expect, test } from "@playwright/test";
import type { BoardHost } from "../src/host/board-host";
import type { Report } from "../src/host/messages";

interface Outcome {
  report: Report;
  played: Report;
  paths: number;
}

test("the host starts the board runtime, loads a slide and plays a step", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  await page.goto("/");
  const outcome = await page.evaluate(async (): Promise<Outcome> => {
    const path = "/src/host/board-host.ts";
    const { BoardHost: Host } = (await import(path)) as { BoardHost: new () => BoardHost };
    const host = new Host();
    document.body.append(host.element);
    await host.ready();
    const report = await host.load({
      v: 1,
      packs: [],
      seed: 1,
      parts: [
        'slide("Smoke", 1);',
        'part(1, (g, t) => { g.lineWidth = 4; g.strokeStyle = "#1d2330"; g.strokeRect(100, 200, 300, 200); });',
      ],
    });
    const { report: played } = await host.play(1, { speed: 8 });
    const frame = host.element.contentWindow as unknown as {
      board: { test: { paths: () => Promise<{ things: { paths: unknown[] }[] }> } };
    };
    const { things } = await frame.board.test.paths();
    return {
      report,
      played,
      paths: things.reduce((total, thing) => total + thing.paths.length, 0),
    };
  });
  expect(outcome.report.errors).toEqual([]);
  expect(outcome.played.errors).toEqual([]);
  expect(outcome.played.checks.filter((check) => !check.ok)).toEqual([]);
  expect(outcome.played.things.length).toBeGreaterThan(0);
  expect(outcome.paths).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});
