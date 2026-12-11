import { expect, test, type Locator, type Page } from "@playwright/test";

const QUESTION = "/lesson.html?replay=choices&voice=none&topic=caching&autostart=1";

const PENDING: Record<string, string> = {
  Lock: "board-tools",
  Hand: "board-tools",
  Selection: "board-tools",
  Rectangle: "board-tools",
  Diamond: "board-tools",
  Ellipse: "board-tools",
  Arrow: "board-tools",
  Line: "board-tools",
  Text: "board-tools",
  Image: "board-tools",
  Eraser: "board-tools",
  "Sticky note": "board-tools",
  Frame: "board-tools",
  Undo: "board-tools",
  Redo: "board-tools",
};

const PENDING_KEYS: Record<string, string> = {
  q: "board-tools",
  h: "board-tools",
  v: "board-tools",
};

const QUIET_WHEN_EMPTY = new Set(["Send"]);

interface Control {
  id: string;
  label: string;
  tip: string | null;
  disabled: boolean;
}

interface Probe {
  events: string;
  marks: number;
  camera: string;
  focus: string;
  url: string;
}

const openQuestion = async (page: Page) => {
  await page.goto(QUESTION);
  await expect(page.locator(".nomi-dock-caption")).toContainText("Guess first", { timeout: 60_000 });
  await expect(page.locator(".nomi-option")).toHaveCount(3);
  await page.evaluate(() => {
    localStorage.setItem("nomi.lesson.tips", JSON.stringify(["chat", "circle"]));
    document.querySelectorAll(".nomi-coach-tip").forEach((tip) => {
      tip.remove();
    });
  });
};

const controls = (page: Page): Promise<Control[]> =>
  page.evaluate(() => {
    const found: Control[] = [];
    const nodes = document.querySelectorAll<HTMLElement>(
      "button, [role=menuitem], [role=slider], a[href], input, textarea, select",
    );
    let n = 0;
    for (const node of nodes) {
      if (node.closest("[hidden], .nomi-tooltip, .nomi-coach-tip")) continue;
      const box = node.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (!hit || !(hit === node || node.contains(hit))) continue;
      const id = `c${(n++).toString()}`;
      node.dataset["sweep"] = id;
      found.push({
        id,
        label: node.getAttribute("aria-label") ?? node.textContent.trim(),
        tip: node.dataset["tip"] ?? null,
        disabled: (node as HTMLButtonElement).disabled,
      });
    }
    return found;
  });

const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => {
    const app = (
      window as unknown as {
        __app: { controller: { debugState: () => { events: string[] } }; marks: () => unknown[] };
      }
    ).__app;
    const viewport = document.querySelector<HTMLElement>(".viewport");
    const active = document.activeElement;
    return {
      events: app.controller.debugState().events.join("|"),
      marks: app.marks().length,
      camera: ["zoom", "x", "y"].map((key) => viewport?.dataset[key] ?? "").join(" "),
      focus: active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? "text" : "",
      url: location.href,
    };
  });

const snapshot = (page: Page, own: string | null): Promise<string[]> =>
  page.evaluate((own) => {
    const skip = `.nomi-tooltip, .nomi-dock-caption, .nomi-dock-working, .nomi-wave, iframe${own === null ? "" : `, [data-sweep="${own}"]`}`;
    const lines: string[] = [];
    for (const element of document.body.querySelectorAll("*")) {
      if (element.closest(skip)) continue;
      const attrs = [...element.attributes]
        .filter((attr) => !["style", "data-tip", "data-sweep"].includes(attr.name))
        .map((attr) => `${attr.name}=${attr.value}`)
        .join(" ");
      const text = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => (node.textContent ?? "").trim())
        .join("");
      lines.push(`${element.tagName} ${attrs} ${text}`);
    }
    return lines.sort();
  }, own);

const effectOf = async (page: Page, target: Locator | null, run: () => Promise<void>): Promise<string[]> => {
  const own = target === null ? null : await target.getAttribute("data-sweep");
  const before = await probe(page);
  const dom = (await snapshot(page, own)).join("\n");
  await run();
  await page.waitForTimeout(500);
  if (page.url() !== before.url) return ["navigated"];
  const after = await probe(page);
  const effects: string[] = [];
  if (after.events !== before.events) effects.push("controller event");
  if (after.marks !== before.marks) effects.push("app mark");
  if (after.camera !== before.camera) effects.push("camera");
  if (after.focus !== before.focus) effects.push("focus");
  if ((await snapshot(page, own)).join("\n") !== dom) effects.push("dom");
  return effects;
};

const keysOf = (tip: string | null): string[] => {
  const cut = tip?.indexOf(" — ") ?? -1;
  if (tip === null || cut < 0) return [];
  return tip
    .slice(cut + 3)
    .split(" or ")
    .map((key) => key.trim())
    .filter((key) => key.length === 1)
    .map((key) => key.toLowerCase());
};

test.use({ viewport: { width: 1280, height: 800 } });

test("every visible control and every key in a tooltip does something on the lesson page", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await openQuestion(page);
  const listed = await controls(page);
  const dead: string[] = [];
  const mocked: string[] = [];
  const keys = new Set<string>();
  let fresh = true;

  for (const control of listed) {
    for (const key of keysOf(control.tip)) keys.add(key);
    if (control.label in PENDING) continue;
    if (control.disabled) {
      if (/coming soon|not available|soon/i.test(control.tip ?? "")) mocked.push(control.label);
      continue;
    }
    if (QUIET_WHEN_EMPTY.has(control.label)) continue;
    if (!fresh) {
      await openQuestion(page);
      await controls(page);
    }
    fresh = false;
    const target = page.locator(`[data-sweep="${control.id}"]`);
    const effects = await effectOf(page, target, async () => {
      const tag = await target.evaluate((node) => node.tagName);
      if (tag === "INPUT" || tag === "TEXTAREA") {
        await target.click();
        await page.keyboard.type("x");
      } else {
        await target.click();
      }
    });
    if (effects.length === 0) dead.push(control.label);
  }

  for (const key of keys) {
    if (key in PENDING_KEYS) continue;
    await openQuestion(page);
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const effects = await effectOf(page, null, () => page.keyboard.press(key));
    if (effects.length === 0) dead.push(`key ${key}`);
  }

  expect(mocked, "disabled controls that say they are coming soon").toEqual([]);
  expect(dead, "controls and keys that do nothing").toEqual([]);
});

test("the pending list only names controls that are still there", async ({ page }) => {
  await openQuestion(page);
  const labels = new Set((await controls(page)).map((control) => control.label));
  await page.getByRole("button", { name: "More tools" }).click();
  for (const control of await controls(page)) labels.add(control.label);
  const gone = Object.keys(PENDING).filter((label) => !labels.has(label));
  expect(gone, "pending entries to delete from this spec").toEqual([]);
});

test("every menu item does something", async ({ page }) => {
  test.setTimeout(300_000);
  await openQuestion(page);
  await page.getByRole("button", { name: "Board menu" }).click();
  const items = await page.getByRole("menuitem").allTextContents();
  expect(items.length).toBeGreaterThan(0);
  const dead: string[] = [];
  for (const item of items) {
    await openQuestion(page);
    await page.getByRole("button", { name: "Zoom out" }).click();
    await page.getByRole("button", { name: "Zoom out" }).click();
    await page.waitForTimeout(400);
    const menu = page.locator(".nomi-menu-wrap");
    await menu.evaluate((node) => {
      node.setAttribute("data-sweep", "menu");
    });
    await page.getByRole("button", { name: "Board menu" }).click();
    const effects = await effectOf(page, menu, () =>
      page.getByRole("menuitem", { name: item, exact: true }).click(),
    );
    if (effects.length === 0) dead.push(item);
  }
  expect(dead).toEqual([]);
});
