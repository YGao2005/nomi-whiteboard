# Nomi whiteboard

A tutor that talks and draws. You ask for a topic. A video tutor (Tavus) speaks, and a whiteboard fills with pictures that appear just as each part is named. You can answer by voice, by typing, or with a pen, and you can circle anything on the board to ask about it.

![A slide drawn on the board: a CPU fetching, decoding and executing an instruction](docs/images/board-2d.png)

It runs in a web browser. There is no server of ours except a small gateway that holds the model keys.

## Try it

- **Live demo.** The invite link comes by email. It looks like `https://ygao2005.github.io/nomi-whiteboard/#code=<your code>`. Open it in desktop Chrome and allow the microphone. Pick a topic or type your own. A short tour shows the board while the tutor joins, and the lesson starts with a question about what you already know. You need no key and no sign-in.
- **No-key replay.** [A saved lesson](https://ygao2005.github.io/nomi-whiteboard/lesson.html?replay=caching-draw&autostart=1) runs through the real lesson engine with no network call and no model. Type any answer to go to the next slide. The slides are plain, because the deck is a test fixture.
- **Your own keys** (developer path). Open the page with no invite, choose "Developer? Use your own keys", and paste an Anthropic key and a Tavus key. See [docs/self-host.md](docs/self-host.md).

On the board: drag or scroll to pan, pinch or Ctrl+scroll to zoom, drag a 3D picture to turn it. M mutes the microphone.

| 3D picture (drag to turn it)           | Picture from a pack, with labels                       |
| -------------------------------------- | ------------------------------------------------------ |
| ![A 3D cube](docs/images/board-3d.png) | ![A kidney with labels](docs/images/board-picture.png) |

All three images are slides of a saved deck, drawn by the hosted build.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    Core["Lesson engine<br/>Rust core as wasm"]
    Ctl["Lesson controller<br/>the one clock"]
    Board["Board runtime<br/>sandboxed iframe, 2D and 3D"]
    UI["Dock, toolbar, pen, chat"]
    Core <--> Ctl
    Ctl -->|"draw parts"| Board
    UI <--> Ctl
  end
  Ctl <-->|"prompt and reply"| GW["Invite gateway"]
  GW --> Claude["Claude tutor<br/>zero-data-retention provider"]
  Ctl -->|"conversation.echo: exact lines"| CVI["Tavus CVI face<br/>Phoenix, Sparrow, Raven-2"]
  CVI -->|"heard words, turn taking"| Ctl
  CVI -->|"perception notes"| Ctl
  GW -->|"start and end calls"| CVI
```

1. The lesson engine (the Nomi lesson core, compiled to WebAssembly) decides each step and builds the prompt.
2. A Claude tutor (Sonnet) replies with the next speech lines and the drawing code for that step.
3. The controller plays both on one clock. It sends each line to the Tavus face with `conversation.echo`, and it tells the board runtime when to draw each part.
4. Tavus provides the face and voice (Phoenix), turn taking and barge-in (Sparrow), and perception (Raven-2, with callouts off). Perception tools are attached to each call. Their notes go to the tutor as plain notes: a raised hand, a confused face, what is on the shared board.
5. The board runtime is a sandboxed iframe that runs the drawing code. It draws 2D shapes, 3D scenes (three.js), packs of pictures and icons, and it places labels so they do not overlap.

### Voice

Each invite has a voice, named by the gateway in `/status`. `tavus` is the video tutor above. `deepgram` needs no Tavus: the browser streams the microphone to the gateway, which relays it to Deepgram, and each tutor line comes back from the gateway as Aura speech. `browser` is the last resort: the browser's own speech and recognition. A lesson starts on `deepgram` when Tavus is off or out of minutes, and it falls back to `browser` if the gateway's speech routes fail. `?voice=` overrides the choice for a test.

- **Ticket, not key.** The gateway holds the Deepgram key. The page asks `POST /speech/ticket` with the invite code and gets a ticket that works once for about 30 seconds. The listen socket (`/speech/listen`) carries it in the WebSocket subprotocol (`nomi.ticket`, then the ticket), never in the address, and the gateway checks the ticket and the page's origin. Tutor lines are `POST /speech/speak` with the invite code.
- **The gateway meters it.** Listening and speaking are charged to the invite's daily budget, like the tutor's own calls. A spent day ends the lesson with the same card.
- **Silence is not sent.** A level gate sends only voiced audio, with a 300 ms pre-roll and an 800 ms hangover. While nobody speaks the socket gets a KeepAlive message every 4 seconds and no audio, so an open mic is not billed.
- **Interruptions.** The microphone is closed to Deepgram while Nomi speaks (and for 600 ms after), as in the Mac app by default. It stays open during Nomi's turn when the person asks for it with `?talkover=1`, or when the default output looks like headphones (the output label, or the microphone label when the browser lists no outputs). `?talkover=0` keeps it closed with headphones too. The browser's own echo cancellation report is not trusted. With the mic open, three real words within four seconds stop Nomi and become your turn. Nomi's own words and fillers (um, mm) never count. Typing and drawing work as they do with the other voices.
- **No wait between lines.** While one line plays, the next line is fetched as Aura speech and held. A cut drops it.

### Design decisions

- **One clock, in the browser.** One model decides what to say and what to draw, and the drawing must land when a part is named. So the browser owns the timing of speech and ink. Tavus speaks the exact lines through `conversation.echo` and does not decide anything about the lesson.
- **Why not the Tavus LLM.** Its model would decide speech and drawing in two places. We built that (route A: Tavus calls our tutor as a custom LLM). It worked, but it had two clocks, and the drawing drifted from the speech. It stays as an experiment (`?route=a`, and `?talk=v2`). It is not the default.
- **Perception as notes.** Raven-2 sees the learner and the shared board. Its tool calls reach the tutor as short notes, not as commands. The tutor chooses what to do with them.
- **Invite gateway with caps.** The page never holds a model key. A gateway checks the invite code, and each invite has its own limits on face minutes and daily spend. The code stays in the browser tab and leaves the address bar.
- **Zero data retention.** Tutor calls go only to zero-data-retention model providers. Nothing is recorded by us. Your voice goes to Tavus for the face call only.
- **No keys in this repository.** With your own keys, they stay in your browser until you press Forget keys.

## Run it on your computer

You need Node.js 22.18 or later and pnpm 9. You do not need Rust.

```sh
git clone https://github.com/YGao2005/nomi-whiteboard
cd nomi-whiteboard
corepack enable
pnpm bootstrap
pnpm dev
```

`pnpm bootstrap` checks the tools, installs the packages and Chromium, and runs the type check. Then open `http://localhost:5173/lesson.html?replay=caching-draw&autostart=1`.

| Page                                           | Needs     | What it does                                                   |
| ---------------------------------------------- | --------- | -------------------------------------------------------------- |
| `/lesson.html?replay=caching-draw&autostart=1` | nothing   | A saved lesson through the real lesson code. No network call.  |
| `/lesson.html#code=<invite>`                   | an invite | The entry screen, then a live lesson through the gateway.      |
| `/lesson.html`, "Use your own keys"            | two keys  | A live lesson. The browser calls Anthropic and Tavus directly. |
| `/ui.html`                                     | nothing   | The component gallery.                                         |
| `/`                                            | nothing   | An older replay page (`replay.html` on the hosted site).       |

Replay names: `caching-draw` (drawn slides), `caching` (a core test deck), `choices` (answer chips). Useful query options: `autostart=1`, `topic=`, `voice=tavus|deepgram|browser|none`, `talkover=1|0`, `video=0`, `cap=<seconds>`, `gw=<gateway url>`.

## Tests

```sh
pnpm check      # type check, ESLint, Prettier, module tests
pnpm test:e2e   # every Playwright spec, one at a time (about 25 minutes)
```

- **Playwright e2e.** All specs are in `e2e/`. They mock the gateway, Anthropic and Tavus, so they need no key and no network. `e2e/support/tavus-rig.ts` is the fake Tavus call.
- **Replay rig.** `src/replay/` and `ReplayTransport` play saved model replies through the real engine. `e2e/replay.spec.ts` and the `lesson-*` specs use them. The golden logs in `packages/lesson-wasm/test/fixtures/golden/` show that the TypeScript host and the native Rust core agree step by step.
- **Lint rules.** ESLint (`eslint.config.js`) and Prettier run in `pnpm check`.
- **Live specs** need credentials and a switch, and they cost money. They skip themselves. Copy `.env.example` to `.env` for the credentials. Type the switch for one run only, for example `SMOKE_LIVE=1 pnpm exec playwright test e2e/live-smoke.spec.ts`. The list of switches is at the top of each live spec. Hosted checks: `HOSTED_URL=<site> pnpm exec playwright test -c playwright.hosted.config.ts`.

No GitHub Actions run on this repository. Run the tests on your computer.

## Repository layout

| Path                                     | What it holds                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/app/`                               | `lesson.html`: the start hand-off, the lesson graph, the canvas.                                                         |
| `src/lesson/`                            | The lesson host over the wasm engine, the model transports, and `controller/` (turns, slides, camera, pen, timers).      |
| `src/tavus/`                             | The Tavus face call: Daily room, event relay, speaker, perception notes, talker.                                         |
| `src/voice/`                             | The Deepgram voice: mic capture, the listen socket, Aura speech, and the barge-in rule.                                  |
| `src/sketch/`, `src/canvas/`             | The learner's pen and shapes; the pan, zoom and 3D orbit viewport.                                                       |
| `src/host/`                              | The frame and messages for the board runtime.                                                                            |
| `src/pictures/`                          | Picture needs, the gateway picture source, the Cache Storage shelf.                                                      |
| `src/ui/`                                | Plain DOM components: dock, panel, toolbar, tokens, icons. Gallery: `ui.html`.                                           |
| `src/start/`, `src/keys/`, `src/direct/` | The entry screen; the own-keys store and direct Anthropic and Tavus calls.                                               |
| `packages/lesson-wasm/`                  | The Rust wrapper of the lesson core, its built output in `pkg/`, and the fixtures the tests replay.                      |
| `vendor/`                                | Copies from the private Nomi repository: board runtime, picture packs, schemas, tutor prompt. `SOURCE` names the commit. |
| `e2e/`                                   | Playwright specs and shared mocks.                                                                                       |
| `scripts/`                               | Bootstrap, wasm build, sync from Nomi, Pages deploy, gateway proxy, Tavus persona.                                       |
| `docs/`                                  | [Self-hosting and the gateway](docs/self-host.md); [design prototypes](docs/design/README.md); screenshots.              |

The wasm output is committed, so you do not need Rust. To build it again you need a checkout of the private Nomi repository: `NOMI_CORE=<nomi>/core pnpm bootstrap`, then `pnpm build:wasm`. To bring the core, board runtime, prompt and fixtures to one Nomi commit: `NOMI=<nomi> pnpm sync:core`.

Deploy a copy to GitHub Pages: `pnpm deploy:pages`.

## Limits and what is next

- Desktop Chrome is the tested browser. Other browsers and phones are not tested.
- The gateway (a Supabase Edge Function) is in the private Nomi repository, not here. Without an invite, use your own keys. See [docs/self-host.md](docs/self-host.md).
- A face call has a time cap, and the invite has a limit on face minutes.
- Rebuilding the wasm needs the private Nomi repository.
- The first drawing can take a while: the tutor writes each part as code, and a 3D scene takes longer than a flat one.
- Next: publish the gateway, so that a stranger can host the whole demo.

## License

MIT, see `LICENSE`. These parts keep their own licenses:

| Path                                           | License                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| `vendor/board-runtime/three.min.js`            | MIT, `vendor/board-runtime/three.LICENSE`                                |
| `vendor/packs/tabler@2`, `src/ui/icons/tabler` | MIT, Tabler Icons (`src/ui/icons/tabler/LICENSE.txt`)                    |
| `vendor/packs/anatomy@2`                       | CC BY 4.0, Servier Medical Art (`pack.json` names the source)            |
| `vendor/packs/health-icons@3`                  | CC0 1.0, Health Icons                                                    |
| `src/ui/fonts/`                                | SIL Open Font License 1.1: Inter, DM Sans, IBM Plex Mono, Source Serif 4 |
| `@daily-co/daily-js` (a dependency)            | BSD 2-Clause                                                             |
