import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Wasm } from "../src/lesson/brain";
import type { ModelRequest, Out, PromptAssets } from "../src/lesson/types";

interface Case {
  concept: string;
  webgl: boolean;
  packs: string[];
  request: ModelRequest;
  system: string;
  user: string;
}

const cases = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "packages",
      "lesson-wasm",
      "test",
      "fixtures",
      "prompt-native.json",
    ),
    "utf8",
  ),
) as Case[];

interface Holder {
  wasm: Wasm;
  assets: PromptAssets;
}

test.describe("the prompt the wasm lesson fills is the prompt native fills", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.evaluate(async () => {
      const get = async (path: string) => (await import(path)) as unknown;
      const brain = (await get("/src/lesson/brain.ts")) as { load: () => Promise<Wasm> };
      const prompt = (await get("/src/lesson/prompt.ts")) as {
        loadPromptAssets: () => Promise<PromptAssets>;
      };
      const holder = window as unknown as Holder;
      holder.wasm = await brain.load();
      holder.assets = await prompt.loadPromptAssets();
    });
  });

  test("the fixture covers a topic with no picture pack and a topic with packs, with 3D on and off", () => {
    expect(cases.map((c) => [c.concept, c.webgl])).toEqual([
      ["caching", true],
      ["caching", false],
      ["heart", true],
      ["heart", false],
    ]);
    expect(cases[0]?.packs).toEqual(["tabler@2"]);
    expect(cases[2]?.packs).toEqual(["anatomy@2", "health-icons@3"]);
    expect(cases[0]?.system).not.toEqual(cases[1]?.system);
  });

  for (const expected of cases) {
    test(`${expected.concept} with 3D ${expected.webgl ? "on" : "off"}: the request, the system text and the user text equal the native ones`, async ({
      page,
    }) => {
      const out = await page.evaluate(
        ([concept, webgl]) => {
          const { wasm, assets } = window as unknown as Holder;
          const lesson = new wasm.Lesson(
            JSON.stringify({
              pace: "now",
              concept,
              webgl,
              learner: { background: [concept] },
            }),
          );
          lesson.set_prompt(JSON.stringify(assets));
          const start = { type: "start", kind: "lesson", concept, conceptual: true };
          const result = JSON.parse(lesson.event(JSON.stringify(start), 0)) as Out[];
          lesson.free();
          return result;
        },
        [expected.concept, expected.webgl] as const,
      );
      const call = out.find((item) => "call" in item);
      const asked = call && "call" in call ? call.call : null;
      expect(asked?.request).toEqual(expected.request);
      expect(asked?.chat).toEqual({ role: "tutor", system: expected.system, user: expected.user });
    });
  }

  test("a slide report that says there is no WebGL turns the 3D block off for the next call", async ({
    page,
  }) => {
    const system = await page.evaluate(() => {
      const { wasm, assets } = window as unknown as Holder;
      const lesson = new wasm.Lesson(
        JSON.stringify({ pace: "now", concept: "caching", learner: { background: ["caching"] } }),
      );
      lesson.set_prompt(JSON.stringify(assets));
      lesson.slide_report("none", JSON.stringify({ webgl: false }));
      const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
      const out = JSON.parse(lesson.event(JSON.stringify(start), 0)) as Out[];
      lesson.free();
      const call = out.find((item) => "call" in item);
      return call && "call" in call ? call.call.chat?.system : null;
    });
    expect(system).toBe(cases[1]?.system);
  });

  test("a prompt that cannot be filled fails the turn before the request, with no model call", async ({
    page,
  }) => {
    const out = await page.evaluate(() => {
      const { wasm, assets } = window as unknown as Holder;
      const lesson = new wasm.Lesson(
        JSON.stringify({ pace: "now", concept: "caching", learner: { background: ["caching"] } }),
      );
      const broken = { ...assets, template: assets.template.replace("{{kind}}", "{{nothing}}") };
      lesson.set_prompt(JSON.stringify(broken));
      const start = { type: "start", kind: "lesson", concept: "caching", conceptual: true };
      const result = JSON.parse(lesson.event(JSON.stringify(start), 0)) as Out[];
      lesson.free();
      return result;
    });
    expect(out.some((item) => "call" in item)).toBe(false);
    const kinds = out.map((item) =>
      "step" in item ? `step:${item.step.event.type}` : "effect" in item ? item.effect.type : "other",
    );
    expect(kinds.indexOf("step:stream_error")).toBeGreaterThan(0);
    expect(kinds.indexOf("step:stream_error")).toBeLessThan(kinds.indexOf("request"));
    const failed = out.find((item) => "step" in item && item.step.event.type === "stream_error");
    expect(failed && "step" in failed ? failed.step.event["message"] : "").toBe(
      "no value for placeholder {{nothing}}",
    );
  });

  test("set_prompt refuses a template of another version", async ({ page }) => {
    const message = await page.evaluate(() => {
      const { wasm, assets } = window as unknown as Holder;
      const lesson = new wasm.Lesson(JSON.stringify({ pace: "now", concept: "caching" }));
      try {
        lesson.set_prompt(
          JSON.stringify({ ...assets, template: assets.template.replace("version: 17", "version: 18") }),
        );
        return "";
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      } finally {
        lesson.free();
      }
    });
    expect(message).toContain("version 18");
  });
});
