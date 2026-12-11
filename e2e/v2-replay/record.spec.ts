import { readFileSync, mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { load, type Fixture } from "./fixture";
import { recordGateway } from "./record";

const BASE = "https://gw.test/functions/v1/demo";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

test.use({ video: "off", trace: "off", launchOptions: { args: ["--mute-audio"] } });

test("v2 record: gateway bodies are saved in request order with timing, and the room details are redacted", async ({
  page,
}) => {
  await page.route(`${BASE}/**`, async (route) => {
    const path = route.request().url().replace(BASE, "");
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (path === "/tavus/start")
      return route.fulfill({
        headers: cors,
        contentType: "application/json",
        body: JSON.stringify({
          conversation_id: "real-id",
          conversation_url: "https://tavus.daily.co/real-room",
          max_seconds: 150,
          call_token: "secret",
          realtime_key: "secret",
        }),
      });
    return route.fulfill({
      headers: { ...cors, "content-type": "text/event-stream" },
      body: 'event: say\ndata: {"text":"Hello there."}\n\nevent: end\ndata: {}\n\n',
    });
  });
  const recording = await recordGateway(page);
  await page.goto("/lesson.html");
  await page.evaluate(async (base) => {
    const post = (path: string, body: unknown) =>
      fetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.text());
    await post("/tavus/start", {});
    await post("/talk", { context: "c", turns: [] });
    await post("/ai/chat", { role: "drawer", messages: [] });
  }, BASE);
  mkdirSync("test-results/v2-replay", { recursive: true });
  const file = await recording.save("test-results/v2-replay/recorded-roundtrip.json");
  const fixture = JSON.parse(readFileSync(file, "utf8")) as Fixture;
  expect(fixture.responses.map((r) => r.route)).toEqual(["/tavus/start", "/talk", "/ai/chat"]);
  expect(fixture.responses[2]?.role).toBe("drawer");
  const text = readFileSync(file, "utf8");
  expect(text).not.toContain("real-room");
  expect(text).not.toContain("secret");
  const loaded = load(fixture, "roundtrip");
  expect(loaded.responses[1]?.chunks[0]?.[1]).toContain("Hello there.");
});
