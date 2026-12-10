#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
nomi="${NOMI:?set NOMI to a Nomi checkout, for example ~/Nomi}"
prompt=$(sed -n 's/.*LESSON_PROMPT: (&str, u32) = ("board-lesson", \([0-9]*\)).*/\1/p' "$nomi/core/crates/nomi-api/src/lesson.rs")
[ -n "$prompt" ] || { echo "LESSON_PROMPT not found in nomi-api/src/lesson.rs" >&2; exit 1; }
fixtures="$nomi/core/crates/nomi-lesson/tests/fixtures"
rsync -a --delete --exclude test --exclude __pycache__ "$nomi/apps/board-runtime/" "$root/vendor/board-runtime/"
for file in api.d.ts host.v1.schema.json pack.v1.schema.json report.v1.schema.json slide.v1.schema.json; do
  cp "$nomi/schemas/board-canvas/$file" "$root/vendor/schemas/$file"
done
rm -f "$root"/vendor/prompts/board-lesson/*.md
cp "$nomi/prompts/board-lesson/v$prompt.md" "$root/vendor/prompts/board-lesson/tutor.md"
python3 -I -c 'import json, sys, tomllib; r = tomllib.load(open(sys.argv[1], "rb"))["roles"]["tutor"]; json.dump({"model": r["model"], "maxTokens": r["max_tokens"], "effort": r["reasoning_effort"]}, open(sys.argv[2], "w"), indent=2); open(sys.argv[2], "a").write("\n")' "$nomi/config/models.toml" "$root/vendor/tutor-role.json"
cp "$nomi/schemas/board-canvas/fixtures/report-heart-moon.json" "$root/packages/lesson-wasm/test/fixtures/report-heart-moon.json"
for part in scripts decks tags/levers; do
  mkdir -p "$root/packages/lesson-wasm/test/fixtures/$part"
  rsync -a --existing "$fixtures/$part/" "$root/packages/lesson-wasm/test/fixtures/$part/"
done
echo "synced from $(git -C "$nomi" rev-parse HEAD), prompt v$prompt"
