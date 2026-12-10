import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

interface Figma {
  Spacing: Record<string, { $value: number }>;
  CornerRadius: Record<string, { $value: number }>;
  StrokeWeight: Record<string, { $value: number }>;
  IconSize: Record<string, { $value: number }>;
  IconWeight: Record<string, { $value: number }>;
  Color: Record<string, { $value: string | Record<string, string> }>;
  Typography: Record<
    string,
    { $value: { fontFamily: string; fontSize: number; lineHeight: number; letterSpacing: number } }
  >;
}

const figma = JSON.parse(readFileSync("src/ui/figma-tokens.json", "utf8")) as Figma;

const variable = (page: Page, name: string): Promise<string> =>
  page.evaluate(
    (key) => getComputedStyle(document.documentElement).getPropertyValue(key).trim(),
    `--nomi-${name}`,
  );

const open = async (page: Page, theme?: string) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => {
    problems.push(error.message);
  });
  await page.goto(theme ? `/ui.html?theme=${theme}` : "/ui.html");
  await expect(page.locator("html")).toHaveAttribute("data-fonts", "ready");
  return problems;
};

test("spacing, radii, strokes and icon sizes equal the Figma export", async ({ page }) => {
  const problems = await open(page);
  for (const [name, token] of Object.entries(figma.Spacing)) {
    expect(await variable(page, `space-${name.toLowerCase()}`)).toBe(`${token.$value.toString()}px`);
  }
  const radii: Record<string, string> = { XS: "xs", S: "s", M: "m", L: "l", XL: "xl" };
  for (const [name, token] of Object.entries(figma.CornerRadius)) {
    expect(await variable(page, `radius-${radii[name] ?? name}`)).toBe(`${token.$value.toString()}px`);
  }
  const strokes: Record<string, string> = { Light: "light", Heavy: "heavy", ExtraHeavy: "extra" };
  for (const [name, token] of Object.entries(figma.StrokeWeight)) {
    expect(await variable(page, `stroke-${strokes[name] ?? name}`)).toBe(`${token.$value.toString()}px`);
  }
  for (const [name, token] of Object.entries(figma.IconSize)) {
    expect(await variable(page, `icon-${name.toLowerCase()}`)).toBe(`${token.$value.toString()}px`);
  }
  for (const [name, token] of Object.entries(figma.IconWeight)) {
    expect(await variable(page, `icon-weight-${name.toLowerCase()}`)).toBe(`${token.$value.toString()}px`);
  }
  expect(problems).toEqual([]);
});

test("colors equal the Figma export (desktop palette)", async ({ page }) => {
  await open(page);
  const names: Record<string, string> = {
    Primary: "primary",
    Secondary: "secondary",
    Black: "black",
    Tertiary: "tertiary",
    Error: "error",
    Warning: "warning",
    Success: "success",
    White: "white",
    InactiveFill: "inactive-fill",
    InactiveText: "inactive-text",
    InputFieldBG: "input-bg",
    InputFieldStroke: "input-stroke",
    "AccentColor (Desktop)": "accent",
    Hovered: "hovered",
    "Selected Stroke (Desktop)": "selected-stroke",
    "Accent Color": "accent-blue",
  };
  for (const [name, token] of Object.entries(figma.Color)) {
    const key = names[name];
    if (key === undefined) throw new Error(`no web name for Figma color ${name}`);
    const expected = typeof token.$value === "string" ? token.$value : token.$value["Desktop"];
    expect(await variable(page, `figma-${key}`)).toBe(expected);
  }
});

test("type styles equal the Figma export and the fonts load", async ({ page }) => {
  await open(page);
  const names: Record<string, string> = {
    H1: "h1",
    H2: "h2",
    H3: "h3",
    Body: "body",
    "Secondary Body": "secondary-body",
    Caption: "caption",
    Label: "label",
    "Button Text": "button-text",
    "Nomi/answerSerif": "answer-serif",
    "Nomi/meta": "meta",
    Display1: "display-1",
  };
  for (const [name, token] of Object.entries(figma.Typography)) {
    const key = names[name];
    if (key === undefined) continue;
    const style = await page.locator(`[data-type="${key}"] > span:last-child`).evaluate((node) => {
      const computed = getComputedStyle(node);
      return {
        size: computed.fontSize,
        line: computed.lineHeight,
        tracking: computed.letterSpacing,
        family: computed.fontFamily,
      };
    });
    const font = token.$value;
    expect(style.size).toBe(`${font.fontSize.toString()}px`);
    expect(style.line).toBe(`${font.lineHeight.toString()}px`);
    expect(parseFloat(style.tracking === "normal" ? "0" : style.tracking), key).toBeCloseTo(
      font.letterSpacing,
      2,
    );
    expect(style.family).toContain(font.fontFamily);
  }
  for (const face of [
    "500 16px 'DM Sans'",
    "400 14px Inter",
    "600 12px Inter",
    "400 15px 'Source Serif 4'",
    "400 11px 'IBM Plex Mono'",
  ]) {
    expect(await page.evaluate((spec) => document.fonts.check(spec), face)).toBe(true);
  }
});

test("dark palette swaps the semantic colors and keeps the sizes", async ({ page }) => {
  await open(page, "dark");
  expect(await variable(page, "background")).toBe("#212121");
  expect(await variable(page, "surface")).toBe("#262626");
  expect(await variable(page, "text-primary")).toBe("#ececec");
  expect(await variable(page, "space-m")).toBe("16px");
});

test("every icon in the table draws, and line icons use the thin weight", async ({ page }) => {
  const problems = await open(page);
  const icons = page.locator(".gallery-icon");
  expect(await icons.count()).toBeGreaterThan(100);
  const empty = await page
    .locator(".gallery-icon .nomi-icon")
    .evaluateAll((nodes) => nodes.filter((node) => node.querySelector("path") === null).length);
  expect(empty).toBe(0);
  const width = await page
    .locator('[data-icon="microphone"] .nomi-icon[data-size="m"] path')
    .evaluate((node) => getComputedStyle(node).strokeWidth);
  expect(width).toBe("1.1px");
  expect(problems).toEqual([]);
  await page.screenshot({ path: "test-results/ui-tokens-light.png", fullPage: true });
});
