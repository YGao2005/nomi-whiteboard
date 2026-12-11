# Nomi whiteboard

A whiteboard lesson that runs in a web browser.
A tutor talks with you and draws on an infinite canvas, one step at a time. You answer with a chip, by typing, by voice, or with the pen, and you pan and zoom the canvas.

See it with no key and no sign-in: [a saved lesson on the hosted site](https://ygao2005.github.io/nomi-whiteboard/lesson.html?replay=caching-draw&autostart=1).

This repository holds no secrets: never commit a key, a token, or a `.env` file.

## Try it (hosted)

Open https://ygao2005.github.io/nomi-whiteboard/ in Chrome.

1. Open the invite link you were given (`...#code=<invite>`). The code stays in this browser tab and leaves the address bar. You need no key.
2. Pick one of the six example lessons, or type your own and press Start. The topic starts at once (`src/demo-prompts.ts`).
3. Allow the microphone: the tutor talks, you can speak, and it stops when you interrupt.

A link that fails opens "This link didn't work", which takes the whole link pasted again.

What to expect: the first mark appears in about 4 to 6 seconds. Each turn adds a slide to the right of the last one. Drag or scroll to pan, pinch or Ctrl+scroll to zoom. M mutes the microphone. The lesson menu ends the lesson. The call has a time cap.
Topics that need a map or a body diagram use a real picture from Wikimedia Commons when you use an invite.

Own keys: on "This link didn't work" (open the page with no invite), click "Developer? Use your own keys" and paste an Anthropic key and a Tavus key. Both are needed. The browser sends tutor calls to api.anthropic.com and face calls to tavusapi.com, and nothing else. The first lesson makes the two tools and the persona in your Tavus account (`src/tavus/persona.ts`), and later lessons reuse them. The face call has a 15 minute cap. With your own keys, the board draws a labelled placeholder frame where a web picture would go.

Privacy: the page is static. Your keys stay in this browser (localStorage) until you press Forget keys. Your invite stays in this browser tab (sessionStorage). Your voice goes to Tavus for the face call only. With an invite, tutor words go through our gateway to zero-data-retention model providers; with your own keys, they go straight from your browser to Anthropic. We keep no recording.

## Run it on your computer

You need:

| Tool                                          | Version                                    | For                                  |
| --------------------------------------------- | ------------------------------------------ | ------------------------------------ |
| [Node.js](https://nodejs.org)                 | 22.18 or later (24 LTS is in `.nvmrc`)     | everything                           |
| [pnpm](https://pnpm.io)                       | 9 (`corepack enable` gives the pinned one) | everything                           |
| Chromium for Playwright                       | installed by `pnpm bootstrap`              | the tests                            |
| [Rust](https://rustup.rs) and a Nomi checkout | `rust-toolchain.toml` pins Rust            | only to build the lesson brain again |

```sh
git clone https://github.com/YGao2005/nomi-whiteboard
cd nomi-whiteboard
corepack enable
pnpm bootstrap
pnpm dev
```

`pnpm bootstrap` checks Node.js and pnpm, installs the packages and Chromium, and runs the type check. It tells you what to do when a tool is missing. On Linux, Chromium also needs system libraries: `pnpm exec playwright install --with-deps chromium` (it uses sudo).

Then open one of these pages on the address that `pnpm dev` prints (usually http://localhost:5173):

| Page                                           | Needs     | What it does                                                        |
| ---------------------------------------------- | --------- | ------------------------------------------------------------------- |
| `/lesson.html?replay=caching-draw&autostart=1` | nothing   | Plays a saved lesson through the real lesson code. No network call. |
| `/lesson.html#code=<invite>`                   | an invite | The entry screen, then a live lesson through our gateway.           |
| `/lesson.html`, "Use your own keys"            | two keys  | A live lesson that calls Anthropic and Tavus from your browser.     |
| `/ui.html`                                     | nothing   | The component gallery.                                              |

`/` is the older replay page of the first slides. The lesson is `lesson.html`.

### Lesson page options

- `?replay=<deck>` plays a saved lesson with no model call: `caching-draw` (drawn slides, `src/lesson/page/decks/`) or `caching` (the core's test deck, `packages/lesson-wasm/test/fixtures/decks/`). `?autostart=1` or `?topic=` skips the entry screen.
- `#code=<invite>` sets the invite (kept in sessionStorage). `?topic=` sets the topic. `?gw=<url>` sets the demo gateway.
- `?voice=tavus` (the default), `browser`, or `none`. A replay uses `none` unless you set it. `?cap=<seconds>` sets the Tavus call cap. `?video=0` leaves your camera off. From the entry screen the page asks for the camera and the microphone; with no camera it goes on with the microphone.
- `?fakemic=1` feeds `public/voices/*.wav` to the Tavus call as the learner (`window.__voice.play("voices/answer.wav")`).
- `?route=a` (route A, needs a gateway with the talker route): Tavus runs the call and its LLM is our talker on the gateway; the talker's brief goes to the drawer role, and the lesson core gets the lines, the parts and the question. `?cap=` (default 120 s), `?idle=` (default 45 s with no voice), `?hidden=` (default 15 s hidden tab) end the call. Stop face, End lesson and closing the tab end it too. `?micfirst=1` turns the camera off and says why the mic is asked first. Local gateway: `supabase/functions/demo/test/local_serve.ts` in the Nomi repo; specs `e2e/route-a*.spec.ts`.
- A live run from a port that the gateway does not allow: `GATEWAY_URL=<gateway> node scripts/gateway-proxy.ts`, then `?gw=http://127.0.0.1:4298/demo`.

## Check it

```sh
pnpm check
pnpm test:e2e
```

`pnpm check` runs the type check, ESLint, Prettier and the module tests (the `unit` project: about 160 tests that load one module into a blank page, with no video). Run it before each pull request.
`pnpm test:e2e` runs every spec, one at a time (about 25 minutes). One spec: `pnpm exec playwright test e2e/lesson-app.spec.ts`. Each test of the `e2e` project records a video in `test-results/`.

All tests are Playwright specs in `e2e/`. They mock the gateway, Anthropic and Tavus, so they need no key, no network and make no paid call. A new module spec goes in the `moduleSpecs` list of `playwright.config.ts`; any other spec runs in the `e2e` project.

The live specs skip themselves, and they cost money. Each needs credentials and a switch. Put the credentials in `.env` (copy `.env.example`); the Playwright configs read it. Type the switch for one run only, so that a plain `pnpm test:e2e` never spends money: `SMOKE_LIVE=1 pnpm exec playwright test e2e/live-smoke.spec.ts`.

| Switch (one run)              | Credentials (`.env`)                   | Spec                                                                                                                                                                                             |
| ----------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SMOKE_LIVE=1`                | `NOMI_GATEWAY_URL`, `NOMI_INVITE_CODE` | `e2e/live-smoke.spec.ts`                                                                                                                                                                         |
| `S6_LIVE=1` or `S6_TAVUS=1`   | `NOMI_INVITE_CODE`                     | `e2e/s6/*` rehearsals (`S6_TAVUS` spends Tavus minutes). Shots and reports go to `S6_SHOTS` (default `test-results/s6`). `S6_INVITES=<file>` with `<label> <code>` rows gives the code by label. |
| `LIVE=smoke` or `LIVE=full`   | `NOMI_DEMO_CODE`                       | `e2e/tavus-live.spec.ts` (spends Tavus minutes)                                                                                                                                                  |
| `KEYS_LIVE=1`                 | `ANTHROPIC_API_KEY`, `TAVUS_API_KEY`   | `e2e/keys-live.spec.ts`                                                                                                                                                                          |
| `HOSTED_LIVE=1`, `HOSTED_URL` | `NOMI_INVITE_CODE`                     | `pnpm exec playwright test -c playwright.hosted.config.ts` (`e2e/hosted/`, not in the default run)                                                                                               |

`e2e/no-flicker.spec.ts` and one test of `e2e/s6/full-lesson-replay.spec.ts` need `ffmpeg` and skip without it.

## How it works

```text
  learner: voice, chips, typing, pen, shapes
      |                         |
      v                         v
  Tavus face (Daily call)    dock, panel, toolbar          src/ui/
  TavusRelay, TavusSpeaker      |
  src/tavus/                    |
      |   heard words, turns    |   answers, controls
      +------------+------------+
                   v
          LessonController                                 src/lesson/controller/
          (turns, slides, camera, pen, timers)
                   |                       ^
                   v                       | replies
          LessonHost + lesson brain  --->  ModelTransport   src/lesson/
          (Rust core as WebAssembly)       gateway | own key | replay
          packages/lesson-wasm/            src/lesson/gateway.ts, src/direct/, src/lesson/transport.ts
                   |
                   v  slides and steps
          LessonCanvas (frames, camera, ink)                src/app/lesson-canvas.ts
          SketchBoard + SketchLayer (the learner's        src/sketch/
          shapes, pen strokes, undo, eraser)
                   |
                   v  one iframe
          board runtime (draws each part in a worker)      vendor/board-runtime/
          picture packs from Cache Storage                 src/pictures/, public/pack-sw.js
```

`src/app/app.ts` builds this graph for `lesson.html`. The lesson brain decides each step: it asks the model for the next slide, reads the reply, and tells the canvas what to draw and the speaker what to say. Tavus hears the learner and decides when the learner has the floor; the tutor's words go back to Tavus as `conversation.echo`. If the call cannot start or drops, the lesson goes on with the browser voice.

In progress: route A (#2751) makes Tavus the talker, through our gateway as its model, and a separate drawer owns the board.

## Folders

| Folder                     | What it holds                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                 | `lesson.html`: the start screen hand-off, the lesson graph, the canvas.                                                   |
| `src/lesson/`              | The lesson host over the WebAssembly brain, with an injected clock and a model transport. `controller/` runs a lesson.    |
| `src/ui/`                  | The Nomi Mac look: `tokens.css`, `icons.ts`, and plain DOM components with props and events. Gallery: `ui.html`.          |
| `src/tavus/`               | The Tavus face call: Daily room, relay of its events, speaker. `tavus.html` is the call on its own.                       |
| `src/start/`               | The start screen: invite or own keys, topic, plain-word errors.                                                           |
| `src/pictures/`            | Web pictures: `K.picture` needs, the gateway picture source, the Cache Storage shelf.                                     |
| `src/host/`, `src/canvas/` | The board runtime frame and its messages; the pan and zoom viewport.                                                      |
| `src/direct/`, `src/keys/` | Own-keys mode: Anthropic and Tavus calls from the browser, and the key store.                                             |
| `packages/lesson-wasm/`    | The Rust wrapper of the Nomi lesson core, its built output in `pkg/`, and the fixtures the tests replay.                  |
| `vendor/`                  | Copies from the Nomi repository: board runtime, picture packs, contract schemas, tutor prompt. `SOURCE` names the commit. |
| `e2e/`                     | Playwright specs. `support/` and `faults/kit.ts` hold the shared mocks. `mac-reference/` holds the Mac snapshots.         |
| `scripts/`                 | Bootstrap, the wasm build, the sync from Nomi, the Pages deploy, the gateway proxy, the Tavus persona.                    |

## The lesson brain (WebAssembly)

The lesson state machine is Rust code from the Nomi repository (`nomi-lesson`, `nomi-board`), built as WebAssembly.
The built output is committed in `packages/lesson-wasm/pkg/`, so you do not need Rust to run or test the page. `packages/lesson-wasm/SOURCE` names the Nomi commit.

To build it again you need a Nomi checkout (a private repository):

```sh
NOMI_CORE=<nomi>/core pnpm bootstrap
```

`pnpm build:wasm` installs the `wasm-bindgen` that `packages/lesson-wasm/Cargo.toml` pins into `.tools/bin/` when it is missing, then builds. After a build, run `pnpm exec playwright test e2e/lesson-*.spec.ts`: the TypeScript host must still equal the native logs.

## Sync from Nomi

One sync brings the Nomi core, the board runtime, the prompt and the fixtures to one Nomi commit, and rebuilds the wasm:

```sh
NOMI=<nomi> pnpm sync:core
```

`scripts/sync-core.sh` copies `apps/board-runtime`, the contract files of `schemas/board-canvas`, the tutor prompt of the version `nomi-api` uses (`LESSON_PROMPT`) as `vendor/prompts/board-lesson/tutor.md`, the tutor role of `config/models.toml` as `vendor/tutor-role.json` (own-keys lessons use it), and the shared fixtures. Then write the native logs again: the golden logs (`packages/lesson-wasm/test/fixtures/golden/`) and `prompt-native.json` come from a throwaway native test in a scratch copy of Nomi (see `packages/lesson-wasm/SOURCE`).

## Tavus call page (route B)

`tavus.html` runs a lesson with a Tavus face on its own page. The page starts the call through the demo gateway (`POST /demo/tavus/start`), and ends it on End, tab close, a dropped room and the cap.

Open `/tavus.html#code=<invite>`. Query: `gw` (gateway URL), `cap` (seconds, default 140), `video=0` (no learner camera). Tests: `pnpm exec playwright test e2e/tavus*.spec.ts` (mock Daily and gateway).

Customer key: `TAVUS_API_KEY=<key> node scripts/tavus-persona.ts` creates the two tools and the persona in that account and prints `{palId, faceId}`. It is idempotent. `--print` shows the request bodies without a key.

## Host it yourself

`pnpm deploy:pages` builds with the base path `/nomi-whiteboard/` and force-pushes `dist` to the `gh-pages` branch of `origin`. The root page opens `lesson.html`; the first replay page is `replay.html`.
Check a hosted site with `HOSTED_URL=<site> pnpm exec playwright test -c playwright.hosted.config.ts`. Add `HOSTED_LIVE=1` and an invite to run one live lesson (a few cents).

What runs with no key, with your own keys, or with an invite, and what your own gateway needs: [`docs/self-host.md`](docs/self-host.md).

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
