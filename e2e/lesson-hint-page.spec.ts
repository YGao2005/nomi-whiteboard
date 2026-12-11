import { expect, test } from "@playwright/test";
import { frame } from "./support/sse";
import { Learner, browserArgs } from "./s6/learner";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const reply = [
  "say: Here are two boxes.",
  "```js",
  'slide("Two boxes", 3);',
  'thing("left box", 3, (g, t) => { g.strokeStyle = "#2f6fdf"; g.lineWidth = 4; g.strokeRect(200, 260, 260, 160); });',
  "```",
  "say: Look at both.",
  '<ask format="type">Which box has more?</ask>',
  '<done grade="null" finished="false"/>',
  "",
].join("\n");

interface Call {
  messages: { role: string; content: string }[];
}

test("the first press of the lightbulb sends a nudge, and the prompt tells a nudge to ask one question about the board", async ({
  page,
}) => {
  const calls: Call[] = [];
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", (route) => {
    const call = JSON.parse(route.request().postData() ?? "{}") as Call;
    if (call.messages.at(-1)?.content.startsWith("KIND: ")) calls.push(call);
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream" },
      body: frame(reply),
    });
  });
  const learner = new Learner(page);
  await learner.start("lesson.html?voice=none&topic=prices&gw=https://gateway.invalid/demo");
  await learner.waitQuestion();
  const before = calls.length;
  await page.getByRole("button", { name: "Get a hint" }).click();
  await expect.poll(() => calls.length).toBeGreaterThan(before);
  const hint = calls.find((call) => call.messages.at(-1)?.content.startsWith("KIND: hint"));
  const user = hint?.messages.at(-1)?.content ?? "";
  const system = hint?.messages[0]?.content ?? "";
  expect(user).toContain("HINT: nudge");
  expect(system).toContain(
    "nudge: one question about a place or a thing on the board, never about the cause",
  );
  expect(system).toContain("A thing that is only in the PREVIOUS SLIDE code is not on the board");
});
