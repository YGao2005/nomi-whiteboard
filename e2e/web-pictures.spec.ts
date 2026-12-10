import { crc32, deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { CORS } from "./support/mock-api";
import { GATEWAY, gateway, midLesson, ok, slideReply, STATUS_FAILURE, watch } from "./faults/kit";
import { browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const chunk = (type: string, body: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
};

const solidPng = (w: number, h: number, [r, g, b]: [number, number, number]): Buffer => {
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat()),
  ]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const HEART = [
  'const heart = K.picture(g, "human heart diagram", ["left ventricle"], 640, 360, 500);',
  'K.tag(g, "left ventricle", heart.at("left ventricle"));',
].join("\n");
const DRAWN = `slide("Heart", 3, (g, t) => {\n${HEART}\n});`;

interface Asked {
  body: { what: string; parts: string[] };
  authorization: string;
}

const picture = async (page: Page, answer: "found" | "none"): Promise<Asked[]> => {
  const asked: Asked[] = [];
  const red = solidPng(400, 300, [220, 20, 20]).toString("base64");
  await page.route(`${GATEWAY}/ai/picture`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    asked.push({
      body: request.postDataJSON() as Asked["body"],
      authorization: request.headers()["authorization"] ?? "",
    });
    if (answer === "none") {
      return route.fulfill({
        status: 404,
        headers: { ...CORS, "content-type": "application/json" },
        body: '{"error":"no_picture"}',
      });
    }
    return route.fulfill({
      status: 200,
      headers: { ...CORS, "content-type": "application/json" },
      body: JSON.stringify({
        what: "human heart diagram",
        url: "https://upload.wikimedia.org/heart.png",
        data: red,
        mime: "image/png",
        width: 400,
        height: 300,
        credit: "Someone, CC BY-SA 4.0, via Wikimedia Commons",
        source: {
          page: "https://commons.wikimedia.org/wiki/File:Heart.png",
          author: "Someone",
          licence: "CC BY-SA 4.0",
          licenceUrl: null,
        },
        parts: [
          {
            name: "left ventricle",
            at: [0.62, 0.58],
            region: [
              [0.5, 0.5],
              [0.75, 0.5],
              [0.62, 0.72],
            ],
          },
        ],
        missing: [],
      }),
    });
  });
  return asked;
};

const count = async (page: Page, color: "red" | "frame"): Promise<number> => {
  const box = await page.locator(".viewport iframe").boundingBox();
  if (!box) throw new Error("the board is not on the page");
  const shot = (await page.screenshot({ clip: box })).toString("base64");
  return page.evaluate(
    async ({ shot, color }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no 2d context");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const near = (v: number, to: number) => Math.abs(v - to) < 10;
      let n = 0;
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
        if (color === "red" ? r > 190 && g < 70 && b < 70 : near(r, 0x8a) && near(g, 0x93) && near(b, 0xa6))
          n++;
      }
      return n;
    },
    { shot, color },
  );
};

const settle = async (page: Page): Promise<void> => {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const app = (window as unknown as { __app: { controller: { debugState(): { frames: string[] } } } })
            .__app;
          return app.controller.debugState().frames.length;
        }),
      { timeout: 60_000 },
    )
    .toBeGreaterThan(0);
  await page.waitForTimeout(4000);
};

test("a K.picture part gets the real picture from the gateway before it plays, with the part placed on it", async ({
  page,
}) => {
  const problems = watch(page, [STATUS_FAILURE]);
  await gateway(page, [ok(slideReply(DRAWN))]);
  const asked = await picture(page, "found");
  await midLesson(page);
  await settle(page);
  expect(asked).toHaveLength(1);
  expect(asked[0]?.body).toEqual({ what: "human heart diagram", parts: ["left ventricle"] });
  expect(asked[0]?.authorization).toBe("Bearer test-code-0000000000");
  expect(await count(page, "red")).toBeGreaterThan(20_000);
  expect(await count(page, "frame")).toBe(0);
  expect(problems()).toEqual([]);
});

test("a picture the gateway cannot find keeps the labelled placeholder frame", async ({ page }) => {
  const problems = watch(page, [STATUS_FAILURE, /status of 404/]);
  await gateway(page, [ok(slideReply(DRAWN))]);
  const asked = await picture(page, "none");
  await midLesson(page);
  await settle(page);
  expect(asked.length).toBeGreaterThan(0);
  expect(await count(page, "red")).toBe(0);
  expect(await count(page, "frame")).toBeGreaterThan(500);
  expect(problems()).toEqual([]);
});

test("a picture saved by an earlier lesson is drawn again without asking the gateway", async ({ page }) => {
  await gateway(page, [ok(slideReply(DRAWN))]);
  const first = await picture(page, "found");
  await midLesson(page);
  await settle(page);
  expect(first).toHaveLength(1);
  const again = await page.context().newPage();
  await gateway(again, [ok(slideReply(DRAWN))]);
  const second = await picture(again, "found");
  await midLesson(again);
  await settle(again);
  expect(second).toHaveLength(0);
  expect(await count(again, "red")).toBeGreaterThan(20_000);
});
