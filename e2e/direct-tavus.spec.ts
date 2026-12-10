import { expect, test } from "@playwright/test";
import { mock, type Handler } from "./support/mock-api";

const TAVUS = "https://tavusapi.com/v2/**";
const KEY = "tavus-test-key-12345678";

const happy = (palAlive = true): Handler => {
  let tool = 0;
  return ({ url, method }) => {
    const path = new URL(url).pathname.replace("/v2", "");
    if (method === "POST" && path === "/tools")
      return { status: 200, json: { tool_id: `t${(++tool).toString()}` } };
    if (method === "POST" && path === "/pals") return { status: 200, json: { pal_id: "pal-1" } };
    if (method === "POST" && path === "/pals/pal-1/tools") return { status: 200, json: {} };
    if (method === "GET" && path === "/pals/pal-1")
      return palAlive
        ? { status: 200, json: { pal_id: "pal-1" } }
        : { status: 404, json: { message: "not found" } };
    if (method === "POST" && path === "/conversations") {
      return {
        status: 200,
        json: { conversation_id: "c-1", conversation_url: "https://tavus.daily.co/c-1" },
      };
    }
    if (method === "POST" && path === "/conversations/c-1/end") return { status: 200, json: {} };
    return { status: 404, json: { message: "no route" } };
  };
};

const start = (page: import("@playwright/test").Page, times = 1) =>
  page.evaluate(
    async ([key, count]) => {
      const path = "/src/direct/tavus.ts";
      const { DirectTavus } = (await import(path)) as typeof import("../src/direct/tavus");
      const out = [];
      for (let k = 0; k < count; k++) out.push(await new DirectTavus({ key: key }).start());
      return out;
    },
    [KEY, times] as const,
  );

const calls = (seen: { method: string; url: string }[]): string[] =>
  seen.map((s) => `${s.method} ${new URL(s.url).pathname.replace("/v2", "")}`);

test.describe("direct Tavus with the learner's own key", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("first start makes the tutor PAL in the learner's account, then the call; later starts reuse it", async ({
    page,
  }) => {
    const seen = await mock(page, TAVUS, happy());
    const [first, second] = await start(page, 2);
    expect(first).toEqual({ conversationId: "c-1", url: "https://tavus.daily.co/c-1", maxSeconds: 300 });
    expect(second?.conversationId).toBe("c-1");
    expect(calls(seen)).toEqual([
      "POST /tools",
      "POST /tools",
      "POST /pals",
      "POST /pals/pal-1/tools",
      "POST /conversations",
      "GET /pals/pal-1",
      "POST /conversations",
    ]);
    expect(seen.every((s) => s.headers["x-api-key"] === KEY)).toBe(true);
    const pal = JSON.parse(seen[2]?.body ?? "{}") as Record<string, unknown>;
    expect(pal).toMatchObject({
      pipeline_mode: "full",
      layers: { perception: { perception_model: "raven-2", callouts: "off" } },
    });
    const tools = seen.slice(0, 2).map((s) => (JSON.parse(s.body) as { name: string }).name);
    expect(tools).toEqual(["hand_to_tutor", "nomi_probe_confused"]);
    const conversation = JSON.parse(seen[4]?.body ?? "{}") as Record<string, unknown>;
    expect(conversation).toMatchObject({
      pal_id: "pal-1",
      properties: { max_call_duration: 300, participant_left_timeout: 10, participant_absent_timeout: 60 },
    });
  });

  test("a PAL that was deleted in the account is made again", async ({ page }) => {
    await page.evaluate(() => {
      localStorage.setItem("nomi.tavus.pal.12345678", "pal-1");
    });
    const seen = await mock(page, TAVUS, happy(false));
    await start(page);
    expect(calls(seen)).toEqual([
      "GET /pals/pal-1",
      "POST /tools",
      "POST /tools",
      "POST /pals",
      "POST /pals/pal-1/tools",
      "POST /conversations",
    ]);
  });

  test("end ignores 404, and minutes out reads in plain words", async ({ page }) => {
    const base = happy();
    await mock(page, TAVUS, (request) =>
      request.url.endsWith("/conversations") && request.method === "POST"
        ? { status: 402, json: { message: "You have run out of conversational credits." } }
        : base(request),
    );
    const result = await page.evaluate(async (key) => {
      const path = "/src/direct/tavus.ts";
      const { DirectTavus } = (await import(path)) as typeof import("../src/direct/tavus");
      const errorsPath = "/src/start/errors.ts";
      const errors = (await import(errorsPath)) as typeof import("../src/start/errors");
      const tavus = new DirectTavus({ key });
      let said = "";
      try {
        await tavus.start();
      } catch (error) {
        said = errors.explainError(error, "tavus").title;
      }
      await tavus.end("missing");
      return said;
    }, KEY);
    expect(result).toBe("Your Tavus account has no video minutes left.");
  });
});
