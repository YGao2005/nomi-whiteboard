import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page) => {
  await page.goto("/");
};

const SHARE = "/src/tavus/board-share.ts";
const CALL = "/src/tavus/call.ts";
const HOST = "/src/host/board-host.ts";

test.describe("board share", () => {
  test("draws the real board canvas and the live stroke, and scales to 1280 x 720", async ({ page }) => {
    await open(page);
    const got = await page.evaluate(
      async ({ share, host }) => {
        const { BoardShare, boardCanvas } = (await import(
          share
        )) as typeof import("../src/tavus/board-share");
        const { BoardHost } = (await import(host)) as typeof import("../src/host/board-host");
        const board = new BoardHost();
        document.body.append(board.element);
        await board.ready();
        await board.load({
          v: 1,
          packs: [],
          seed: 1,
          parts: [
            'slide("Smoke", 1);',
            'part(1, (g) => { g.fillStyle = "#cc0000"; g.fillRect(100, 200, 300, 200); });',
          ],
        });
        await board.play(1, { speed: 8 });
        await new Promise((resolve) => setTimeout(resolve, 300));
        const shared = new BoardShare({
          frame: () => boardCanvas(board.element),
          ink: () => [
            [
              [600, 100],
              [900, 100],
            ],
          ],
          setTimer: () => 0,
        });
        shared.start();
        const g = shared.canvas.getContext("2d");
        if (!g) throw new Error("no context");
        const at = (x: number, y: number) => Array.from(g.getImageData(x, y, 1, 1).data);
        const result = {
          size: [shared.canvas.width, shared.canvas.height],
          red: at(200, 300),
          paper: at(1000, 600),
          ink: at(750, 100),
          skipped: shared.skipped,
        };
        shared.stop();
        return result;
      },
      { share: SHARE, host: HOST },
    );
    expect(got.size).toEqual([1280, 720]);
    expect(got.red[0]).toBeGreaterThan(180);
    expect(got.red[1]).toBeLessThan(60);
    expect(got.paper).toEqual([251, 251, 248, 255]);
    expect(got.ink[0]).toBeLessThan(80);
    expect(got.skipped).toBe(0);
  });

  test("redraws every 500 ms, survives a broken frame, and stop() ends the tracks and the timer", async ({
    page,
  }) => {
    await open(page);
    const got = await page.evaluate(async (share) => {
      const { BoardShare } = (await import(share)) as typeof import("../src/tavus/board-share");
      const paint = (color: string) => {
        const source = document.createElement("canvas");
        source.width = 64;
        source.height = 36;
        const g = source.getContext("2d");
        if (!g) throw new Error("no context");
        g.fillStyle = color;
        g.fillRect(0, 0, 64, 36);
        return source;
      };
      const queue: { fn: () => void; ms: number; id: number }[] = [];
      let next = 1;
      const cleared: number[] = [];
      let color = "#ff0000";
      let broken = false;
      const errors: string[] = [];
      const shared = new BoardShare({
        frame: () => {
          if (broken) throw new Error("detached frame");
          return paint(color);
        },
        setTimer: (fn, ms) => {
          const id = next++;
          queue.push({ fn, ms, id });
          return id;
        },
        clearTimer: (id) => {
          cleared.push(id as number);
        },
        onSkip: (error) => errors.push((error as Error).message),
      });
      const g = shared.canvas.getContext("2d");
      if (!g) throw new Error("no context");
      const centre = () => Array.from(g.getImageData(640, 360, 1, 1).data);
      const fire = () => {
        const job = queue.shift();
        if (!job) throw new Error("no timer is waiting");
        job.fn();
        return job.ms;
      };
      shared.start();
      const first = centre();
      const stream = shared.stream();
      const sameStream = shared.stream() === stream;
      color = "#0000ff";
      const ms = fire();
      const second = centre();
      broken = true;
      fire();
      const afterBreak = { skipped: shared.skipped, errors: [...errors], waiting: queue.length };
      broken = false;
      color = "#00ff00";
      fire();
      const third = centre();
      const tracks = stream.getTracks();
      const live = tracks.map((track) => track.readyState);
      const waiting = queue.length;
      shared.stop();
      return {
        first,
        second,
        third,
        ms,
        sameStream,
        afterBreak,
        kinds: tracks.map((track) => track.kind),
        live,
        ended: tracks.map((track) => track.readyState),
        waiting,
        cleared,
        pending: queue.map((job) => job.id),
      };
    }, SHARE);
    expect(got.first.slice(0, 3)).toEqual([255, 0, 0]);
    expect(got.ms).toBe(500);
    expect(got.second.slice(0, 3)).toEqual([0, 0, 255]);
    expect(got.afterBreak).toEqual({ skipped: 1, errors: ["detached frame"], waiting: 1 });
    expect(got.third.slice(0, 3)).toEqual([0, 255, 0]);
    expect(got.sameStream).toBe(true);
    expect(got.kinds).toEqual(["video"]);
    expect(got.live).toEqual(["live"]);
    expect(got.ended).toEqual(["ended"]);
    expect(got.cleared).toEqual(got.pending);
  });

  test("does not draw after stop() even when a timer fires late", async ({ page }) => {
    await open(page);
    const drawn = await page.evaluate(async (share) => {
      const { BoardShare } = (await import(share)) as typeof import("../src/tavus/board-share");
      let late: () => void = () => undefined;
      let calls = 0;
      const shared = new BoardShare({
        frame: () => {
          calls += 1;
          return null;
        },
        setTimer: (fn) => {
          late = fn;
          return 1;
        },
        clearTimer: () => undefined,
      });
      shared.start();
      shared.stop();
      late();
      return calls;
    }, SHARE);
    expect(drawn).toBe(1);
  });
});

test.describe("call board share", () => {
  const build = (page: Page, port: "full" | "plain" | "failing") =>
    page.evaluate(
      async ({ call, mode }) => {
        const { TavusCall } = (await import(call)) as typeof import("../src/tavus/call");
        const log: string[] = [];
        const streams: MediaStream[] = [];
        const daily = () =>
          Promise.resolve({
            join: () => Promise.resolve(),
            send: () => undefined,
            leave: () => {
              log.push("leave");
              return Promise.resolve();
            },
            onMessage: () => undefined,
            onTrack: () => undefined,
            onError: () => undefined,
            onLeft: () => undefined,
            ...(mode === "plain"
              ? {}
              : {
                  startScreenShare: (stream: MediaStream) => {
                    if (mode === "failing") return Promise.reject(new Error("no share"));
                    streams.push(stream);
                    log.push("share");
                    return Promise.resolve();
                  },
                  stopScreenShare: () => {
                    log.push("unshare");
                  },
                }),
          });
        const gateway = {
          start: () => Promise.resolve({ conversationId: "c1", url: "https://room.test/r", maxSeconds: 120 }),
          end: () => Promise.resolve(),
        };
        const tavus = new TavusCall({ gateway, daily });
        Object.assign(window, { __call: tavus, __log: log, __streams: streams });
        return tavus.phase;
      },
      { call: CALL, mode: port },
    );

  const marks = (page: Page) =>
    page.evaluate(() =>
      (window as unknown as { __call: { marks: { name: string }[] } }).__call.marks.map((mark) => mark.name),
    );
  const log = (page: Page) => page.evaluate(() => (window as unknown as { __log: string[] }).__log);
  const shareNow = (page: Page) =>
    page.evaluate(() => {
      const tavus = (window as unknown as { __call: { shareBoard: (s: MediaStream) => Promise<boolean> } })
        .__call;
      return tavus.shareBoard(document.createElement("canvas").captureStream(2));
    });
  const call = (page: Page, run: string) =>
    page.evaluate(`(async () => { const c = window.__call; return await c.${run}; })()`);

  test("shares the stream once live, and stops it when asked", async ({ page }) => {
    await open(page);
    await build(page, "full");
    expect(await shareNow(page)).toBe(false);
    await call(page, "start()");
    expect(await shareNow(page)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __streams: unknown[] }).__streams.length)).toBe(
      1,
    );
    await call(page, "stopBoard()");
    await call(page, "stopBoard()");
    expect(await log(page)).toEqual(["share", "unshare"]);
    expect(await marks(page)).toEqual(expect.arrayContaining(["board-share", "board-share-stopped"]));
  });

  test("ending the call stops the share before leaving", async ({ page }) => {
    await open(page);
    await build(page, "full");
    await call(page, "start()");
    await shareNow(page);
    await call(page, 'end("leave")');
    expect(await log(page)).toEqual(["share", "unshare", "leave"]);
    expect((await marks(page)).filter((name) => name === "board-share-stopped")).toHaveLength(1);
  });

  test("a port without screen share gives false and marks nothing", async ({ page }) => {
    await open(page);
    await build(page, "plain");
    await call(page, "start()");
    expect(await shareNow(page)).toBe(false);
    expect(await marks(page)).not.toContain("board-share");
  });

  test("a failed share gives false and the call stays live", async ({ page }) => {
    await open(page);
    await build(page, "failing");
    await call(page, "start()");
    expect(await shareNow(page)).toBe(false);
    expect(await marks(page)).toContain("board-share-failed");
    expect(await page.evaluate(() => (window as unknown as { __call: { phase: string } }).__call.phase)).toBe(
      "live",
    );
  });
});
