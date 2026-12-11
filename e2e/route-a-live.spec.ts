import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const GATEWAY = process.env["ROUTE_A_GATEWAY"] ?? "";
const INVITE = process.env["ROUTE_A_INVITE"] ?? "local-route-a-invite-0001";
const EXIT = process.env["ROUTE_A_EXIT"] ?? "cap";
const CAP = Number(process.env["ROUTE_A_CAP"] ?? "30");
const AT = Number(process.env["ROUTE_A_EXIT_AT"] ?? "24");
const OUT = process.env["ROUTE_A_OUT"] ?? "test-results/route-a-live";

type LiveApp = {
  call: { phase: string; endedBy: string | null; conversationId: string | null } | null;
  marks: () => { name: string; at: number; detail?: string }[];
};
const app = (page: Page) => page.evaluate(() => (window as unknown as { __app: LiveApp }).__app.call);
const marks = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __app: LiveApp }).__app
      .marks()
      .map((m) => `${(m.at / 1000).toFixed(2)} ${m.name} ${(m.detail ?? "").slice(0, 160)}`),
  );

test.skip(process.env["ROUTE_A_LIVE"] !== "1", "a live Tavus call: set ROUTE_A_LIVE=1 and ROUTE_A_GATEWAY");
const asked = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __app: { controller: { state: { questionOpen: boolean } } } }).__app.controller
        .state.questionOpen,
  );

test.use({
  video: "on",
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

test("route A live: a short call that ends by the chosen way out", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  if (EXIT === "typed") {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException("blocked", "NotAllowedError"));
    });
  }
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&video=0&${EXIT === "typed" ? "" : "fakemic=1&"}cap=${String(CAP)}&topic=${encodeURIComponent("How do bicycle gears trade speed for force?")}#code=${INVITE}`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect.poll(async () => (await app(page))?.phase, { timeout: 30_000 }).toBe("live");
  const id = (await app(page))?.conversationId ?? "";
  const started = Date.now();
  const at = (s: number) => page.waitForTimeout(Math.max(0, started + s * 1000 - Date.now()));
  if (EXIT === "answer" || EXIT === "stop") {
    await at(14);
    await page.evaluate(() =>
      (window as unknown as { __voice: { play: (f: string) => Promise<void> } }).__voice.play(
        "voices/answer.wav",
      ),
    );
  }
  if (EXIT === "typed") {
    await expect.poll(() => asked(page), { timeout: AT * 1000 }).toBe(true);
    await page.locator(".nomi-dock").getByRole("textbox").first().fill("I think the small one turns more");
    await page.keyboard.press("Enter");
  }
  await at(AT);
  await page.screenshot({ path: `${OUT}/${EXIT}-board.png` });
  let before = await marks(page);
  if (EXIT === "stop" || EXIT === "answer" || EXIT === "typed")
    await page.locator("[data-stop-face]").click();
  if (EXIT === "reload") {
    before = await marks(page);
    await page.reload();
  }
  if (EXIT !== "reload")
    await expect.poll(async () => (await app(page))?.phase, { timeout: CAP * 1000 }).toBe("ended");
  const ended = EXIT === "reload" ? "pagehide" : ((await app(page))?.endedBy ?? "");
  const list = EXIT === "reload" ? before : await marks(page);
  writeFileSync(
    `${OUT}/${EXIT}.json`,
    JSON.stringify({ id, exit: EXIT, ended, wall: (Date.now() - started) / 1000, marks: list }, null, 1),
  );
  console.log(JSON.stringify({ id, ended, wall: (Date.now() - started) / 1000 }));
});
