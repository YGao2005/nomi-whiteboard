import { test, expect, type Page } from "@playwright/test";
import { Learner, browserArgs } from "../s6/learner";
import {
  GATEWAY,
  drop,
  gateway,
  head,
  midLesson,
  notice,
  ok,
  planStreams,
  watch,
  begin,
  type AppWindow,
  type Planned,
} from "./kit";
import { frame } from "../support/sse";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const fakeSpeech = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    let speaking = false;
    const fake = {
      get speaking() {
        return speaking;
      },
      speak: (utterance: SpeechSynthesisUtterance) => {
        speaking = true;
        const words = utterance.text.split(/\s+/);
        let at = 0;
        words.forEach((word, index) => {
          const charIndex = at;
          at += word.length + 1;
          timers.push(
            setTimeout(
              () => {
                utterance.onboundary?.({ charIndex, charLength: word.length } as SpeechSynthesisEvent);
              },
              150 * (index + 1),
            ),
          );
        });
        timers.push(
          setTimeout(
            () => {
              speaking = false;
              utterance.onend?.({} as SpeechSynthesisEvent);
            },
            150 * (words.length + 1),
          ),
        );
      },
      cancel: () => {
        speaking = false;
        timers.splice(0).forEach(clearTimeout);
      },
      getVoices: () => [],
      pause: () => undefined,
      resume: () => undefined,
      onvoiceschanged: null,
      paused: false,
      pending: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
    };
    Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
  });
};

interface Tab {
  hide: () => void;
  show: () => void;
  ticks: number;
}

type TabWindow = Window & { __tab: Tab };

const freezable = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const real = {
      setTimeout: window.setTimeout.bind(window),
      setInterval: window.setInterval.bind(window),
      requestAnimationFrame: window.requestAnimationFrame.bind(window),
      clearTimeout: window.clearTimeout.bind(window),
      clearInterval: window.clearInterval.bind(window),
      cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    };
    let hidden = false;
    const held = new Map<number, () => void>();
    const gate = (id: () => number, run: () => void) => () => {
      if (hidden) held.set(id(), run);
      else run();
    };
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const call = () => {
        if (typeof fn === "function") (fn as (...rest: unknown[]) => void)(...args);
      };
      const id: number = real.setTimeout(
        gate(() => id, call),
        ms,
      );
      return id;
    }) as typeof setTimeout;
    window.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const call = () => {
        if (typeof fn === "function") (fn as (...rest: unknown[]) => void)(...args);
      };
      const id: number = real.setInterval(
        gate(() => id, call),
        ms,
      );
      return id;
    }) as typeof setInterval;
    window.requestAnimationFrame = (fn) => {
      const id: number = real.requestAnimationFrame((at) => {
        gate(
          () => -id,
          () => {
            fn(at);
          },
        )();
      });
      return id;
    };
    const drop = (id: unknown) => {
      if (typeof id === "number") {
        held.delete(id);
        held.delete(-id);
      }
    };
    window.clearTimeout = (id) => {
      drop(id);
      real.clearTimeout(id);
    };
    window.clearInterval = (id) => {
      drop(id);
      real.clearInterval(id);
    };
    window.cancelAnimationFrame = (id) => {
      drop(id);
      real.cancelAnimationFrame(id);
    };
    const visibility = (hide: boolean) => {
      hidden = hide;
      Object.defineProperty(document, "visibilityState", {
        value: hide ? "hidden" : "visible",
        configurable: true,
      });
      Object.defineProperty(document, "hidden", { value: hide, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const tab: Tab = {
      ticks: 0,
      hide: () => {
        visibility(true);
      },
      show: () => {
        visibility(false);
        const due = [...held.values()];
        held.clear();
        for (const run of due) real.setTimeout(run, 0);
      },
    };
    (window as unknown as TabWindow).__tab = tab;
    window.setInterval(() => {
      tab.ticks += 1;
    }, 100);
  });
};

const everyFrame = async (page: Page, op: "hide" | "show"): Promise<void> => {
  for (const frame of page.frames()) {
    await frame
      .evaluate((name) => {
        (window as unknown as { __tab?: Tab }).__tab?.[name]();
      }, op)
      .catch(() => undefined);
  }
};

const hideTab = async (page: Page, ms: number): Promise<void> => {
  const probe = () => page.evaluate(() => (window as unknown as TabWindow).__tab.ticks);
  const before = await probe();
  await everyFrame(page, "hide");
  await page.waitForTimeout(ms);
  await everyFrame(page, "show");
  expect((await probe()) - before).toBeLessThan(ms / 100 / 2);
};

test("a tab hidden while Nomi speaks is not stuck when it is visible again", async ({ page }) => {
  const problems = watch(page);
  await freezable(page);
  await fakeSpeech(page);
  await gateway(page, [ok(), ok()]);
  await page.goto(`/lesson.html?voice=browser&gw=${encodeURIComponent(GATEWAY)}`);
  await page.getByRole("tab", { name: "Use an invite code" }).click();
  await page.getByLabel("Invite code").fill("test-code-0000000000");
  await page.locator(".start-chip").first().click();
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await expect
    .poll(() => page.evaluate(() => window.speechSynthesis.speaking), { timeout: 30_000 })
    .toBe(true);
  await hideTab(page, 4000);
  const learner = new Learner(page);
  await learner.waitQuestion();
  await learner.chip("Left");
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  await learner.waitQuestion();
  expect(problems()).toEqual([]);
});

test("a tab hidden while the board draws is not stuck when it is visible again", async ({ page }) => {
  const problems = watch(page);
  await freezable(page);
  await gateway(page, [ok(), ok()]);
  await begin(page);
  await expect(page.locator(".slot-label")).toHaveCount(1, { timeout: 30_000 });
  await hideTab(page, 4000);
  const learner = new Learner(page);
  await learner.waitQuestion();
  await learner.chip("Left");
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  await learner.waitQuestion();
  expect(problems()).toEqual([]);
});

test("a reload mid-lesson opens a clean start card, and a new lesson starts from it", async ({ page }) => {
  const problems = watch(page);
  await gateway(page, [ok(), ok()]);
  const learner = await midLesson(page);
  await learner.chip("Left");
  await page.reload();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "idle");
  await expect(page.getByRole("region", { name: "Start a lesson" })).toBeVisible();
  await expect(page.locator(".slot-label")).toHaveCount(0);
  await expect(page.locator(".nomi-app-toast")).toBeHidden();
  await expect(page.locator(".nomi-app-limit")).toBeHidden();
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect(page.locator("#app")).toHaveAttribute("data-app", "running", { timeout: 60_000 });
  await new Learner(page).waitQuestion();
  await expect(page.locator(".slot-label")).toHaveCount(1);
  expect(problems()).toEqual([]);
});

test("the controller shows an offline lane on network(false) and recovers on network(true)", async ({
  page,
}) => {
  const problems = watch(page);
  await gateway(page, [ok()]);
  const learner = await midLesson(page);
  await page.evaluate(() => {
    (window as unknown as AppWindow).__app.controller.network(false);
  });
  await expect(notice(page)).toContainText("Offline. Your board still works.");
  expect((await learner.state()).lane).toBe("failed_offline");
  await page.evaluate(() => {
    (window as unknown as AppWindow).__app.controller.network(true);
  });
  await expect(notice(page)).toBeHidden();
  await expect.poll(async () => (await learner.state()).lane).not.toBe("failed_offline");
  expect(problems()).toEqual([]);
});

test.fail(
  "the offline and online events of the browser reach the lesson (wb-ui: app.ts never wires them to controller.network)",
  async ({ page }) => {
    const problems = watch(page);
    await gateway(page, [ok()]);
    const learner = await midLesson(page);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(notice(page)).toContainText("Offline. Your board still works.", { timeout: 5000 });
    expect((await learner.state()).lane).toBe("failed_offline");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(notice(page)).toBeHidden({ timeout: 5000 });
    expect(problems()).toEqual([]);
  },
);

test("an answer sent while offline is a stream error, and Try again works once the network is back", async ({
  page,
  context,
}) => {
  const problems = watch(page, [/Failed to load resource: net::ERR_INTERNET_DISCONNECTED/]);
  const gw = await gateway(page, [ok(), drop(), drop(), ok()]);
  const learner = await midLesson(page);
  await context.setOffline(true);
  await learner.chip("Left");
  await expect(notice(page)).toContainText("Nomi could not answer", { timeout: 30_000 });
  await expect(page.locator(".nomi-app-toast")).toContainText("No network connection");
  await context.setOffline(false);
  await notice(page).getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await learner.state()).lane, { timeout: 60_000 }).toBe("waiting");
  await learner.waitQuestion();
  expect(gw.tutorCalls()).toBe(4);
  expect(problems()).toEqual([]);
});

test("ending the lesson while a stream is open aborts the request and no late words reach the lesson", async ({
  page,
}) => {
  const problems = watch(page);
  await planStreams(page, "pass", {
    kind: "hold",
    head: frame("say: Held words.\n").split("\n\n").slice(0, 2).join("\n\n") + "\n\n",
  });
  const gw = await gateway(page, [ok()]);
  const learner = await midLesson(page);
  await learner.chip("Left");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Planned).__held.length), { timeout: 30_000 })
    .toBe(1);
  await learner.endLesson();
  await expect.poll(() => page.evaluate(() => (window as unknown as Planned).__held[0]?.aborted)).toBe(true);
  await page.evaluate(
    ([late, stop]) => {
      (window as unknown as Planned).__held[0]?.push(late ?? "");
      (window as unknown as Planned).__held[0]?.push(stop ?? "");
    },
    [head("say: Late words.\n", 2), `data: ${JSON.stringify({ type: "message_stop" })}\n\n`],
  );
  await page.waitForTimeout(3000);
  const said = await page.evaluate(() =>
    (window as unknown as AppWindow).__app.controller.state.visibleTranscript.map((line) => line.text),
  );
  expect(said.join(" ")).not.toContain("Late words");
  expect(gw.kinds).toEqual(["question", "summary"]);
  await expect(page.locator("#app")).toHaveAttribute("data-app", "ended");
  expect(problems()).toEqual([]);
});

test("a host that is disposed with a stream open ignores every late delta, end and failure", async ({
  page,
}) => {
  const problems = watch(page);
  await page.goto("/");
  const got = await page.evaluate(async () => {
    const get = async (path: string) => (await import(path)) as unknown;
    const brain = (await get("/src/lesson/brain.ts")) as { load: () => Promise<unknown> };
    const { LessonHost } = (await get("/src/lesson/host.ts")) as typeof import("../../src/lesson/host");
    const { ManualClock } = (await get("/src/lesson/clock.ts")) as typeof import("../../src/lesson/clock");
    await brain.load();
    const clock = new ManualClock();
    const heard: string[] = [];
    let sink: import("../../src/lesson/transport").ModelSink | null = null;
    let aborted = false;
    const host = new LessonHost({
      clock,
      transport: {
        open: (_call, opened) => {
          sink = opened;
          return () => {
            aborted = true;
          };
        },
      },
      view: () => ({ view: [0, 0, 1280, 720], focus: null }),
      onStep: (step) => heard.push(`step:${step.event.type}`),
      onEffect: (effect) => heard.push(`effect:${effect.type}`),
      onAction: () => heard.push("action"),
      onFatal: (error) => heard.push(`fatal:${error.message}`),
    });
    host.start({ kind: "lesson", concept: "caching", conceptual: true, pace: "now" });
    const open = sink as import("../../src/lesson/transport").ModelSink | null;
    if (!open) throw new Error("no stream was opened");
    open.delta("say: A cache keeps a copy.\n");
    const before = heard.length;
    host.dispose();
    const late: string[] = [];
    for (const send of [
      () => {
        open.delta("say: Late words.\n");
      },
      () => {
        open.budget(true);
      },
      () => {
        open.end();
      },
      () => {
        open.fail({ message: "late", limit: false });
      },
    ]) {
      try {
        send();
      } catch (error) {
        late.push(String(error));
      }
    }
    clock.run();
    return { aborted, late, grew: heard.length - before, fatal: heard.filter((x) => x.startsWith("fatal")) };
  });
  expect(got).toEqual({ aborted: true, late: [], grew: 0, fatal: [] });
  expect(problems()).toEqual([]);
});
