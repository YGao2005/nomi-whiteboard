import type { Loaded } from "./fixture";

export interface RigConfig {
  gateway: string;
  fixture: Loaded;
}

export interface RigRequest {
  route: string;
  role: string;
  n: number;
  at: number;
  body: string;
  served: number | null;
}

export interface RigState {
  requests: RigRequest[];
  exhausted: string[];
  echoes: { at: number; text: string }[];
  spoken: { at: number; text: string; interrupted: boolean }[];
  learner: { at: number; text: string }[];
}

export const installRig = (cfg: RigConfig): void => {
  const w = window as unknown as Record<string, unknown>;
  const { fixture, gateway } = cfg;
  const state: RigState = { requests: [], exhausted: [], echoes: [], spoken: [], learner: [] };
  w["__rig"] = state;
  const now = (): number => performance.now();
  let clickAt: number | null = null;
  const sinceStart = (): number => now() - (clickAt ?? 0);

  const roleOf = (text: string): string => {
    try {
      const role = (JSON.parse(text) as { role?: unknown }).role;
      return typeof role === "string" ? role : "";
    } catch {
      return "";
    }
  };
  const enc = new TextEncoder();
  const used = new Set<number>();
  const realFetch = window.fetch.bind(window);
  const QUIET_TALK = "event: done\ndata: {}\n\nevent: end\ndata: {}\n\n";

  const respond = (
    resp: { status: number; headersAt: number; contentType: string; chunks: [number, string][] },
    signal: AbortSignal | null | undefined,
  ): Promise<Response> =>
    new Promise((resolve, reject) => {
      const timers: ReturnType<typeof setTimeout>[] = [];
      const abort = (): DOMException => new DOMException("The operation was aborted.", "AbortError");
      let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
      const stop = (): void => {
        for (const id of timers) clearTimeout(id);
        timers.length = 0;
      };
      const onAbort = (): void => {
        stop();
        try {
          controller?.error(abort());
        } catch {
          controller = null;
        }
        reject(abort());
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      timers.push(
        setTimeout(() => {
          const last = resp.chunks.reduce((m, c) => Math.max(m, c[0]), resp.headersAt);
          const body = new ReadableStream<Uint8Array>({
            start(c) {
              controller = c;
              for (const [at, text] of resp.chunks)
                timers.push(
                  setTimeout(
                    () => {
                      c.enqueue(enc.encode(text));
                    },
                    Math.max(0, at - resp.headersAt),
                  ),
                );
              timers.push(
                setTimeout(
                  () => {
                    signal?.removeEventListener("abort", onAbort);
                    c.close();
                  },
                  Math.max(0, last - resp.headersAt) + 1,
                ),
              );
            },
            cancel() {
              stop();
            },
          });
          resolve(
            new Response(resp.status === 204 ? null : body, {
              status: resp.status,
              headers: { "content-type": resp.contentType, "access-control-allow-origin": "*" },
            }),
          );
        }, resp.headersAt),
      );
    });

  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(gateway)) return realFetch(input, init);
    const route = url.slice(gateway.length).split("?")[0] ?? "";
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "OPTIONS")
      return respond({ status: 204, headersAt: 0, contentType: "text/plain", chunks: [] }, null);
    clickAt ??= now();
    const body = typeof init?.body === "string" ? init.body : "";
    const role = roleOf(body);
    const index = fixture.responses.findIndex(
      (r, i) => !used.has(i) && r.route === route && (r.role === undefined || r.role === role),
    );
    const n = state.requests.filter((r) => r.route === route).length + 1;
    state.requests.push({
      route,
      role,
      n,
      at: Math.round(sinceStart()),
      body,
      served: index < 0 ? null : index,
    });
    if (index >= 0) {
      used.add(index);
      const r = fixture.responses[index];
      if (r) return respond(r, init?.signal);
    }
    state.exhausted.push(`${route}${role === "" ? "" : `:${role}`} #${String(n)}`);
    const quiet = route === "/talk";
    return respond(
      {
        status: quiet ? 200 : 204,
        headersAt: 0,
        contentType: quiet ? "text/event-stream" : "text/plain",
        chunks: quiet ? [[0, QUIET_TALK]] : [],
      },
      init?.signal,
    );
  };

  let emit: (data: unknown) => void = () => undefined;
  const conversation = "replay-c1";
  const message = (event_type: string, properties?: Record<string, unknown>, extra: object = {}): void => {
    emit({ message_type: "conversation", event_type, conversation_id: conversation, properties, ...extra });
  };
  const words = (text: string): number => Math.max(1, text.split(/\s+/).filter(Boolean).length);

  const queue: string[] = [];
  let speaking: {
    id: string;
    text: string;
    end: ReturnType<typeof setTimeout> | null;
    began: number;
  } | null = null;
  let pending: ReturnType<typeof setTimeout> | null = null;
  let count = 0;
  let questions = 0;
  let learnerTalking = false;
  const afterQuestion = new Map<number, typeof fixture.learner>();
  for (const turn of fixture.learner)
    if (turn.afterQuestion !== undefined)
      afterQuestion.set(turn.afterQuestion, [...(afterQuestion.get(turn.afterQuestion) ?? []), turn]);

  const learnerTurn = (text: string, speakMs: number): void => {
    learnerTalking = true;
    if (speaking) stopSpeaking(true);
    queue.length = 0;
    if (pending) {
      clearTimeout(pending);
      pending = null;
    }
    message("conversation.user.started_speaking", { role: "user" });
    setTimeout(() => {
      learnerTalking = false;
      message("conversation.user.stopped_speaking", { role: "user" });
      state.learner.push({ at: Math.round(sinceStart()), text });
      message("conversation.utterance", { role: "user", speech: text });
      pump();
    }, speakMs);
  };

  function stopSpeaking(interrupted: boolean): void {
    const line = speaking;
    if (!line) return;
    speaking = null;
    if (line.end) clearTimeout(line.end);
    state.spoken.push({ at: Math.round(sinceStart()), text: line.text, interrupted });
    message(
      "conversation.stopped_speaking",
      { role: "pal", duration: (now() - line.began) / 1000, ...(interrupted ? { interrupted: true } : {}) },
      { inference_id: line.id },
    );
    if (!interrupted && line.text.trim().endsWith("?")) {
      questions += 1;
      for (const turn of afterQuestion.get(questions) ?? [])
        setTimeout(
          () => {
            learnerTurn(turn.say, turn.speakMs ?? (words(turn.say) / 2.5) * 1000);
          },
          (turn.delay ?? 0) * 1000,
        );
    }
    pump();
  }

  function pump(): void {
    if (speaking || pending || learnerTalking) return;
    const text = queue.shift();
    if (text === undefined) return;
    pending = setTimeout(() => {
      pending = null;
      count += 1;
      const id = `i${String(count)}`;
      const line = { id, text, end: null as ReturnType<typeof setTimeout> | null, began: now() };
      speaking = line;
      message("conversation.started_speaking", { role: "pal" }, { inference_id: id });
      line.end = setTimeout(
        () => {
          stopSpeaking(false);
        },
        (words(text) / fixture.wordsPerSecond) * 1000,
      );
    }, fixture.startDelayMs);
  }

  w["__tavusDaily"] = () =>
    Promise.resolve({
      join: () => {
        setTimeout(() => {
          message("system.pal_present");
          for (const turn of fixture.learner)
            if (turn.at !== undefined)
              setTimeout(
                () => {
                  learnerTurn(turn.say, turn.speakMs ?? (words(turn.say) / 2.5) * 1000);
                },
                Math.max(0, turn.at * 1000 - sinceStart()),
              );
          for (const m of fixture.messages)
            setTimeout(
              () => {
                message(m.event_type, m.properties);
              },
              Math.max(0, m.at * 1000 - sinceStart()),
            );
        }, 0);
        return Promise.resolve();
      },
      send: (m: { event_type?: string; properties?: { text?: unknown } }) => {
        if (m.event_type === "conversation.echo") {
          const text = typeof m.properties?.text === "string" ? m.properties.text : "";
          state.echoes.push({ at: Math.round(sinceStart()), text });
          queue.push(text);
          pump();
        } else if (m.event_type === "conversation.interrupt") {
          queue.length = 0;
          if (pending) {
            clearTimeout(pending);
            pending = null;
          }
          stopSpeaking(true);
        }
      },
      leave: () => Promise.resolve(),
      onMessage: (fn: (data: unknown) => void) => {
        emit = fn;
      },
      onTrack: () => undefined,
      onError: () => undefined,
      onLeft: () => undefined,
    });
};
