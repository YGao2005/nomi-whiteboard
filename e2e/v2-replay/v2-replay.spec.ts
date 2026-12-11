import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { names, read, type Loaded } from "./fixture";
import { installRig, type RigState } from "./rig";

const GATEWAY = "https://gw.test/demo";
const OUT = process.env["V2_OUT"] ?? "test-results/v2-replay";
const LINT = process.env["V2_LINT"] ?? "";
const STEP_MS = Number(process.env["V2_STEP"] ?? "50");
const SPEED = Number(process.env["V2_SPEED"] ?? "0");
const BOOT_POLL_MS = 15;
const BOOT_MS = 1000;
const ONLY = process.env["V2_FIXTURE"] ?? "";

type Mark = { name: string; at: number; detail?: string };
type Win = { __app: { call: { phase: string } | null; marks: () => Mark[] }; __rig: RigState };

const ended = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const app = (window as unknown as Win).__app;
    return app.call?.phase === "ended" || app.marks().some((m) => m.name === "lesson-ended");
  });

const lint = (file: string): { text: string; violations: number } => {
  if (LINT === "" || !existsSync(LINT))
    throw new Error("set V2_LINT to the path of the trace linter lint.py");
  const text = execFileSync("python3", ["-I", LINT, file], { encoding: "utf8" });
  const count = /(\d+) violations/.exec(text);
  return { text, violations: count ? Number(count[1]) : Number.NaN };
};

const run = async (page: Page, fixture: Loaded) => {
  const wall = Date.now();
  await page.clock.install();
  await page.addInitScript(installRig, { gateway: GATEWAY, fixture });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&talk=v2&voice=tavus&video=0&board=0&cap=${String(fixture.endAt + 60)}&topic=${encodeURIComponent(fixture.topic)}#code=replay-code-0000000000`,
  );
  const start = page.getByRole("button", { name: "Start lesson" });
  await start.waitFor();
  const origin = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(origin + 1000);
  await start.click();
  let virtual = 0;
  let steps = 0;
  let booted = false;
  while (virtual < fixture.endAt * 1000) {
    await page.clock.runFor(STEP_MS);
    virtual += STEP_MS;
    steps += 1;
    if (!booted) {
      booted = await page.evaluate(() => (window as unknown as Win).__rig.requests.length > 0);
      if (!booted) {
        virtual = 0;
        await new Promise((resolve) => setTimeout(resolve, BOOT_POLL_MS));
      }
    }
    if (SPEED > 0) await new Promise((resolve) => setTimeout(resolve, STEP_MS / SPEED));
    if (steps % 20 === 0 && (await ended(page))) break;
  }
  const raw = await page.evaluate(() => (window as unknown as Win).__app.marks());
  const opened = raw.find((m) => m.name === "call:start")?.at ?? 0;
  const click = raw.find((m) => m.name === "click:start")?.at ?? 0;
  const bootShiftMs = BOOT_MS - (opened - click);
  const marks = raw.map((m) => (m.at >= opened ? { ...m, at: m.at + bootShiftMs } : m));
  const rig = await page.evaluate(() => (window as unknown as Win).__rig);
  const frames = Number((await page.locator("#app").getAttribute("data-frames")) ?? "0");
  mkdirSync(OUT, { recursive: true });
  const file = `${OUT}/${fixture.name}.json`;
  writeFileSync(file, `${JSON.stringify(marks, null, 1)}\n`);
  const result = lint(file);
  const summary = {
    name: fixture.name,
    virtualSeconds: Math.round(virtual / 100) / 10,
    wallSeconds: Math.round((Date.now() - wall) / 100) / 10,
    bootShiftMs: Math.round(bootShiftMs),
    frames,
    penBlocks: marks.filter((m) => m.name.startsWith("pen:block")).length,
    echoes: rig.echoes.length,
    violations: result.violations,
    exhausted: rig.exhausted,
    requests: rig.requests.map((r) => ({ route: r.route, role: r.role, n: r.n, at: r.at, served: r.served })),
    spoken: rig.spoken,
    learner: rig.learner,
    lint: result.text,
  };
  writeFileSync(`${OUT}/${fixture.name}.summary.json`, `${JSON.stringify(summary, null, 1)}\n`);
  console.log(
    `${fixture.name}: frames=${String(frames)} pen:block=${String(summary.penBlocks)} echoes=${String(summary.echoes)} virtual=${String(summary.virtualSeconds)}s wall=${String(summary.wallSeconds)}s\n${result.text}`,
  );
  return summary;
};

test.use({
  video: "off",
  trace: "off",
  viewport: { width: 1280, height: 800 },
  launchOptions: {
    args: ["--mute-audio", "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--hide-scrollbars"],
  },
});

for (const name of ONLY === "" ? names() : [ONLY]) {
  const fixture = read(name);
  test(`v2 replay: ${fixture.name}`, async ({ page }) => {
    test.setTimeout(60_000);
    const summary = await run(page, fixture);
    if (fixture.strict) expect(summary.exhausted).toEqual([]);
    expect(summary.violations, summary.lint).toBe(0);
  });
}
