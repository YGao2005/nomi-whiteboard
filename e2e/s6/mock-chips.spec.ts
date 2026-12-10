import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { frame } from "../support/sse";
import { Learner, browserArgs } from "./learner";
import { record } from "./kit";

test.use({ viewport: { width: 1280, height: 800 }, launchOptions: { args: browserArgs } });

const reply = readFileSync("packages/lesson-wasm/test/fixtures/tags/levers/question.html", "utf8").replace(
  /<ask format="type">[\s\S]*?<\/ask>/,
  '<ask format="choice">At four dollars, what would help sellers sell the rest?<option>Lower the price</option><option>Raise the price</option><option>Wait</option></ask>',
);

test("a choice question from the model shows its text without the options, and one chip per option", async ({
  page,
}, info) => {
  const rec = record(page, info);
  await page.addInitScript(() => {
    sessionStorage.setItem("nomi.invite", "mock-invite");
  });
  await page.route("**/demo/ai/chat", (route) =>
    route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: frame(reply) }),
  );
  const learner = new Learner(page);
  await learner.start("lesson.html?voice=none&topic=prices&gw=https://gateway.invalid/demo");
  await learner.waitQuestion();
  await rec.shot("choice-question");
  const caption = await learner.caption.innerText();
  expect(caption).toContain("what would help sellers sell the rest?");
  expect(caption).not.toContain("Lower the price");
  const chips = await page
    .getByRole("group", { name: "Answers to pick" })
    .getByRole("button")
    .allInnerTexts();
  expect(chips).toEqual(["Lower the price", "Raise the price", "Wait"]);
});
