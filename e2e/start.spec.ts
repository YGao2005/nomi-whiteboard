import { expect, test, type Page } from "@playwright/test";
import { DEMO_PROMPTS } from "../src/demo-prompts";
import { mock, type Handler } from "./support/mock-api";

test.use({ viewport: { width: 1280, height: 800 } });

const ANTHROPIC = "https://api.anthropic.com/**";
const TAVUS = "https://tavusapi.com/**";
const GW = "https://gw.test/demo";
const GATEWAY = `${GW}/**`;
const KEY_A = "sk-ant-test-0000000000000000";
const KEY_T = "tavus-test-key-000000";
const QUERY = `voice=none&gw=${encodeURIComponent(GW)}`;

const okAnthropic = () => ({ status: 200, json: { id: "msg_1", content: [{ type: "text", text: "hi" }] } });
const okTavus = () => ({ status: 200, json: { data: [] } });
const open: Handler = () => ({ status: 200, json: { ai: true, tavus: true, lessons_left: 3 } });

const statusOnly = async (page: Page, handler: Handler) =>
  mock(page, GATEWAY, (request) =>
    request.url.endsWith("/status") ? handler(request) : { status: 502, json: { error: "provider_error" } },
  );

const loads = (page: Page): string[] => {
  const seen: string[] = [];
  page.on("load", () => {
    seen.push(page.url());
  });
  return seen;
};

const started = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __app?: { marks: () => { name: string; detail?: string }[] } }).__app
        ?.marks()
        .filter((mark) => mark.name === "lesson:start")
        .map((mark) => mark.detail) ?? [],
  );

const heading = (page: Page, name: string) => page.getByRole("heading", { name });

test("an invite link opens entry A: the code is checked, hidden, and a chip starts that topic in the same page", async ({
  page,
}) => {
  const gateway = await statusOnly(page, open);
  const navigations = loads(page);
  await page.goto(`/lesson.html?${QUERY}#code=code-123`);
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
  await expect(page).not.toHaveURL(/code-123/);
  await expect(page.getByText("3 sessions left on this invite")).toBeVisible();
  await expect(
    page.getByText("This is a demo. Your voice and camera go to our video partner, Tavus."),
  ).toBeVisible();
  await expect(page.locator(".start-chip")).toHaveText([...DEMO_PROMPTS]);
  await expect(page.getByRole("textbox")).toHaveCount(1);
  await expect(page.getByText(/invite code|own keys/i)).toHaveCount(0);
  expect(gateway[0]?.url).toBe(`${GW}/status`);
  expect(gateway[0]?.headers["authorization"]).toBe("Bearer code-123");

  await page.getByRole("button", { name: "How does Redis make apps faster?" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", /starting|running|error/, {
    timeout: 60_000,
  });
  await expect(page.getByRole("button", { name: "Start lesson" })).toBeHidden();
  await expect.poll(() => started(page), { timeout: 60_000 }).toEqual(["How does Redis make apps faster?"]);
  expect(navigations).toHaveLength(1);
  expect(await page.evaluate(() => sessionStorage.getItem("nomi.invite"))).toBe("code-123");
});

test("own words: Start waits for text, then Return starts the typed topic", async ({ page }) => {
  await statusOnly(page, open);
  await page.goto(`/lesson.html?${QUERY}#code=code-123`);
  const start = page.getByRole("button", { name: "Start", exact: true });
  await expect(start).toBeDisabled();
  const box = page.getByLabel("What do you want to learn?");
  await box.fill("Why do cats purr");
  await expect(start).toBeEnabled();
  await expect(page.getByText("Press Return or Start")).toBeVisible();
  await box.press("Enter");
  await expect.poll(() => started(page), { timeout: 60_000 }).toEqual(["Why do cats purr"]);
});

test("the sessions-left line hides when the gateway does not say", async ({ page }) => {
  await statusOnly(page, () => ({ status: 200, json: { ai: true, tavus: true } }));
  await page.goto(`/lesson.html?${QUERY}#code=code-123`);
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
  await expect(page.getByText(/sessions? left/)).toHaveCount(0);
});

test("no code in the address: the link page takes a pasted link and opens entry A", async ({ page }) => {
  const gateway = await statusOnly(page, open);
  await page.goto(`/lesson.html?${QUERY}`);
  await expect(heading(page, "This link didn't work")).toBeVisible();
  await expect(page.getByText("It is missing its invite.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Developer? Use your own keys" })).toBeVisible();
  await page.getByLabel("Paste the link").fill("https://ygao2005.github.io/nomi-whiteboard/#code=abc-77");
  await page.getByRole("button", { name: "Open" }).click();
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
  expect(gateway.map((seen) => seen.headers["authorization"])).toEqual(["Bearer abc-77"]);
});

test("a link that is not valid: plain words, and a paste with no invite in it is caught in the page", async ({
  page,
}) => {
  const gateway = await statusOnly(page, () => ({ status: 401, json: { error: "unauthorized" } }));
  await page.goto(`/lesson.html?${QUERY}#code=old-code`);
  await expect(heading(page, "This link didn't work")).toBeVisible();
  await expect(page.getByText("It may be cut off, or the invite has ended.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/unauthorized|demo|\{/);
  expect(await page.evaluate(() => sessionStorage.getItem("nomi.invite"))).toBeNull();
  await page.getByLabel("Paste the link").fill("https://example.com/nomi-whiteboard/");
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("alert")).toHaveText("Paste the whole link from the message.");
  expect(gateway).toHaveLength(1);
  await page.getByLabel("Paste the link").fill("bare-code-9");
  await page.getByLabel("Paste the link").press("Enter");
  await expect.poll(() => gateway.length).toBe(2);
  expect(gateway[1]?.headers["authorization"]).toBe("Bearer bare-code-9");
  await expect(heading(page, "This link didn't work")).toBeVisible();
});

test("an invite out of time today says so, has no field, and Try again checks once more", async ({
  page,
}) => {
  let calls = 0;
  await statusOnly(page, () => {
    calls += 1;
    return calls === 1 ? { status: 429, json: { error: "tavus_cap" } } : open({} as never);
  });
  await page.goto(`/lesson.html?${QUERY}#code=code-123`);
  await expect(heading(page, "This invite is out of time for today")).toBeVisible();
  await expect(page.getByLabel("Paste the link")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
});

test("the demo switched off: nothing is wrong with the link", async ({ page }) => {
  await statusOnly(page, () => ({ status: 403, json: { error: "demo_off" } }));
  await page.goto(`/lesson.html?${QUERY}#code=code-123`);
  await expect(heading(page, "The demo is switched off right now")).toBeVisible();
  await expect(page.getByText("Nothing is wrong with your link.")).toBeVisible();
});

test("no network for the invite check: the plain network words, and Try again", async ({ page }) => {
  await page.route(GATEWAY, (route) => route.abort());
  await page.goto(`/lesson.html?${QUERY}#code=code-123`);
  await expect(heading(page, "Nomi cannot connect right now.")).toBeVisible();
  await expect(page.getByText("Check that you are online")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("start.html forwards to the one page and keeps the invite", async ({ page }) => {
  await statusOnly(page, open);
  await page.goto(`/start.html?${QUERY}#code=code-123`);
  await expect(page).toHaveURL(/\/lesson\.html/);
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
});

const pickKeys = async (page: Page) => {
  await page.goto(`/lesson.html?${QUERY}`);
  await page.getByRole("button", { name: "Developer? Use your own keys" }).click();
  await expect(heading(page, "Use your own keys")).toBeVisible();
  await page.getByLabel("Anthropic API key").fill(KEY_A);
  await page.getByLabel("Tavus API key").fill(KEY_T);
};

test("own keys: from the quiet link, checked, kept in this browser, and sent only to Anthropic and Tavus", async ({
  page,
}) => {
  const anthropic = await mock(page, ANTHROPIC, okAnthropic);
  const tavus = await mock(page, TAVUS, okTavus);
  const hosts = new Set<string>();
  page.on("request", (request) => {
    hosts.add(new URL(request.url()).host);
  });
  await pickKeys(page);
  await expect(page.getByText("They stay in this browser and go only to Anthropic and Tavus.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
  await expect(page.getByText(/sessions? left/)).toHaveCount(0);
  expect(anthropic[0]?.headers["x-api-key"]).toBe(KEY_A);
  expect(anthropic[0]?.headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
  expect(tavus[0]?.headers["x-api-key"]).toBe(KEY_T);
  expect(
    await page.evaluate(() => [
      localStorage.getItem("nomi.key.anthropic"),
      localStorage.getItem("nomi.key.tavus"),
    ]),
  ).toEqual([KEY_A, KEY_T]);
  expect([...hosts].filter((h) => !h.startsWith("127.0.0.1") && !h.startsWith("localhost")).sort()).toEqual([
    "api.anthropic.com",
    "tavusapi.com",
  ]);
});

test("own keys: Back returns to the link page, and Forget keys removes saved keys", async ({ page }) => {
  await mock(page, ANTHROPIC, okAnthropic);
  await mock(page, TAVUS, okTavus);
  await pickKeys(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(heading(page, "What do you want to learn?")).toBeVisible();
  await page.evaluate(() => {
    sessionStorage.clear();
  });
  await page.reload();
  await page.getByRole("button", { name: "Developer? Use your own keys" }).click();
  await expect(page.getByLabel("Anthropic API key")).toHaveValue(KEY_A);
  await page.getByRole("button", { name: "Forget keys" }).click();
  await expect(page.getByLabel("Anthropic API key")).toHaveValue("");
  expect(await page.evaluate(() => localStorage.getItem("nomi.key.anthropic"))).toBeNull();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(heading(page, "This link didn't work")).toBeVisible();
});

test("the Tavus key is required beside the Anthropic key", async ({ page }) => {
  await page.goto(`/lesson.html?${QUERY}`);
  await page.getByRole("button", { name: "Developer? Use your own keys" }).click();
  await page.getByLabel("Anthropic API key").fill(KEY_A);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("Both keys are needed");
});

const PLAIN: {
  name: string;
  anthropic?: Handler;
  tavus?: Handler;
  abort?: "anthropic" | "tavus";
  title: RegExp;
  fix: RegExp;
}[] = [
  {
    name: "bad Anthropic key",
    anthropic: () => ({
      status: 401,
      json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
    }),
    title: /Anthropic did not accept this key/,
    fix: /console\.anthropic\.com/,
  },
  {
    name: "no Anthropic credit",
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
    name: "Anthropic rate limit",
    anthropic: () => ({
      status: 429,
      json: { type: "error", error: { type: "rate_limit_error", message: "slow down" } },
    }),
    title: /too many requests/,
    fix: /Wait one minute/,
  },
  {
    name: "bad Tavus key",
    tavus: () => ({ status: 401, json: { message: "Invalid access token" } }),
    title: /Tavus did not accept this key/,
    fix: /platform\.tavus\.io/,
  },
  {
    name: "Tavus minutes out",
    tavus: () => ({ status: 400, json: { message: "You have run out of conversational credits." } }),
    title: /no video minutes left/,
    fix: /Add minutes/,
  },
  {
    name: "network down for Anthropic",
    abort: "anthropic",
    title: /cannot reach Anthropic/,
    fix: /internet connection/,
  },
];

for (const item of PLAIN) {
  test(`own keys in plain words: ${item.name}`, async ({ page }) => {
    if (item.abort === "anthropic") await page.route(ANTHROPIC, (route) => route.abort());
    else await mock(page, ANTHROPIC, item.anthropic ?? okAnthropic);
    if (item.abort === "tavus") await page.route(TAVUS, (route) => route.abort());
    else await mock(page, TAVUS, item.tavus ?? okTavus);
    await pickKeys(page);
    await page.getByRole("button", { name: "Continue" }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText(item.title);
    await expect(alert).toContainText(item.fix);
    await expect(alert).not.toContainText(/demo|\{/);
    expect(await page.evaluate(() => localStorage.getItem("nomi.key.anthropic"))).toBeNull();
  });
}
