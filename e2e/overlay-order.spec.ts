import { expect, test, type Locator, type Page } from "@playwright/test";

const REPLAY = "/lesson.html?replay=caching-draw&voice=none&topic=caching&autostart=1";

test.use({ viewport: { width: 1280, height: 800 } });

const topmostAtCentre = async (page: Page, target: Locator): Promise<boolean> => {
  const box = await target.boundingBox();
  if (!box) throw new Error("the menu has no box");
  const handle = await target.elementHandle();
  return page.evaluate(
    ([x, y, node]) => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (node === hit || node.contains(hit));
    },
    [box.x + box.width / 2, box.y + box.height / 2, handle] as const,
  );
};

const addFace = (page: Page) =>
  page.evaluate(() => {
    const face = document.createElement("div");
    face.className = "nomi-face";
    face.dataset["state"] = "live";
    face.style.top = "-200px";
    face.style.pointerEvents = "auto";
    face.style.width = "2000px";
    face.style.height = "2000px";
    document.querySelector(".nomi-shell-face")?.append(face);
  });

test("every menu and tray draws above the tutor's face tile", async ({ page }) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  for (const [button, menu] of [
    ["End lesson", ".nomi-lesson-confirm"],
    ["Board menu", ".nomi-shell-menu .nomi-menu-list"],
    ["More tools", ".nomi-toolbar-tray"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    const list = page.locator(menu);
    await expect(list).toBeVisible();
    await addFace(page);
    expect(await topmostAtCentre(page, list), `${button} is behind the face`).toBe(true);
    await page.evaluate(() => document.querySelector(".nomi-shell-face > .nomi-face:last-child")?.remove());
    await page.keyboard.press("Escape");
    await page.mouse.click(5, 790);
  }
});

test("the End confirm draws above the open Chat panel", async ({ page }) => {
  await page.goto(REPLAY);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  const bar = page.getByRole("toolbar", { name: "Lesson" });
  await bar.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".nomi-board-panel")).toHaveAttribute("data-shown", "true");
  await bar.getByRole("button", { name: "End lesson" }).click();
  const confirm = page.locator(".nomi-lesson-confirm");
  await expect(confirm).toBeVisible();
  expect(await topmostAtCentre(page, confirm)).toBe(true);
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(confirm).toBeHidden();
});
