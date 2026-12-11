import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { recordGateway } from "./v2-replay/record";

const CODE = process.env["NOMI_DEMO_CODE"] ?? "";
const CAP = Number(process.env["LIVE_CAP"] ?? "60");
const OUT = process.env["LIVE_OUT"] ?? "test-results/route-b-v2-live";
const URL_HOSTED = process.env["LIVE_URL"] ?? "";
const WAV = process.env["LIVE_WAV"] ?? "";
const RECORD = process.env["LIVE_RECORD"] ?? "";
const TOPIC = process.env["LIVE_TOPIC"] ?? "How does Redis work?";

type LiveApp = {
  call: { phase: string; endedBy: string | null } | null;
  marks: () => { name: string; at: number; detail?: string }[];
};
const marks = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __app: LiveApp }).__app
      .marks()
      .map((m) => ({ s: Math.round(m.at) / 1000, name: m.name, detail: (m.detail ?? "").slice(0, 120) })),
  );

test.skip(CODE === "", "a live Tavus call: set NOMI_DEMO_CODE (spends Tavus seconds)");
test.use({
  video: "off",
  trace: "off",
  launchOptions: {
    args: [
      "--mute-audio",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      ...(WAV === "" ? [] : [`--use-file-for-fake-audio-capture=${WAV}`]),
      "--autoplay-policy=no-user-gesture-required",
      "--enable-unsafe-swiftshader",
      "--use-angle=swiftshader",
    ],
  },
  permissions: ["microphone", "camera"],
});

const ORIGIN = "https://ygao2005.github.io";
const LOCAL_TALK = process.env["LIVE_TALK"] ?? "";
const LOCAL_INVITE = "local-route-a-invite-0001";

test("route B v2 live: a short real call, with frames and marks", async ({ page, baseURL }) => {
  test.setTimeout((CAP + 60) * 1000);
  mkdirSync(OUT, { recursive: true });
  if (URL_HOSTED === "")
    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      await route.fulfill({
        response: await route.fetch({ url: `${baseURL ?? ""}${url.pathname}${url.search}` }),
      });
    });
  if (LOCAL_TALK !== "") {
    await page.route("**/functions/v1/demo/talk", async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        await route.fulfill({
          status: 204,
          headers: {
            "access-control-allow-origin": ORIGIN,
            "access-control-allow-headers": "authorization, content-type",
            "access-control-allow-methods": "POST, OPTIONS",
          },
        });
        return;
      }
      const response = await route.fetch({
        url: LOCAL_TALK,
        headers: { ...request.headers(), authorization: `Bearer ${LOCAL_INVITE}` },
      });
      await route.fulfill({
        response,
        headers: { ...response.headers(), "access-control-allow-origin": ORIGIN },
      });
    });
  }
  const recording = RECORD === "" ? null : await recordGateway(page);
  const bodies: string[] = [];
  page.on("request", (r) => {
    if (/\/talk$/.test(r.url()))
      bodies.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${r.postData() ?? ""}`);
  });
  const gateway: { at: number; path: string }[] = [];
  page.on("request", (r) => {
    const at = r.url().indexOf("/functions/v1/demo/");
    if (at >= 0 && r.method() === "POST")
      gateway.push({
        at: (Date.now() - t0) / 1000,
        path:
          r
            .url()
            .slice(at + 19)
            .split("?")[0] ?? "",
      });
  });
  const drawers: string[] = [];
  page.on("response", (r) => {
    if (!r.url().endsWith("/ai/chat")) return;
    void r.text().then((t) => {
      const code = [...t.matchAll(/"text":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join("");
      drawers.push(
        `${((Date.now() - t0) / 1000).toFixed(1)} status ${r.status().toString()} chars ${code.length.toString()} head ${code.slice(0, 200)} tail ${code.slice(-200)}`,
      );
    });
  });
  const net: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") net.push(`console ${m.text().slice(0, 240)}`);
  });
  page.on("requestfailed", (r) => net.push(`FAILED ${r.url().slice(0, 80)} ${r.failure()?.errorText ?? ""}`));
  const t0 = Date.now();
  page.on("request", (r) => {
    if (/\/(talk|ai\/chat)$/.test(r.url()))
      net.push(
        `${((Date.now() - t0) / 1000).toFixed(1)} ${r.method()} ${r.url().split("/").slice(-2).join("/")}`,
      );
  });
  await page.goto(
    URL_HOSTED !== ""
      ? URL_HOSTED
      : `${ORIGIN}/lesson.html?voice=tavus&talk=v2&video=0&${WAV === "" ? "fakemic=1&" : ""}cap=${String(CAP)}&topic=${encodeURIComponent(TOPIC)}#code=${CODE}`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  const frames: string[] = [];
  const end = Date.now() + CAP * 1000;
  while (Date.now() < end) {
    const n = await page.locator("#app").getAttribute("data-frames");
    frames.push(`${((Date.now() - t0) / 1000).toFixed(0)}:${n ?? "-"}`);
    if ((await page.evaluate(() => (window as unknown as { __app: LiveApp }).__app.call?.phase)) === "ended")
      break;
    await page.waitForTimeout(3000);
  }
  await page.screenshot({ path: `${OUT}/board.png` });
  const list = await marks(page);
  const raw = await page.evaluate(() =>
    (
      window as unknown as { __app: { marks: () => { name: string; at: number; detail?: string }[] } }
    ).__app.marks(),
  );
  writeFileSync(`${OUT}/marks.json`, JSON.stringify(raw));
  writeFileSync(
    `${OUT}/run.json`,
    JSON.stringify({ net, bodies, drawers, gateway, frames, marks: list }, null, 1),
  );
  console.log(JSON.stringify({ net, frames: frames.join(" ") }));
  if (recording) {
    await page.waitForTimeout(1000);
    await recording.save(`${OUT}/${RECORD}.json`, { topic: TOPIC, endAt: CAP });
  }
  await expect.soft(page.locator("#app")).toBeAttached();
});
