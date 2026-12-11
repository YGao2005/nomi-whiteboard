import { expect, test } from "@playwright/test";
import {
  GW,
  RESET_CLOCK,
  card,
  dayLimit,
  faceSpeaks,
  marks,
  reach,
  refusal,
  rehearse,
  status,
  toast,
  turn,
} from "./support/rehearse";

test.use({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });

for (const [name, body] of [
  ["no lessons are left", { ai: true, tavus: true, lessons_left: 0, budget_left_usd: 2 }],
  ["no budget is left", { ai: true, tavus: true, lessons_left: 4, budget_left_usd: 0 }],
] as const) {
  test(`${name}: the entry says so and when it resets, and no lesson can start`, async ({ page }) => {
    const { seen } = await rehearse(page, [status(body)], "", false);
    await page.goto(`/lesson.html?gw=${encodeURIComponent(GW)}#code=test-code-0000000000`);
    await expect(page.getByRole("heading", { name: "This invite is out of time for today" })).toBeVisible();
    await expect(page.locator(".start-text")).toContainText("It works again at");
    await expect(page.locator(".start-chip")).toHaveCount(0);
    expect(seen.filter((call) => call.path !== "/status")).toEqual([]);
  });
}

test("a lesson start refused for today: an end card with the reset time, no call and no model request", async ({
  page,
}) => {
  const { seen } = await rehearse(page, [(path) => (path === "/ai/start" ? dayLimit() : undefined)]);
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect(page.getByRole("heading", { name: "Today's lessons are used up" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator(".nomi-app-card")).toContainText(`You can start again at ${RESET_CLOCK}.`);
  expect(seen.filter((call) => call.path === "/ai/start")).toHaveLength(1);
  expect(seen.some((call) => call.path === "/ai/chat" || call.path === "/tavus/start")).toBe(false);
});

test("a lesson takes one start with a fresh key, and gives it back when the first answer fails", async ({
  page,
}) => {
  const { seen } = await rehearse(page, [
    (path) => (path === "/ai/chat" ? refusal(502, { error: "provider_error" }) : undefined),
  ]);
  await page.getByRole("button", { name: "How do the gears on a bicycle work?" }).click();
  await expect
    .poll(() => seen.filter((call) => call.path === "/ai/start/release").length, { timeout: 30_000 })
    .toBe(1);
  const starts = seen.filter((call) => call.path === "/ai/start");
  expect(starts).toHaveLength(1);
  const taken = JSON.parse(starts[0]?.body ?? "{}") as { kind: string; key: string };
  expect(taken.kind).toBe("lesson");
  expect(taken.key).toMatch(/^[A-Za-z0-9_-][A-Za-z0-9_/-]{0,63}$/);
  expect(JSON.parse(seen.find((call) => call.path === "/ai/start/release")?.body ?? "{}")).toEqual(taken);
});

test("the daily budget runs out mid-lesson: the paid turn stays, the end card says why and when, the board saves, and no paid check runs", async ({
  page,
}) => {
  const { seen, roles } = await rehearse(page, [turn(2, dayLimit)]);
  await reach(page);
  await faceSpeaks(page);
  await expect(page.getByRole("button", { name: "Spot the real germ fast" })).toBeVisible({
    timeout: 40_000,
  });
  await page.getByRole("button", { name: "Spot the real germ fast" }).click();
  const ended = card(page).locator('[data-ending="ended"]');
  await expect(ended).toContainText(`You can start again at ${RESET_CLOCK}.`, { timeout: 30_000 });
  await expect(ended).toContainText("Your board stays here");
  await expect(page.locator("#app")).toHaveAttribute("data-app", "ended");
  await expect(page.locator(".viewport iframe")).toHaveCount(1);
  await expect(page.locator(".slot-label")).toHaveCount(1);
  const saved = page.waitForEvent("download");
  await ended.getByRole("button", { name: "Save the board as a picture" }).click();
  expect((await saved).suggestedFilename()).toMatch(/bicycle.*\.png$/);
  const calls = roles().length;
  await page.waitForTimeout(2_000);
  expect(roles().length).toBe(calls);
  expect(seen.some((call) => call.body.includes("3-question check"))).toBe(false);
  expect((await marks(page)).some((m) => m.name === "call-ended" && m.detail === "leave")).toBe(true);
});

test("an invite that ends mid-lesson says so in plain words and keeps the board", async ({ page }) => {
  await rehearse(page, [turn(2, () => refusal(401, { error: "unauthorized" }))]);
  await reach(page);
  await faceSpeaks(page);
  await expect(page.getByRole("button", { name: "Spot the real germ fast" })).toBeVisible({
    timeout: 40_000,
  });
  await page.getByRole("button", { name: "Spot the real germ fast" }).click();
  await expect(toast(page)).toContainText("This invite code is not valid, or it has ended.", {
    timeout: 30_000,
  });
  await expect(page.locator(".viewport iframe")).toHaveCount(1);
  await expect(page.locator(".slot-label")).toHaveCount(1);
});

test("the board picture sent to the tutor stays under the server's image cap, even for a busy board", async ({
  page,
}) => {
  await page.goto("/");
  const sizes = await page.evaluate(async () => {
    const get = async (path: string) => (await import(path)) as unknown;
    const { shrink } = (await get(
      "/src/lesson/controller/look.ts",
    )) as typeof import("../src/lesson/controller/look");
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1000;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    const pixels = context.createImageData(canvas.width, canvas.height);
    for (let at = 0; at < pixels.data.length; at += 1)
      pixels.data[at] = at % 4 === 3 ? 255 : Math.floor(Math.random() * 256);
    context.putImageData(pixels, 0, 0);
    const quiet = document.createElement("canvas");
    quiet.width = 1600;
    quiet.height = 1000;
    return {
      busy: (await shrink(canvas.toDataURL("image/png"))).length,
      quiet: (await shrink(quiet.toDataURL("image/png"))).length,
    };
  });
  expect(sizes.busy).toBeLessThanOrEqual(260_000);
  expect(sizes.quiet).toBeLessThanOrEqual(260_000);
});
