import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, query: string) => {
  await page.goto(`/ui.html?${query}`);
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
};

for (const [width, height, w, h] of [
  [1280, 800, 176, 132],
  [900, 600, 144, 108],
] as const) {
  test(`at ${width.toString()}x${height.toString()} the face sits top right under the lesson bar, ${w.toString()}x${h.toString()}, and Chat starts under it in a tall window`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, "dock=talking&tip=none&chrome=1&face=full&look=listening");
    const bar = await page.locator(".nomi-lesson-bar").boundingBox();
    const tile = await page.locator(".nomi-face-tile").boundingBox();
    expect(tile?.width).toBe(w);
    expect(tile?.height).toBe(h);
    expect(Math.round((tile?.x ?? 0) + (tile?.width ?? 0))).toBe(width - 16);
    expect(Math.round(tile?.y ?? 0)).toBe(Math.round((bar?.y ?? 0) + (bar?.height ?? 0) + 8));
    await page
      .getByRole("toolbar", { name: "Lesson" })
      .getByRole("button", { name: "Chat", exact: true })
      .click();
    if (height >= 720) {
      const card = await page.locator(".nomi-side-panel-card").boundingBox();
      expect(Math.round(card?.y ?? 0)).toBe(Math.round((tile?.y ?? 0) + (tile?.height ?? 0) + 8));
    } else {
      await expect(page.locator(".nomi-shell")).toHaveAttribute("data-chat-compact", "true");
    }
  });
}

test("the ring shows speaking, listening and interrupted, and interrupted passes back", async ({ page }) => {
  await open(page, "dock=talking&tip=none&chrome=1&face=full&look=speaking");
  const face = page.locator(".nomi-face");
  await expect(face).toHaveAttribute("data-look", "speaking");
  await page.evaluate(() => {
    const f = (window as unknown as { __face: { look: (l: string) => void; interrupted: () => void } })
      .__face;
    f.look("listening");
  });
  await expect(face).toHaveAttribute("data-look", "listening");
  await page.evaluate(() => {
    (window as unknown as { __face: { interrupted: () => void } }).__face.interrupted();
  });
  await expect(face).toHaveAttribute("data-look", "interrupted");
  await expect(page.locator(".nomi-face-stopped")).toBeVisible();
  await expect(face).toHaveAttribute("data-look", "listening", { timeout: 10_000 });
});

test("the face shrinks to an avatar, turns off to voice only, and comes back", async ({ page }) => {
  await open(page, "dock=talking&tip=none&chrome=1&face=full&look=idle");
  const face = page.locator(".nomi-face");
  await page.locator(".nomi-face-tile").hover();
  await page.getByRole("button", { name: "Make it small" }).click();
  await expect(face).toHaveAttribute("data-size", "small");
  const small = await page.locator(".nomi-face-tile").boundingBox();
  expect(small?.width).toBe(56);
  await page.locator(".nomi-face-tile").click();
  await expect(face).toHaveAttribute("data-size", "full");
  await page.locator(".nomi-face-tile").hover();
  await page.getByRole("button", { name: "Face off, voice only" }).click();
  await expect(face).toHaveAttribute("data-size", "off");
  await expect(page.locator(".nomi-face-tile")).toBeHidden();
  await page.getByRole("button", { name: "Show Nomi's face" }).click();
  await expect(face).toHaveAttribute("data-size", "full");
});

test("in a short window Chat docks the face into its header as a small avatar, keeps 160 or more, and stops 8 above the card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, "dock=choice&tip=none&chrome=1&face=full&look=listening");
  const chat = page
    .getByRole("toolbar", { name: "Lesson" })
    .getByRole("button", { name: "Chat", exact: true });
  await chat.click();
  await expect(page.locator(".nomi-face")).toHaveAttribute("data-size", "small");
  await expect(page.locator(".nomi-shell")).toHaveAttribute("data-chat-compact", "true");
  const card = await page.locator(".nomi-side-panel-card").boundingBox();
  const dock = await page.locator(".nomi-dock").boundingBox();
  const header = await page.locator(".nomi-side-panel-header").boundingBox();
  const avatar = await page.locator(".nomi-face-tile").boundingBox();
  const title = await page.locator(".nomi-side-panel-title").boundingBox();
  expect(card?.height ?? 0).toBeGreaterThanOrEqual(160);
  expect(Math.round((card?.y ?? 0) + (card?.height ?? 0))).toBe(Math.round((dock?.y ?? 0) - 8));
  expect(avatar?.width).toBe(28);
  expect(
    (avatar?.y ?? 0) >= (header?.y ?? 0) && (avatar?.y ?? 0) + 28 <= (header?.y ?? 0) + (header?.height ?? 0),
  ).toBe(true);
  expect((avatar?.x ?? 0) + 28).toBeLessThanOrEqual(title?.x ?? 0);
  await chat.click();
  await expect(page.locator(".nomi-face")).toHaveAttribute("data-size", "full");
  await expect(page.locator(".nomi-shell")).toHaveAttribute("data-chat-compact", "false");
});

test("in a tall window Chat leaves the face full size under the lesson bar", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "dock=choice&tip=none&chrome=1&face=full&look=listening");
  await page
    .getByRole("toolbar", { name: "Lesson" })
    .getByRole("button", { name: "Chat", exact: true })
    .click();
  await expect(page.locator(".nomi-face")).toHaveAttribute("data-size", "full");
  await expect(page.locator(".nomi-shell")).toHaveAttribute("data-chat-compact", "false");
});
