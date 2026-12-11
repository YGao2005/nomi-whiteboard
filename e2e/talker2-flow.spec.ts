import { expect, test } from "@playwright/test";

const AUTHOR = [
  "```js",
  'slide("Helix", 3, (g) => {}); thing("s1_strand", 2, (g, t) => { K.tag(g, "two strands", [100, 100]); });',
  "```",
  "```js",
  'thing("s2_rung", 2, (g, t) => { K.tag(g, "base pairs", [200, 100]); });',
  "```",
  "```js",
  'thing("s3_pair", 2, (g, t) => { K.tag(g, "pairing rule", [300, 100]); });',
  "```",
  "",
].join("\n");

const TALK = [
  ["say", { text: "Here is the first idea." }],
  ["say", { text: "Two strands twist around each other." }],
  ["say", { text: "Then the base pairs join them." }],
  ["done", {}],
  ["end", {}],
]
  .map(([name, data]) => `event: ${name as string}\ndata: ${JSON.stringify(data)}\n\n`)
  .join("");

test.use({ viewport: { width: 1280, height: 800 } });

test("author path: the picture is drawn ahead in steps, and the teach turn plays step 1 before the sentence that names it", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(
    async ([author, talk]) => {
      const path = "/src/tavus/talker2.ts";
      const mod = (await import(path)) as typeof import("../src/tavus/talker2");
      const posted: { url: string; body: string }[] = [];
      const lines: string[] = [];
      const notes: string[] = [];
      let ended = false;
      const send = (input: RequestInfo | URL, init?: RequestInit) => {
        posted.push({ url: String(input), body: String(init?.body ?? "") });
        return Promise.resolve(
          new Response(talk, { status: 200, headers: { "content-type": "text/event-stream" } }),
        );
      };
      const transport = new mod.TalkerV2GatewayTransport({
        url: "https://gw.test/demo",
        code: "x",
        topic: () => "DNA",
        draw: (_chat, _signal, onText) =>
          new Promise<void>((resolve) => {
            let at = 0;
            const tick = () => {
              onText(author.slice(at, at + 60));
              at += 60;
              if (at < author.length) setTimeout(tick, 5);
              else resolve();
            };
            tick();
          }),
        fallback: { open: () => () => undefined },
        note: (name, detail) => notes.push(detail ? `${name} ${detail}` : name),
        fetch: send as typeof fetch,
        after: (fn: () => void, ms: number) => {
          const id = setTimeout(fn, Math.min(ms, 20));
          return () => clearTimeout(id);
        },
      });
      const chat = { role: "tutor", system: "# Drawing\n```ts\nx\n```\n# Memory of the slides\n", user: "u" };
      const call = (stage: string, kind: string) =>
        ({ chat, brief: { kind, stage, said: [], talk: [] } }) as never;
      const sink = {
        budget: () => undefined,
        delta: (text: string) => lines.push(text),
        end: () => {
          ended = true;
        },
        fail: () => undefined,
      };
      transport.open(call("prime", "question"), { ...sink, end: () => undefined });
      await new Promise((resolve) => setTimeout(resolve, 400));
      lines.length = 0;
      transport.open(call("teach, part 1 of 3: no question yet", "teach"), sink);
      await new Promise((resolve) => setTimeout(resolve, 800));
      return { posted, lines, notes, ended };
    },
    [AUTHOR, TALK] as const,
  );
  const teach = JSON.parse(result.posted.at(-1)?.body ?? "{}") as { context: string };
  expect(teach.context).toContain("PICTURE READY: idea: step 1 of the picture shows two strands");
  expect(result.notes).toContain("author:start");
  expect(result.notes.some((n) => n.startsWith("step:play 1 two strands"))).toBe(true);
  expect(result.notes.filter((n) => n.startsWith("pen:block"))).toHaveLength(1);
  const first = result.lines.findIndex((l) => l.startsWith("```js"));
  const say = result.lines.findIndex((l) => l.startsWith("say:"));
  expect(first).toBeGreaterThanOrEqual(0);
  expect(first).toBeLessThan(say);
  expect(result.lines.join("")).toContain("s1_strand");
  expect(result.lines.join("")).not.toContain("s2_rung");
  expect(result.ended).toBe(true);
});
