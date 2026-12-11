import { writeFileSync } from "node:fs";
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

const CHART = [
  'slide("Sales", 1);',
  'thing("bars", 1, (g, t) => { g.fillStyle = "#2f6fdf"; [120, 220, 80, 260, 300].forEach((h, i) => g.fillRect(200 + i * 140, 600 - h, 90, h)); K.tag(g, "March dip", [550, 480]); });',
  'thing("axis", 1, (g, t) => { g.lineWidth = 4; g.strokeStyle = "#1d2330"; g.beginPath(); g.moveTo(160, 120); g.lineTo(160, 600); g.lineTo(960, 600); g.stroke(); });',
  'part(1, (g, t) => { g.strokeStyle = "#d23c3c"; g.lineWidth = 4; g.strokeRect(520, 330, 120, 270); });',
];

test("a copy of a full slide, loaded with its parts and played at the next step, keeps the earlier parts", async ({
  page,
}) => {
  await page.goto("/");
  const got = await page.evaluate(async (parts) => {
    const path = "/src/host/board-host.ts";
    const { BoardHost: Host } = (await import(path)) as { BoardHost: new () => BoardHost };
    const host = new Host();
    document.body.append(host.element);
    await host.ready();
    await host.load({
      v: 1,
      packs: [],
      seed: 7,
      parts: [...parts, 'part(1, (g, t) => { K.tag(g, "new note", [800, 200]); });'],
    });
    const { report } = await host.play(parts.length, { speed: 8 });
    const names = (report.things as { name?: string; id?: string }[]).map((thing) => thing.name ?? thing.id);
    return { names, errors: report.errors, labels: JSON.stringify(report).includes("new note") };
  }, CHART);
  expect(got.errors).toEqual([]);
  expect(got.names).toEqual(expect.arrayContaining(["bars", "axis"]));
  expect(got.labels).toBe(true);
});

test("the board picture with the learner's ring is at most 1024 px and 200 KB", async ({ page }) => {
  await page.goto("/");
  const got = await page.evaluate(async (parts) => {
    const get = async (path: string) => (await import(path)) as unknown;
    const { BoardHost: Host } = (await get("/src/host/board-host.ts")) as { BoardHost: new () => BoardHost };
    const { shrink } = (await get(
      "/src/lesson/controller/look.ts",
    )) as typeof import("../src/lesson/controller/look");
    const host = new Host();
    document.body.append(host.element);
    await host.ready();
    await host.load({ v: 1, packs: [], seed: 7, parts });
    await host.play(parts.length - 1, { speed: 8 });
    const ring: [number, number][] = Array.from({ length: 24 }, (_, i) => [
      580 + 110 * Math.cos((i / 23) * Math.PI * 2),
      470 + 150 * Math.sin((i / 23) * Math.PI * 2),
    ]);
    host.addInk([{ id: "L1", before: parts.length, pts: ring }]);
    await host.show(parts.length - 1);
    let started = 0;
    let snapped = 0;
    let done = 0;
    let png = "";
    let url = "";
    const times: number[][] = [];
    for (let round = 0; round < 3; round++) {
      started = performance.now();
      png = await host.snapshot();
      snapped = performance.now();
      url = await shrink(png);
      done = performance.now();
      times.push([Math.round(snapped - started), Math.round(done - snapped)]);
    }
    const size = await new Promise<{ w: number; h: number }>((resolve) => {
      const image = new Image();
      image.onload = () => {
        resolve({ w: image.naturalWidth, h: image.naturalHeight });
      };
      image.src = url;
    });
    return { url, size, pngChars: png.length, snapMs: snapped - started, shrinkMs: done - snapped, times };
  }, CHART);
  const kilobytes = (got.url.length * 3) / 4 / 1024;
  console.log(
    `LOOK ${JSON.stringify({ rounds: got.times, size: got.size, kb: kilobytes, pngKb: Math.round((got.pngChars * 3) / 4 / 1024) })}`,
  );
  if (process.env["LOOK_OUT"])
    writeFileSync(process.env["LOOK_OUT"], Buffer.from(got.url.split(",")[1] ?? "", "base64"));
  expect(Math.max(got.size.w, got.size.h)).toBeLessThanOrEqual(1024);
  expect(kilobytes).toBeLessThanOrEqual(200);
  expect(got.url.startsWith("data:image/jpeg;base64,")).toBe(true);
});

test("an icon name that is not in the packs draws the closest icon or a box with the word and the report says so, but a pack tag match raises nothing", async ({
  page,
}) => {
  await page.goto("/");
  const got = await page.evaluate(async () => {
    const path = "/src/host/board-host.ts";
    const { BoardHost: Host } = (await import(path)) as { BoardHost: new () => BoardHost };
    const host = new Host();
    document.body.append(host.element);
    await host.ready();
    const part = (name: string): string =>
      `part(1, (g, t) => { const b = K.icon(g, "${name}", 600, 300, "l"); K.tag(g, "Cache", b); });`;
    const run = async (name: string): Promise<Report> => {
      await host.load({ v: 1, packs: ["tabler@2"], seed: 1, parts: ['slide("Icons", 1);', part(name)] });
      return (await host.play(1, { speed: 8 })).report;
    };
    return {
      bolt: await run("bolt"),
      db: await run("db"),
      phone: await run("phone"),
      gear: await run("gear"),
      typo: await run("databse"),
      exact: await run("database"),
    };
  });
  const check = (report: Report) => report.checks.find((c) => c.id === "icon-unknown");
  expect(got.bolt.errors).toEqual([]);
  expect(got.bolt.things.map((t) => t.name)).toEqual(["part-1"]);
  expect(check(got.bolt)?.ok).toBe(false);
  expect(check(got.bolt)?.detail).toContain('no icon "bolt" → a plain box with the word');
  expect(got.typo.errors).toEqual([]);
  expect(check(got.typo)?.ok).toBe(false);
  expect(check(got.typo)?.detail).toContain('no icon "databse" → "database"');
  for (const report of [got.db, got.phone, got.gear]) {
    expect(report.errors).toEqual([]);
    expect(report.things.map((t) => t.name)).toEqual(["part-1"]);
    expect(check(report)?.ok).toBe(true);
  }
  expect(check(got.exact)?.ok).toBe(true);
});
