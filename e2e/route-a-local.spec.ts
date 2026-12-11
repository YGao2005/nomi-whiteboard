import { expect, test, type Page } from "@playwright/test";

const GATEWAY = process.env["ROUTE_A_GATEWAY"] ?? "";
const INVITE = process.env["ROUTE_A_INVITE"] ?? "local-route-a-invite-0001";
const ANSWER = process.env["ROUTE_A_ANSWER"] ?? "";

type Message = { role: string; content: string };
type Sent = { event_type: string; properties?: Record<string, unknown> };

const BOILERPLATE =
  "You are Nomi, a tutor at a whiteboard.\n\nYou are in a live video conference call with a user. Talk to the user in a casual way. EVERY RESPONSE MUST BEGIN WITH AN EMOTION TAG.";

const text = (value: unknown): string => (typeof value === "string" ? value : "");

class FakeTavus {
  history: Message[] = [{ role: "assistant", content: "Hi." }];
  context = "";
  conversation = "";
  secret = "";
  key = "";
  log: { t: number; what: string }[] = [];
  private readonly t0 = Date.now();

  constructor(private readonly page: Page) {}

  note(what: string): void {
    this.log.push({ t: (Date.now() - this.t0) / 1000, what });
  }

  async ready(conversation: string): Promise<void> {
    this.conversation = conversation;
    const res = await fetch(
      `${GATEWAY.replace(/\/demo$/, "")}/local/fake-tavus?conversation=${conversation}`,
    );
    const body = (await res.json()) as { secret: string; talker_key: string };
    this.secret = body.secret;
    this.key = body.talker_key;
  }

  async emit(event: string, properties: Record<string, unknown> = {}): Promise<void> {
    await this.page.evaluate(
      ([e, p, c]) => {
        (window as unknown as { __room: { emit: (d: unknown) => void } }).__room.emit({
          message_type: "conversation",
          event_type: e,
          conversation_id: c,
          properties: p,
        });
      },
      [event, properties, this.conversation] as const,
    );
  }

  async sent(message: Sent): Promise<void> {
    if (message.event_type === "conversation.overwrite_llm_context") {
      this.context = text(message.properties?.["context"]);
      this.note(`context ${this.context.split("\n").slice(1, 3).join(" | ")}`);
    }
    if (message.event_type === "conversation.respond") await this.turn(text(message.properties?.["text"]));
  }

  async turn(user: string): Promise<void> {
    this.note(`user: ${user}`);
    const last = { role: "user", content: user };
    this.history.push(last);
    const messages = [
      { role: "system", content: BOILERPLATE },
      { role: "system", content: "The user's timezone is unknown." },
      ...(this.context ? [{ role: "system", content: this.context }] : []),
      ...this.history.slice(0, -1),
      { role: "system", content: "respond in english" },
      last,
    ];
    const started = Date.now();
    const res = await fetch(`${GATEWAY}/tavus/llm/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.key}`,
        "conversation-id": this.conversation,
        "x-nomi-call": this.secret,
        "content-type": "application/json",
      },
      body: JSON.stringify({ model: "nomi-talker", stream: true, messages }),
    });
    const text = await res.text();
    const spoken = text
      .split("\n\n")
      .filter((f) => f.startsWith("data: {"))
      .map(
        (f) =>
          (JSON.parse(f.slice(6)) as { choices: { delta: { content?: string } }[] }).choices[0]?.delta
            .content ?? "",
      )
      .join("");
    this.note(`talker ${String(res.status)} in ${String(Date.now() - started)} ms: ${spoken}`);
    this.history.push({ role: "assistant", content: spoken });
    await this.emit("conversation.replica.started_speaking");
    await this.emit("conversation.utterance", { role: "replica", speech: spoken });
    const seconds = spoken.split(/\s+/).length / 2.5;
    setTimeout(
      () => {
        void this.emit("conversation.replica.stopped_speaking", { duration: seconds, interrupted: false });
      },
      Math.min(seconds, 8) * 1000,
    );
  }

  async learner(text: string): Promise<void> {
    await this.emit("conversation.user.started_speaking");
    await this.emit("conversation.user.stopped_speaking");
    await this.emit("conversation.utterance", { role: "user", speech: text });
    await this.turn(text);
  }
}

test.skip(!GATEWAY, "set ROUTE_A_GATEWAY to the local gateway (supabase/functions/demo/test/local_serve.ts)");

test("route A against the local gateway: the talker speaks, the drawer draws, the core asks", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const tavus = new FakeTavus(page);
  await page.exposeFunction("__sent", (message: Sent) => tavus.sent(message));
  await page.addInitScript(() => {
    const room: { emit: (d: unknown) => void } = { emit: () => undefined };
    (window as unknown as { __room: typeof room }).__room = room;
    (window as unknown as { __tavusDaily: unknown }).__tavusDaily = () =>
      Promise.resolve({
        join: () => Promise.resolve(),
        send: (m: unknown) => {
          void (window as unknown as { __sent: (m: unknown) => Promise<void> }).__sent(m);
        },
        leave: () => Promise.resolve(),
        onMessage: (fn: (d: unknown) => void) => {
          room.emit = fn;
        },
        onTrack: () => undefined,
        onError: () => undefined,
        onLeft: () => undefined,
      });
  });
  page.on("console", (m) => {
    if (m.type() === "error") tavus.note(`console: ${m.text().slice(0, 200)}`);
  });
  await page.goto(
    `/lesson.html?gw=${encodeURIComponent(GATEWAY)}&route=a&voice=tavus&video=0&topic=${encodeURIComponent("How do bicycle gears trade speed for force?")}#code=${INVITE}`,
  );
  await page.getByRole("button", { name: "Start lesson" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __app: { call: { phase: string } | null } }).__app.call?.phase,
      ),
    )
    .toBe("live");
  const id = await page.evaluate(
    () => (window as unknown as { __app: { call: { conversationId: string } } }).__app.call.conversationId,
  );
  await tavus.ready(id);
  await tavus.emit("system.pal_present");
  await expect(page.locator("#app")).toHaveAttribute("data-frames", /[1-9]/, { timeout: 120_000 });
  await expect(page.locator(".viewport")).toHaveAttribute("data-asked", "true", { timeout: 120_000 });
  await page.screenshot({ path: "test-results/route-a-local-turn1.png" });
  if (ANSWER) {
    await tavus.learner(ANSWER);
    await page.waitForTimeout(20_000);
    await page.screenshot({ path: "test-results/route-a-local-turn2.png" });
  }
  await page.locator("[data-stop-face]").click();
  const marks = await page.evaluate(() =>
    (window as unknown as { __app: { marks: () => { name: string; at: number; detail?: string }[] } }).__app
      .marks()
      .map((m) => `${(m.at / 1000).toFixed(2)} ${m.name} ${(m.detail ?? "").slice(0, 120)}`),
  );
  console.log(JSON.stringify({ tavus: tavus.log, marks }, null, 1));
});
