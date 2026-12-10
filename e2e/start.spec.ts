import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/mock-api";

const ANTHROPIC = "https://api.anthropic.com/**";
const TAVUS = "https://tavusapi.com/**";
const GATEWAY = "https://asyacbakrmlfqchykyki.supabase.co/**";
const KEY_A = "sk-ant-test-0000000000000000";
const KEY_T = "tavus-test-key-000000";

const okAnthropic = () => ({ status: 200, json: { id: "msg_1", content: [{ type: "text", text: "hi" }] } });
const okTavus = () => ({ status: 200, json: { data: [] } });

const open = async (page: Page) => {
  const hosts = new Set<string>();
  page.on("request", (request) => {
    hosts.add(new URL(request.url()).host);
  });
  await page.goto("/start.html?next=/ui.html");
  return hosts;
};

const pickKeys = async (page: Page) => {
  await page.getByRole("tab", { name: "Use your own keys" }).click();
  await page.getByLabel(/Anthropic API key/).fill(KEY_A);
  await page.getByLabel(/Tavus API key/).fill(KEY_T);
};

test("own keys: chips fill the topic, keys are checked, kept in the browser, and go only to Anthropic and Tavus", async ({
  page,
}) => {
  const anthropic = await mock(page, ANTHROPIC, okAnthropic);
  const tavus = await mock(page, TAVUS, okTavus);
  const hosts = await open(page);
  await expect(page.locator(".start-chip")).toHaveCount(8);
  await pickKeys(page);
  await expect(page.getByText(/stay in this browser/)).toBeVisible();
  await page.locator(".start-chip").nth(1).click();
  await expect(page.getByLabel("Topic", { exact: true })).toHaveValue(/probability/);
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await page.waitForURL((url) => url.pathname === "/ui.html");
  expect(anthropic[0]?.headers["x-api-key"]).toBe(KEY_A);
  expect(anthropic[0]?.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
  expect(tavus[0]?.headers["x-api-key"]).toBe(KEY_T);
  const stored = await page.evaluate(() => ({
    a: localStorage.getItem("nomi.key.anthropic"),
    t: localStorage.getItem("nomi.key.tavus"),
    choice: sessionStorage.getItem("nomi.start"),
  }));
  expect(stored.a).toBe(KEY_A);
  expect(stored.t).toBe(KEY_T);
  expect(stored.choice).toContain("probability");
  expect(stored.choice).not.toContain(KEY_A);
  expect([...hosts].filter((h) => !h.startsWith("127.0.0.1")).sort()).toEqual([
    "api.anthropic.com",
    "tavusapi.com",
  ]);
});

test("own keys: Forget keys removes them from the browser", async ({ page }) => {
  await mock(page, ANTHROPIC, okAnthropic);
  await mock(page, TAVUS, okTavus);
  await open(page);
  await pickKeys(page);
  await page.getByLabel("Topic", { exact: true }).fill("levers");
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await page.waitForURL((url) => url.pathname === "/ui.html");
  await page.goto("/start.html");
  await expect(page.getByLabel(/Anthropic API key/)).toHaveValue(KEY_A);
  await page.getByRole("button", { name: "Forget keys" }).click();
  await expect(page.getByLabel(/Anthropic API key/)).toHaveValue("");
  const left = await page.evaluate(() => [
    localStorage.getItem("nomi.key.anthropic"),
    localStorage.getItem("nomi.key.tavus"),
  ]);
  expect(left).toEqual([null, null]);
});

test("invite: the code is checked on the gateway and handed over", async ({ page }) => {
  const gateway = await mock(page, GATEWAY, () => ({
    status: 200,
    json: { ai: true, tavus: true, lessons_left: 5 },
  }));
  await open(page);
  await page.getByRole("tab", { name: "Use an invite code" }).click();
  await page.getByLabel("Invite code").fill("code-123");
  await page.getByLabel("Topic", { exact: true }).fill("the water cycle");
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await page.waitForURL((url) => url.pathname === "/ui.html");
  expect(gateway[0]?.headers["authorization"]).toBe("Bearer code-123");
  expect(gateway[0]?.url).toContain("/demo/status");
  expect(await page.evaluate(() => sessionStorage.getItem("nomi.invite"))).toBe("code-123");
});

test("invite: with no next, Start opens the lesson page beside the start page under a base path", async ({
  page,
  baseURL,
}) => {
  await mock(page, GATEWAY, () => ({ status: 200, json: { ai: true, tavus: true, lessons_left: 5 } }));
  await page.route("https://site.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/nomi-whiteboard/, "");
    await route.fulfill({ response: await route.fetch({ url: `${baseURL ?? ""}${path}` }) });
  });
  await page.goto("https://site.test/nomi-whiteboard/start.html");
  await page.getByLabel("Invite code").fill("code-123");
  await page.getByLabel("Topic", { exact: true }).fill("the water cycle");
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await page.waitForURL((url) => url.pathname === "/nomi-whiteboard/lesson.html");
});

const PLAIN: {
  name: string;
  keys: boolean;
  anthropic?: () => { status: number; json?: unknown };
  tavus?: () => { status: number; json?: unknown };
  gateway?: () => { status: number; json?: unknown };
  abort?: "anthropic" | "tavus" | "gateway";
  title: RegExp;
  fix: RegExp;
}[] = [
  {
    name: "bad Anthropic key",
    keys: true,
    anthropic: () => ({
      status: 401,
      json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
    }),
    title: /Anthropic did not accept this key/,
    fix: /console\.anthropic\.com/,
  },
  {
    name: "no Anthropic credit",
    keys: true,
    anthropic: () => ({
      status: 400,
      json: {
        type: "error",
        error: {
          type: "invalid_request_error",
          message: "Your credit balance is too low to access the Anthropic API.",
        },
      },
    }),
    title: /no credit left/,
    fix: /Plans and Billing/,
  },
  {
    name: "Anthropic usage limit",
    keys: true,
    anthropic: () => ({
      status: 400,
      json: {
        type: "error",
        error: {
          type: "invalid_request_error",
          message: "You have reached your specified API usage limits. You will regain access on 2027-01-01.",
        },
      },
    }),
    title: /no credit left or has reached its usage limit/,
    fix: /raise the limit/,
  },
  {
    name: "Anthropic rate limit",
    keys: true,
    anthropic: () => ({
      status: 429,
      json: { type: "error", error: { type: "rate_limit_error", message: "slow down" } },
    }),
    title: /too many requests/,
    fix: /Wait one minute/,
  },
  {
    name: "bad Tavus key",
    keys: true,
    tavus: () => ({ status: 401, json: { message: "Invalid access token" } }),
    title: /Tavus did not accept this key/,
    fix: /platform\.tavus\.io/,
  },
  {
    name: "Tavus minutes out",
    keys: true,
    tavus: () => ({ status: 400, json: { message: "You have run out of conversational credits." } }),
    title: /no video minutes left/,
    fix: /Add minutes/,
  },
  {
    name: "network down for Anthropic",
    keys: true,
    abort: "anthropic",
    title: /cannot reach Anthropic/,
    fix: /internet connection/,
  },
  {
    name: "network down for Tavus",
    keys: true,
    abort: "tavus",
    title: /cannot reach Tavus/,
    fix: /ad blocker/,
  },
  {
    name: "bad invite",
    keys: false,
    gateway: () => ({ status: 401, json: { error: "unauthorized" } }),
    title: /invite code is not valid/,
    fix: /expired/,
  },
  {
    name: "invite out of Tavus minutes",
    keys: false,
    gateway: () => ({ status: 429, json: { error: "tavus_cap" } }),
    title: /video minutes of this invite are used up/,
    fix: /person who sent your invite/,
  },
  {
    name: "network down for the invite check",
    keys: false,
    abort: "gateway",
    title: /cannot connect right now/,
    fix: /Check that you are online/,
  },
  {
    name: "invite check fails on the server",
    keys: false,
    gateway: () => ({ status: 500, json: { error: "provider_error" } }),
    title: /could not start the lesson/,
    fix: /error 500/,
  },
];

for (const item of PLAIN) {
  test(`plain words: ${item.name}`, async ({ page }) => {
    if (item.abort === "anthropic") await page.route(ANTHROPIC, (route) => route.abort());
    else await mock(page, ANTHROPIC, item.anthropic ?? okAnthropic);
    if (item.abort === "tavus") await page.route(TAVUS, (route) => route.abort());
    else await mock(page, TAVUS, item.tavus ?? okTavus);
    if (item.abort === "gateway") await page.route(GATEWAY, (route) => route.abort());
    else
      await mock(page, GATEWAY, item.gateway ?? (() => ({ status: 200, json: { ai: true, tavus: true } })));
    await open(page);
    if (item.keys) await pickKeys(page);
    else {
      await page.getByRole("tab", { name: "Use an invite code" }).click();
      await page.getByLabel("Invite code").fill("bad-code");
    }
    await page.getByLabel("Topic", { exact: true }).fill("levers");
    await page.getByRole("button", { name: "Start the lesson" }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(item.title);
    await expect(alert).toContainText(item.fix);
    await expect(alert).not.toContainText(/demo|provider_error|\{/);
    await expect(page).toHaveURL(/start\.html/);
    expect(await page.evaluate(() => localStorage.getItem("nomi.key.anthropic"))).toBeNull();
  });
}

test("the Tavus key is required beside the Anthropic key", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: "Use your own keys" }).click();
  await page.getByLabel(/Anthropic API key/).fill(KEY_A);
  await page.getByLabel("Topic", { exact: true }).fill("levers");
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect(page.getByRole("alert")).toContainText("Both keys are needed");
});

test("the screen opens on the invite tab, and on the keys tab only when keys are already saved", async ({
  page,
}) => {
  await page.goto("/start.html?next=/ui.html");
  await expect(page.getByRole("tab", { name: "Use an invite code" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByLabel("Invite code")).toBeVisible();
  await expect(page.getByLabel(/Anthropic API key/)).toBeHidden();
  await page.evaluate(
    ([a, t]) => {
      sessionStorage.clear();
      localStorage.setItem("nomi.key.anthropic", a ?? "");
      localStorage.setItem("nomi.key.tavus", t ?? "");
    },
    [KEY_A, KEY_T],
  );
  await page.reload();
  await expect(page.getByRole("tab", { name: "Use your own keys" })).toHaveAttribute("aria-selected", "true");
});
