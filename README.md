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

## Layout

- `src/`: the browser code (TypeScript, strict).
- `vendor/board-runtime/`: the drawing runtime, copied one time from the Nomi repository. `SOURCE` names the commit.
- `vendor/packs/`: the pictures and icons that the runtime can load.
- `public/fixtures/`: saved lessons for the replay page.
- `e2e/`: Playwright tests.

## License

No license has been chosen yet. See `LICENSE`.
