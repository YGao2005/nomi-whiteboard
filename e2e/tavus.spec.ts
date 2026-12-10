import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import type { Rig, RigOptions } from "./support/tavus-rig";

declare global {
  interface Window {
    rig: Rig;
  }
}

const rigPath = "/e2e/support/tavus-rig.ts";
const callPath = "/src/tavus/call.ts";
const gatewayPath = "/src/tavus/gateway.ts";

const open = async (page: Page, options: RigOptions = {}) => {
  await page.goto("/ui.html");
  await page.evaluate(
    async ({ path, o }) => {
      const { makeRig } = (await import(path)) as typeof import("./support/tavus-rig");
      window.rig = makeRig(o);
    },
    { path: rigPath, o: options },
  );
};

const live = async (page: Page, options: RigOptions = {}) => {
  await open(page, options);
  await page.evaluate(() => window.rig.call.start());
};

test.describe("call object", () => {
  test("starts through the gateway, joins, and sends an echo in the documented shape", async ({ page }) => {
    await live(page);
    const got = await page.evaluate(() => {
      const r = window.rig;
      r.call.echo("Hello there.");
      return { log: r.log, phase: r.call.phase, sent: r.sent };
    });
    expect(got.log).toEqual(["gateway:start", "daily:join"]);
    expect(got.phase).toBe("live");
    expect(got.sent).toEqual([
      {
        message_type: "conversation",
        event_type: "conversation.echo",
        conversation_id: "c1",
        properties: { modality: "text", text: "Hello there.", done: true },
      },
    ]);
  });

  test("leave ends the call once, even when asked twice", async ({ page }) => {
    await live(page);
    const log = await page.evaluate(async () => {
      await Promise.all([window.rig.call.end("leave"), window.rig.call.end("leave")]);
      return window.rig.log;
    });
    expect(log.filter((l) => l.startsWith("gateway:end"))).toEqual(["gateway:end:c1"]);
    expect(log.filter((l) => l === "daily:leave")).toHaveLength(1);
    expect(await page.evaluate(() => window.rig.call.echo("late"))).toBe(false);
  });

  test("the cap ends the call by itself", async ({ page }) => {
    await live(page, { maxSeconds: 1 });
    await page.waitForFunction(() => window.rig.call.phase === "ended");
    const got = await page.evaluate(() => ({ by: window.rig.call.endedBy, log: window.rig.log }));
    expect(got.by).toBe("cap");
    expect(got.log).toContain("gateway:end:c1");
  });

  test("our own cap wins when it is shorter than the gateway's", async ({ page }) => {
    await live(page, { maxSeconds: 180, capSeconds: 1 });
    await page.waitForFunction(() => window.rig.call.phase === "ended");
    expect(await page.evaluate(() => window.rig.call.endedBy)).toBe("cap");
  });

  test("pagehide ends the call", async ({ page }) => {
    await live(page);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await page.waitForFunction(() => window.rig.call.phase === "ended");
    const got = await page.evaluate(() => ({ by: window.rig.call.endedBy, log: window.rig.log }));
    expect(got.by).toBe("pagehide");
    expect(got.log).toContain("gateway:end:c1");
  });

  test("an end that arrives before the room answers still ends the new conversation", async ({ page }) => {
    await open(page);
    const log = await page.evaluate(async () => {
      const r = window.rig;
      const started = r.call.start();
      await r.call.end("leave");
      await started;
      return r.log;
    });
    expect(log).toContain("gateway:end:c1");
    expect(log).not.toContain("daily:join");
  });

  test("leaving the page sends the end request with the invite code, even as the page goes away", async ({
    page,
  }) => {
    const seen: { url: string; auth: string; body: string }[] = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const cors = {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization, content-type",
        };
        if (req.method === "OPTIONS") {
          res.writeHead(204, cors).end();
          return;
        }
        seen.push({
          url: req.url ?? "",
          auth: req.headers["authorization"] ?? "",
          body: Buffer.concat(chunks).toString(),
        });
        if (req.url?.endsWith("/tavus/start")) {
          res.writeHead(200, { ...cors, "content-type": "application/json" }).end(
            JSON.stringify({
              conversation_id: "c9",
              conversation_url: "https://room.test/r",
              max_seconds: 150,
            }),
          );
          return;
        }
        res.writeHead(204, cors).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await page.goto("/ui.html");
    await page.evaluate(
      async (paths) => {
        const { TavusCall } = (await import(paths.call)) as typeof import("../src/tavus/call");
        const { httpGateway } = (await import(paths.gateway)) as typeof import("../src/tavus/gateway");
        const call = new TavusCall({
          gateway: httpGateway({ url: paths.url, code: "test-code-0000000000" }),
          daily: () =>
            Promise.resolve({
              join: () => Promise.resolve(),
              send: () => undefined,
              leave: () => Promise.resolve(),
              onMessage: () => undefined,
              onTrack: () => undefined,
              onError: () => undefined,
              onLeft: () => undefined,
            }),
        });
        await call.start();
      },
      { call: callPath, gateway: gatewayPath, url: `http://127.0.0.1:${port.toString()}/demo` },
    );
    await page.goto("about:blank");
    await expect.poll(() => seen.filter((s) => s.url.endsWith("/tavus/end")).length).toBe(1);
    const end = seen.find((s) => s.url.endsWith("/tavus/end"));
    expect(end?.auth).toBe("Bearer test-code-0000000000");
    expect(JSON.parse(end?.body ?? "{}")).toEqual({ conversation_id: "c9" });
    server.close();
  });

  test("Tavus sends each speaking event under several names; listeners see one", async ({ page }) => {
    await live(page);
    const got = await page.evaluate(() => {
      const r = window.rig;
      const seen: string[] = [];
      r.call.subscribe((e) =>
        seen.push(
          e.kind === "pal_speaking" || e.kind === "user_speaking" ? `${e.kind}:${String(e.on)}` : e.kind,
        ),
      );
      for (const name of [
        "conversation.started_speaking",
        "conversation.replica.started_speaking",
        "conversation.pal.started_speaking",
      ]) {
        r.pal(name);
      }
      for (const name of ["conversation.stopped_speaking", "conversation.replica.stopped_speaking"])
        r.pal(name);
      r.user("conversation.started_speaking");
      r.user("conversation.user.started_speaking");
      r.user("conversation.stopped_speaking");
      r.raw({ event_type: "system.pal_present" });
      r.raw({ event_type: "system.pal_present" });
      return seen;
    });
    expect(got).toEqual([
      "pal_speaking:true",
      "pal_speaking:false",
      "user_speaking:true",
      "user_speaking:false",
      "present",
    ]);
  });
});
