import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const code = process.env["NOMI_DEMO_CODE"] ?? "";
const scenario = process.env["LIVE"] ?? "smoke";
const outDir = process.env["LIVE_OUT"] ?? "test-results/tavus-live";
const origin = "http://localhost:5199";
const local = "http://127.0.0.1:4173";

type Mark = { name: string; at: number; detail?: string };

declare global {
  interface Window {
    __live: { marks: () => Mark[]; playVoice: (file: string) => Promise<void> };
  }
}

test.skip(code === "", "set NOMI_DEMO_CODE to run against the live gateway and Tavus");
test.use({
  trace: "off",
  video: "off",
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
    ],
  },
  permissions: ["microphone", "camera"],
});

const marks = (page: Page) => page.evaluate(() => window.__live.marks());

const find = async (page: Page, name: string, after = -1, detail?: string) => {
  const list = await marks(page);
  return list.find((m) => m.name === name && m.at > after && (detail === undefined || m.detail === detail));
};

const waitMark = async (
  page: Page,
  name: string,
  after = -1,
  timeout = 40_000,
  detail?: string,
): Promise<Mark> => {
  let found: Mark | undefined;
  await expect
    .poll(
      async () => {
        found = await find(page, name, after, detail);
        return found !== undefined;
      },
      { timeout, intervals: [100] },
    )
    .toBe(true);
  return found as Mark;
};

test(`live Tavus call, no face, scenario ${scenario}`, async ({ page }) => {
  test.setTimeout(170_000);
  mkdirSync(outDir, { recursive: true });
  await page.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${local}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
  await page.addInitScript((c) => {
    sessionStorage.setItem("nomi.invite", c);
  }, code);
  const log: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") log.push(m.text().slice(0, 200));
  });
  await page.goto(`${origin}/tavus.html?fakemic=1&video=0&cap=140`);
  await page.getByRole("button", { name: "Open the transcript" }).click();
  await page.click("#start");
  const hardStop = setTimeout(() => {
    void page.click("#end").catch(() => undefined);
  }, 145_000);
  const finish = async () => {
    clearTimeout(hardStop);
    await page.click("#end").catch(() => undefined);
    await expect(page.locator("#app")).toHaveAttribute("data-call", "ended", { timeout: 20_000 });
    const all = await marks(page);
    writeFileSync(
      join(outDir, `marks-${scenario}.json`),
      JSON.stringify({ marks: all, errors: log }, null, 1),
    );
    await page.screenshot({ path: join(outDir, `end-${scenario}.png`) });
  };
  try {
    await expect(page.locator("#app")).toHaveAttribute("data-call", "live", { timeout: 40_000 });
    const first = await waitMark(page, "pal:start", -1, 60_000);
    await waitMark(page, "tutor:end", -1, 30_000);
    const idle = async (since: number) => {
      await expect
        .poll(
          async () => {
            const list = await marks(page);
            const echoes = list.filter((m) => m.name === "call:echo" && m.at >= first.at - 5000).length;
            const stops = list.filter((m) => m.name === "pal:stop").length;
            return echoes > 0 && stops >= echoes && list.some((m) => m.name === "tutor:end" && m.at > since);
          },
          { timeout: 60_000, intervals: [200] },
        )
        .toBe(true);
    };
    await idle(-1);
    const afterFirst = (await marks(page)).at(-1)?.at ?? 0;
    await page.evaluate(() => window.__live.playVoice("voices/answer.wav"));
    const said = await waitMark(page, "learner-said", afterFirst, 30_000);
    const echo = await waitMark(page, "call:echo", said.at, 30_000);
    const reply = await waitMark(page, "pal:start", echo.at, 30_000);
    if (scenario === "full") {
      await page.waitForTimeout(1500);
      await page.evaluate(() => void window.__live.playVoice("voices/again.wav"));
      const cut = await waitMark(page, "pal:stop", reply.at, 20_000, "interrupted");
      const said2 = await waitMark(page, "learner-said", cut.at - 3000, 30_000);
      await waitMark(page, "call:echo", said2.at, 40_000);
      await waitMark(page, "pal:start", said2.at, 30_000);
      await page.waitForTimeout(1000);
      const before = (await marks(page)).filter((m) => m.name === "call:echo").length;
      await page.locator("textarea").first().fill("hold on a moment");
      await waitMark(page, "call:interrupt", cut.at, 10_000);
      await page.waitForTimeout(4000);
      const during = (await marks(page)).filter((m) => m.name === "call:echo").length;
      const stray = (await marks(page)).filter((m) => m.name === "stray-speech").length;
      expect({ echoesWhileTyping: during - before, stray }).toEqual({ echoesWhileTyping: 0, stray: 0 });
      await page.locator("textarea").first().fill("");
    }
  } finally {
    await finish();
  }
});
