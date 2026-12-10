#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
nomi="${NOMI:?set NOMI to a Nomi checkout, for example ~/Nomi}"
prompt="${PROMPT_VERSION:?set PROMPT_VERSION, for example 16}"
fixtures="$nomi/core/crates/nomi-lesson/tests/fixtures"
rsync -a --delete --exclude test --exclude __pycache__ "$nomi/apps/board-runtime/" "$root/vendor/board-runtime/"
for file in api.d.ts host.v1.schema.json pack.v1.schema.json report.v1.schema.json slide.v1.schema.json; do
  cp "$nomi/schemas/board-canvas/$file" "$root/vendor/schemas/$file"
done
rm -f "$root"/vendor/prompts/board-lesson/*.md
cp "$nomi/prompts/board-lesson/v$prompt.md" "$root/vendor/prompts/board-lesson/"
cp "$nomi/schemas/board-canvas/fixtures/report-heart-moon.json" "$root/packages/lesson-wasm/test/fixtures/report-heart-moon.json"
for part in scripts decks tags/levers; do
  mkdir -p "$root/packages/lesson-wasm/test/fixtures/$part"
  rsync -a --existing "$fixtures/$part/" "$root/packages/lesson-wasm/test/fixtures/$part/"
done
echo "synced from $(git -C "$nomi" rev-parse HEAD)"
