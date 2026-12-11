import { expect, test } from "@playwright/test";
import { boardDips, hasFfmpeg } from "./s6/flicker";
import { Learner, browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

test("the board never goes blank while the tutor draws the next step", async ({ page }) => {
  test.skip(!hasFfmpeg(), "needs ffmpeg to read the test video");
  await page.addInitScript(() => {
    const moves: number[] = [];
    (window as unknown as { __moves: number[] }).__moves = moves;
    let last = "";
    new MutationObserver(() => {
      const view = document.querySelector<HTMLElement>(".viewport");
      const at = `${view?.dataset["x"] ?? ""} ${view?.dataset["zoom"] ?? ""}`;
      if (at === last) return;
      last = at;
      moves.push(performance.now() / 1000);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-x"] });
  });
  const learner = new Learner(page);
  await learner.start("lesson.html?replay=caching-draw&voice=none&topic=caching");
  for (let round = 0; round < 3; round++) {
    await learner.waitQuestion();
    await learner.type("a cache in front of the database");
    await page.waitForTimeout(4000);
  }
  const moves = await page.evaluate(() => (window as unknown as { __moves: number[] }).__moves);
  const video = page.video();
  await page.close();
  if (!video) throw new Error("no video");
  const { dips, peakInk } = boardDips(await video.path());
  expect(peakInk).toBeGreaterThan(400);
  const still = dips.filter((dip) => !moves.some((move) => Math.abs(move - dip.second) < 1));
  expect(still, "the board went blank for a moment").toEqual([]);
});

const FIRST =
  'slide("Probe", 3, (g, t) => {\n  g.fillStyle = "#f3f7fe";\n  g.fillRect(240, 120, 800, 480);\n});';
const SECOND =
  'part(2, (g, t) => {\n  K.tag(g, "Second", { x: 300, y: 200, w: 680, h: 60 }, { color: "#1d2330", side: "E" });\n});';

test("a turn that loads the slide already on the board again never hides the board", async ({ page }) => {
  const learner = new Learner(page);
  await learner.start("lesson.html?replay=caching-draw&voice=none&topic=caching");
  await learner.waitQuestion();
  const seen = await page.evaluate(
    async ({ first, second }) => {
      const path = "/src/lesson/controller/slides.ts";
      const { LessonSlides, playOf } = (await import(
        path
      )) as typeof import("../src/lesson/controller/slides");
      type Canvas = import("../src/app/lesson-canvas").LessonCanvas;
      const canvas = (window as unknown as { __app: { canvas: Canvas } }).__app.canvas;
      const frame = (canvas as unknown as { frame: HTMLElement }).frame;
      const slides = new LessonSlides(canvas, {
        reduceMotion: () => false,
        speed: () => 1,
        onFault: (note) => {
          throw new Error(note);
        },
        onReport: () => undefined,
        onPenEnded: () => undefined,
        onPlaced: () => undefined,
      });
      const play = (step: number, parts: string[], isNew: boolean) => {
        const op = playOf(
          JSON.stringify({
            op: "play",
            slide: "probe-1",
            step,
            new: isNew,
            title: "Probe",
            load: { v: 1, parts, packs: [], seed: 1 },
          }),
        );
        if (!op) throw new Error("no op");
        slides.play(op);
      };
      const idle = async () => {
        for (let at = 0; at < 400 && slides.penOpen; at++)
          await new Promise((resolve) => setTimeout(resolve, 50));
        await new Promise((resolve) => setTimeout(resolve, 300));
      };
      play(0, [first], true);
      await idle();
      const hidden: number[] = [];
      new MutationObserver(() => {
        if (frame.style.visibility === "hidden") hidden.push(performance.now());
      }).observe(frame, { attributes: true, attributeFilter: ["style"] });
      play(1, [first, second], false);
      await idle();
      return { hidden: hidden.length, shown: frame.style.visibility };
    },
    { first: FIRST, second: SECOND },
  );
  expect(seen).toEqual({ hidden: 0, shown: "visible" });
});

interface Window3d {
  __app: { canvas: { scenes: () => { x: number; y: number; w: number; h: number }[] } };
  __hidden: number;
  __next: () => void;
  __idle: () => Promise<void>;
}

test("turning a 3D scene, and a turn that loads its slide again during or after the drag, never hide the board", async ({
  page,
}) => {
  const learner = new Learner(page);
  await learner.start("lesson.html?replay=caching-draw&voice=none&topic=caching");
  await learner.waitQuestion();
  await page.evaluate(async () => {
    const path = "/src/lesson/controller/slides.ts";
    const { LessonSlides, playOf } = (await import(path)) as typeof import("../src/lesson/controller/slides");
    type Canvas = import("../src/app/lesson-canvas").LessonCanvas;
    const win = window as unknown as Window3d & { __app: { canvas: Canvas } };
    const canvas = win.__app.canvas;
    const frame = (canvas as unknown as { frame: HTMLElement }).frame;
    const deck = (await (await fetch("/fixtures/lesson-replay.json")).json()) as {
      slides: { slide: { parts: string[]; seed: number } }[];
    };
    const slide = deck.slides[2]?.slide;
    if (!slide) throw new Error("no 3D slide");
    const slides = new LessonSlides(canvas, {
      reduceMotion: () => false,
      speed: () => 1,
      onFault: (note) => {
        throw new Error(note);
      },
      onReport: () => undefined,
      onPenEnded: () => undefined,
      onPlaced: () => undefined,
    });
    const play = (step: number, count: number) => {
      const op = playOf(
        JSON.stringify({
          op: "play",
          slide: "turn-3d",
          step,
          new: step === 0,
          title: "Turn",
          load: { v: 1, parts: slide.parts.slice(0, count), packs: [], seed: slide.seed },
        }),
      );
      if (!op) throw new Error("no op");
      slides.play(op);
    };
    win.__idle = async () => {
      for (let at = 0; at < 400 && slides.penOpen; at++)
        await new Promise((resolve) => setTimeout(resolve, 50));
      await new Promise((resolve) => setTimeout(resolve, 300));
    };
    play(0, 2);
    await win.__idle();
    win.__hidden = 0;
    new MutationObserver(() => {
      if (frame.style.visibility === "hidden") win.__hidden++;
    }).observe(frame, { attributes: true, attributeFilter: ["style"] });
    win.__next = () => {
      play(2, 3);
    };
  });
  const drag = async () => {
    const at = await page.evaluate(() => {
      const win = window as unknown as Window3d;
      const scene = win.__app.canvas.scenes()[0];
      const viewport = document.querySelector<HTMLElement>(".viewport");
      if (!scene || !viewport) throw new Error("no scene");
      const rect = viewport.getBoundingClientRect();
      const zoom = Number(viewport.dataset["zoom"]);
      return {
        x: rect.left + Number(viewport.dataset["x"]) + (scene.x + scene.w / 2) * zoom,
        y: rect.top + Number(viewport.dataset["y"]) + (scene.y + scene.h / 2) * zoom,
      };
    });
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 120, at.y + 20, { steps: 8 });
    await page.mouse.move(at.x - 60, at.y - 30, { steps: 8 });
    await page.mouse.up();
  };
  await drag();
  await page.evaluate(() => {
    (window as unknown as Window3d).__next();
  });
  await drag();
  await page.evaluate(() => (window as unknown as Window3d).__idle());
  await drag();
  expect(await page.evaluate(() => (window as unknown as Window3d).__hidden)).toBe(0);
  await expect(page.getByRole("button", { name: "Back to Nomi" })).toBeHidden();
});
