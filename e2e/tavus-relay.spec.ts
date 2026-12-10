import { expect, test, type Page } from "@playwright/test";
import type { Rig, RigOptions } from "./support/tavus-rig";

declare global {
  interface Window {
    rig: Rig;
    said: string[];
  }
}

const rigPath = "/e2e/support/tavus-rig.ts";

const live = async (page: Page, options: RigOptions = {}) => {
  await page.goto("/ui.html");
  await page.evaluate(
    async ({ path, o }) => {
      const { makeRig } = (await import(path)) as typeof import("./support/tavus-rig");
      window.rig = makeRig(o);
      window.said = [];
      await window.rig.call.start();
    },
    { path: rigPath, o: options },
  );
};

const say = (page: Page, text: string) =>
  page.evaluate((line) => {
    window.rig.speaker.say(line, {
      word: (at) => window.said.push(`word:${at.toString()}`),
      done: () => window.said.push(`done:${line}`),
      cut: () => window.said.push(`cut:${line}`),
    });
  }, text);

const said = (page: Page) => page.evaluate(() => window.said);
const echoes = (page: Page) => page.evaluate(() => window.rig.echoes());
const interrupts = (page: Page) => page.evaluate(() => window.rig.interrupts());

const palStarts = (page: Page, inference = "i1") =>
  page.evaluate((id) => {
    window.rig.pal("conversation.started_speaking", {}, id);
  }, inference);
const palStops = (page: Page, interrupted = false, inference = "i1") =>
  page.evaluate(
    ([flag, id]) => {
      window.rig.pal("conversation.stopped_speaking", { interrupted: flag, duration: 2.1 }, id);
    },
    [interrupted, inference] as const,
  );

test.describe("the tutor's lines go out as echo, in order", () => {
  test("one line at a time: the next echo waits for the previous stopped_speaking", async ({ page }) => {
    await live(page);
    await page.evaluate(() => {
      const lines = ["First line.", "Second line.", "Third line."];
      const next = (i: number) => {
        const text = lines[i];
        if (text === undefined) return;
        window.rig.speaker.say(text, {
          word: () => window.said.push(`word:${i.toString()}`),
          done: () => {
            window.said.push(`done:${i.toString()}`);
            next(i + 1);
          },
        });
      };
      next(0);
    });
    expect(await echoes(page)).toEqual(["First line."]);
    await palStarts(page, "a");
    await palStops(page, false, "a");
    expect(await echoes(page)).toEqual(["First line.", "Second line."]);
    await palStarts(page, "b");
    await palStops(page, false, "b");
    await palStarts(page, "c");
    await palStops(page, false, "c");
    expect(await echoes(page)).toEqual(["First line.", "Second line.", "Third line."]);
    expect(await said(page)).toEqual(["word:0", "done:0", "word:1", "done:1", "word:2", "done:2"]);
  });

  test("the newer event names and a pal utterance echo do not confuse it", async ({ page }) => {
    await live(page);
    await say(page, "Hello.");
    await page.evaluate(() => {
      window.rig.pal("conversation.utterance", { speech: "Hello." }, "z");
      window.rig.pal("conversation.replica.started_speaking", {}, "z");
      window.rig.pal("conversation.replica.stopped_speaking", {}, "z");
    });
    expect(await said(page)).toEqual(["word:0", "done:Hello."]);
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual([]);
  });

  test("a line that never starts still ends, so the lesson does not stall", async ({ page }) => {
    await live(page, { speaker: { startTimeoutMs: 300 } });
    await say(page, "Silent line.");
    await expect.poll(() => said(page)).toEqual(["done:Silent line."]);
    expect(await interrupts(page)).toBe(1);
  });

  test("a line that never stops ends at the longest-line limit", async ({ page }) => {
    await live(page, { speaker: { longestLineMs: 300 } });
    await say(page, "Long line.");
    await palStarts(page);
    await expect.poll(() => said(page)).toEqual(["word:0", "done:Long line."]);
  });
});

test.describe("the learner's speech becomes a lesson turn, and Tavus's own LLM stays quiet", () => {
  test("the learner's utterance is heard, then the turn is sent; the pal's own utterance and the hand_to_tutor call are ignored", async ({
    page,
  }) => {
    await live(page);
    await page.evaluate(() => {
      const r = window.rig;
      r.user("conversation.started_speaking");
      r.user("conversation.utterance", { speech: "I think the colonists were angry." });
      r.pal("conversation.utterance", { speech: "Anything the pal says." });
      r.raw({
        event_type: "conversation.tool_call",
        properties: { name: "hand_to_tutor", arguments: '{"utterance":"I think"}', tool_call_id: "t1" },
      });
    });
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual([
      "talk",
      "hear:I think the colonists were angry.|",
      "talk",
    ]);
    expect(await page.evaluate(() => window.rig.sent)).toEqual([]);
  });

  test("speech Tavus makes on its own is cut at once", async ({ page }) => {
    await live(page);
    await palStarts(page, "stray");
    expect(await interrupts(page)).toBe(1);
    expect(await page.evaluate(() => window.rig.speaker.strays)).toBe(1);
  });
});

test.describe("floor rules", () => {
  test("the learner speaks over Tavus: the line is cut, the turn goes to the lesson, the next line is spoken", async ({
    page,
  }) => {
    await live(page);
    await say(page, "A long explanation.");
    await palStarts(page);
    await page.evaluate(() => {
      window.rig.user("conversation.started_speaking");
    });
    await palStops(page, true);
    await page.evaluate(() => {
      window.rig.user("conversation.utterance", { speech: "wait, why?" });
    });
    expect(await said(page)).toEqual(["word:0", "cut:A long explanation."]);
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual(["talk", "hear:wait, why?|", "talk"]);
    await say(page, "Good question.");
    await palStarts(page, "j");
    await palStops(page, false, "j");
    expect(await echoes(page)).toEqual(["A long explanation.", "Good question."]);
    expect((await said(page)).slice(-1)).toEqual(["done:Good question."]);
  });

  test("typing stops Tavus mid-line and holds the next line until the box is empty", async ({ page }) => {
    await live(page);
    await say(page, "Talking now.");
    await palStarts(page);
    await page.evaluate(() => {
      window.rig.relay.floor("typing", true);
    });
    expect(await interrupts(page)).toBe(1);
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual(["composing"]);
    await palStops(page, true);
    expect(await said(page)).toEqual(["word:0", "cut:Talking now."]);
    await say(page, "Held line.");
    expect(await echoes(page)).toEqual(["Talking now."]);
    await page.evaluate(() => {
      window.rig.relay.floor("typing", false);
    });
    expect(await echoes(page)).toEqual(["Talking now.", "Held line."]);
  });

  test("the pen going down holds the floor the same way, and typing plus pen release together", async ({
    page,
  }) => {
    await live(page);
    await page.evaluate(() => {
      window.rig.relay.floor("pen", true);
      window.rig.relay.floor("typing", true);
    });
    await say(page, "Not yet.");
    expect(await echoes(page)).toEqual([]);
    await page.evaluate(() => {
      window.rig.relay.floor("pen", false);
    });
    expect(await echoes(page)).toEqual([]);
    await page.evaluate(() => {
      window.rig.relay.floor("typing", false);
    });
    expect(await echoes(page)).toEqual(["Not yet."]);
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual(["composing"]);
  });

  test("stop() cuts the line in flight and forgets a held one", async ({ page }) => {
    await live(page);
    await say(page, "Going.");
    await palStarts(page);
    await page.evaluate(() => {
      window.rig.speaker.stop();
    });
    expect(await interrupts(page)).toBe(1);
    await palStops(page, true);
    expect(await said(page)).toEqual(["word:0"]);
    await page.evaluate(() => {
      window.rig.relay.floor("typing", true);
    });
    await say(page, "Forgotten.");
    await page.evaluate(() => {
      window.rig.speaker.stop();
      window.rig.relay.floor("typing", false);
    });
    expect(await echoes(page)).toEqual(["Going."]);
  });
});

test.describe("Raven", () => {
  test("a confused perception call becomes one stuck turn per quiet window; other tools are ignored", async ({
    page,
  }) => {
    await live(page, { relay: { quietMs: 400 } });
    await page.evaluate(() => {
      const r = window.rig;
      const call = (name: string) => {
        r.raw({
          event_type: "conversation.perception_tool_call",
          properties: { name, arguments: '{"cue":"frown"}', modality: "vision" },
        });
      };
      call("nomi_probe_confused");
      call("nomi_probe_confused");
      call("nomi_probe_nods");
    });
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual(["stuck"]);
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.rig.raw({
        event_type: "conversation.perception_tool_call",
        properties: { name: "nomi_probe_confused", arguments: "{}" },
      });
    });
    expect(await page.evaluate(() => window.rig.lessonLog)).toEqual(["stuck", "stuck"]);
  });
});

test("pointer events on the canvas hold the floor through watchPen", async ({ page }) => {
  await live(page);
  await page.evaluate(async (path) => {
    const { watchPen } = (await import(path)) as typeof import("../src/tavus/relay");
    const canvas = document.createElement("div");
    canvas.id = "pen-canvas";
    canvas.style.cssText = "position:fixed;inset:0;width:200px;height:200px";
    document.body.append(canvas);
    watchPen(canvas, window.rig.relay);
  }, "/src/tavus/relay.ts");
  await say(page, "Talking.");
  await palStarts(page);
  await page.mouse.move(50, 50);
  await page.mouse.down();
  expect(await interrupts(page)).toBe(1);
  expect(await page.evaluate(() => window.rig.relay.holding)).toBe(true);
  await page.mouse.up();
  expect(await page.evaluate(() => window.rig.relay.holding)).toBe(false);
});
