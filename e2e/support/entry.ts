import { expect, type Page } from "@playwright/test";

export const TEST_CODE = "test-code-0000000000";

export const openInvite = async (page: Page, query: string, code = TEST_CODE): Promise<void> => {
  await page.goto(`/lesson.html?${query}#code=${code}`);
  await expect(page.getByRole("heading", { name: "What do you want to work on?" })).toBeVisible();
};

export const pickFirst = async (page: Page): Promise<void> => {
  await page.locator(".start-chip").first().click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
};

export const enterOwnKeys = async (
  page: Page,
  query: string,
  keys: { anthropic: string; tavus: string },
): Promise<void> => {
  await page.goto(`/lesson.html?${query}`);
  await page.getByRole("button", { name: "Developer? Use your own keys" }).click();
  await page.getByLabel("Anthropic API key").fill(keys.anthropic);
  await page.getByLabel("Tavus API key").fill(keys.tavus);
  await page.getByRole("button", { name: "Continue" }).click();
};
