# Nomi whiteboard

A whiteboard lesson that runs in a web browser.
A tutor draws on an infinite canvas, one step at a time. The learner pans and zooms the canvas.

This repository is private for now. It holds no secrets: never add a key, a token, or a `.env` file.

## Try it (quick start)

Open https://ygao2005.github.io/nomi-whiteboard/ in Chrome.

1. Pick "Use an invite code" and type the invite you were given. An invite shares our gateway: you need no key. (A link of the form `...#code=<invite>` fills it in for you.)
2. Pick a topic, or type your own. Eight topics that we tested:
   - How do supply and demand set a price?
   - How does probability work with two dice?
   - How does binary search work?
   - Explain how an electric circuit works with a battery and a bulb
   - How does the internet route a packet from my laptop to a website?
   - Why is the sky blue?
   - How do plate tectonics cause earthquakes and volcanoes?
   - How does the Moon cause the tides?
3. Press Start lesson. Allow the microphone if you use the Tavus face: the tutor talks, you can speak, and it stops when you interrupt.

What to expect: the first mark appears in about 4 to 6 seconds. Each turn adds a slide to the right of the last one. Answer a question with a chip, by typing, by voice, or by drawing. Drag or scroll to pan, pinch or Ctrl+scroll to zoom. M mutes the microphone. The lesson menu ends the lesson. The call has a time cap.
Topics that need a map or a body diagram (the heart, history maps) use a real picture from Wikimedia Commons with an invite.

Own keys: pick "Use your own keys" and paste an Anthropic key and a Tavus key. Both are needed. The browser sends tutor calls to api.anthropic.com (Sonnet 5.5) and face calls to tavusapi.com, and nothing else. The first lesson makes the two tools and the persona in your Tavus account (`src/tavus/persona.ts`), and later lessons reuse them. The face call has a 15 minute cap. Pictures of the web come only with an invite; with your own keys the board draws the labelled placeholder frame.

Privacy: the page is static. Your keys stay in this browser (localStorage) until you press Forget keys. Your invite stays in this browser tab (sessionStorage). Your voice goes to Tavus for the face call only. With an invite, tutor words go through our gateway to zero-data-retention model providers; with your own keys, they go straight from your browser to Anthropic. We keep no recording.

Host it yourself: `pnpm deploy:pages` builds with the base path `/nomi-whiteboard/` and force-pushes `dist` to the `gh-pages` branch (nothing else). The root page opens `lesson.html`; the saved-lesson page is `replay.html`. Check a hosted site with `HOSTED_URL=<site> HOSTED_LIVE=1 pnpm exec playwright test -c playwright.hosted.config.ts`: the live part needs an invite (see `e2e/s6/kit.ts`) and costs a few cents.

## Run it locally

```sh
pnpm install
pnpm dev
```

Open the address that `pnpm dev` prints.

## Check it

```sh
pnpm typecheck
pnpm lint
pnpm exec playwright install chromium
pnpm test:e2e
```

The install step is needed one time. Each test records a video in `test-results/

## Lesson brain (WebAssembly)

The lesson state machine is Rust code from the Nomi repository, built as WebAssembly.
The built output is in `packages/lesson-wasm/pkg/`, so you do not need Rust to run or test the page.
To build it again, you need a Nomi checkout that has the change from pull request 2698, and `wasm-bindgen` 0.2.129 in `.tools/bin/`:

```sh
NOMI_CORE=~/Nomi/core pnpm build:wasm
```

`packages/lesson-wasm/SOURCE` names the Nomi commit.

## UI

`src/ui/` holds the Nomi Mac look: `tokens.css` (colors, type, spacing, shadows, motion), `icons.ts`, and plain DOM components with props and events (`panel/`, `shell/`).
`ui.html` is the component gallery: `?fixture=beside|over|closed|card|card4` match the Mac snapshots in `e2e/mac-reference/`, `?shell=transcript|chat` shows the lesson shell, `?theme=dark` switches the palette.

## The lesson page

`lesson.html` is the one entry page: start card, then the lesson controller, the board, the dock and panel, the lesson menu, and the voice (Tavus face by default, browser voice or none as options).

- `#code=<invite>` sets the invite (kept in sessionStorage). `?topic=` sets the topic. `?gw=<url>` sets the demo gateway.
- `?voice=tavus` (default), `browser`, or `none`. `?cap=<seconds>` sets the Tavus call cap, `?video=0` leaves the learner camera off.
- `?replay=<deck>` runs a saved lesson with no model call (`caching`, `caching-draw`). `?autostart=1` skips the start card.
- Live run from a port the gateway does not allow: `GATEWAY_URL=<gateway> node scripts/gateway-proxy.ts`, then `?gw=http://127.0.0.1:4298/demo`.
- `?fakemic=1` feeds `public/voices/*.wav` to the Tavus call as the learner (`window.__voice.play("voices/answer.wav")`).

## Sync from Nomi

One sync brings the Nomi core, the board runtime, the prompt and the fixtures to the commit named in `vendor/SOURCE` and `packages/lesson-wasm/SOURCE`.

```sh
NOMI=~/Nomi pnpm sync:core
```

`pnpm sync:core` copies `apps/board-runtime`, the contract files of `schemas/board-canvas`, the tutor prompt of the version `nomi-api` uses (`LESSON_PROMPT`) as `vendor/prompts/board-lesson/tutor.md`, the tutor role of `config/models.toml` as `vendor/tutor-role.json` (own-keys lessons use it), the shared fixtures and the report fixture, then rebuilds the wasm. Then write the native logs again: the golden logs (`test/fixtures/golden/`) and `test/fixtures/prompt-native.json` come from a throwaway native test in a scratch copy of Nomi (see `packages/lesson-wasm/SOURCE`). Run `pnpm exec playwright test e2e/lesson-*.spec.ts` after it: the TypeScript host must still equal the native logs.

## Layout

- `src/`: the browser code (TypeScript, strict).
- `src/lesson/`: the lesson host. It runs the WebAssembly lesson brain with an injected clock and a model transport (`ReplayTransport` for tests).
- `vendor/board-runtime/`: the drawing runtime, copied one time from the Nomi repository. `SOURCE` names the commit.
- `src/pictures/`: web pictures. When a slide calls `K.picture`, the wasm facade (`picture_needs`, from `nomi_lesson::needs_of_action`) names the pictures, `GatewayPictures` asks `{gateway}/ai/picture`, and `Shelf` keeps the pack in Cache Storage. `public/pack-sw.js` serves `pack/web-*@1/` from that cache, so the board runtime loads the pack as the Mac app does from disk. A slide waits for its pictures for up to 15 seconds; on a miss it keeps the placeholder frame.
- `vendor/packs/`: the pictures and icons that the runtime can load.
- `public/fixtures/`: saved lessons for the replay page.
- `packages/lesson-wasm/`: the Rust wrapper and the built WebAssembly.
- `e2e/`: Playwright tests.

## License

No license has been chosen yet. See `LICENSE`.

## Tavus call (route B)

`tavus.html` runs a lesson with a Tavus face. The page starts the call through the demo gateway (`POST /demo/tavus/start`), and ends it on End, tab close, a dropped room and the cap. Tavus hears the learner and decides the turn; the tutor answers through the gateway and its lines go back to Tavus as `conversation.echo`. If the call cannot start or drops, the lesson goes on with browser voice.

Open `/tavus.html#code=<invite>`. Query: `gw` (gateway URL), `cap` (seconds, default 140), `video=0` (no learner camera). Tests: `pnpm exec playwright test e2e/tavus*.spec.ts` (mock Daily and gateway). The live spec needs `NOMI_DEMO_CODE` and spends Tavus minutes: `LIVE=smoke|full`.

Customer key: `TAVUS_API_KEY=<key> node scripts/tavus-persona.ts` creates the two tools and the persona (full pipeline, Tavus LLM muted by a `hand_to_tutor` tool, Raven-2 with callouts off, Sparrow-2) in that account and prints `{palId, faceId}`. It is idempotent. `--print` shows the request bodies without a key.
