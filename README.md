# Nomi whiteboard

A whiteboard lesson that runs in a web browser.
A tutor draws on an infinite canvas, one step at a time. The learner pans and zooms the canvas.

This repository is private for now. It holds no secrets: never add a key, a token, or a `.env` file.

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

## Layout

- `src/`: the browser code (TypeScript, strict).
- `src/lesson/`: the lesson host. It runs the WebAssembly lesson brain with an injected clock and a model transport (`ReplayTransport` for tests).
- `vendor/board-runtime/`: the drawing runtime, copied one time from the Nomi repository. `SOURCE` names the commit.
- `vendor/packs/`: the pictures and icons that the runtime can load.
- `public/fixtures/`: saved lessons for the replay page.
- `packages/lesson-wasm/`: the Rust wrapper and the built WebAssembly.
- `e2e/`: Playwright tests.

## License

No license has been chosen yet. See `LICENSE`.
