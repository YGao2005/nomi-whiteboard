#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
nomi=$(cd "${NOMI:?set NOMI to a Nomi checkout, for example ~/Nomi}" && pwd)
packs="anatomy@2 health-icons@3 tabler@2"

fail() {
  echo "sync:core: $1" >&2
  exit 1
}

[ -d "$nomi/core/crates/nomi-lesson" ] || fail "NOMI=$nomi is not a Nomi checkout"
dirty=$(git -C "$nomi" status --porcelain -- apps/board-runtime apps/macos/Packages/NomiDesign schemas prompts packs config core)
[ -z "$dirty" ] || fail "NOMI has uncommitted changes, so one commit hash would not describe the files:
$dirty"
commit=$(git -C "$nomi" rev-parse HEAD)
date=$(git -C "$nomi" log -1 --format=%cs)

prompt=$(sed -n 's/.*LESSON_PROMPT: (&str, u32) = ("board-lesson", \([0-9]*\)).*/\1/p' "$nomi/core/crates/nomi-api/src/lesson.rs")
[ -n "$prompt" ] || fail "LESSON_PROMPT not found in nomi-api/src/lesson.rs"

rsync -a --delete --delete-excluded --exclude test --exclude README.md --exclude __pycache__ "$nomi/apps/board-runtime/" "$root/vendor/board-runtime/"
for patch in "$root"/vendor/patches/*.patch; do
  git -C "$root" apply "$patch" || fail "$patch does not apply to this Nomi commit; update it"
done

for file in api.d.ts host.v1.schema.json pack.v1.schema.json report.v1.schema.json slide.v1.schema.json; do
  cp "$nomi/schemas/board-canvas/$file" "$root/vendor/schemas/$file"
done

rm -rf "$root/vendor/prompts/board-lesson" "$root/vendor/packs"
mkdir -p "$root/vendor/prompts/board-lesson" "$root/vendor/packs"
cp "$nomi/prompts/board-lesson/v$prompt.md" "$root/vendor/prompts/board-lesson/tutor.md"
for pack in $packs; do
  rsync -a "$nomi/packs/$pack/" "$root/vendor/packs/$pack/"
done
python3 -I -c 'import json, sys, tomllib; r = tomllib.load(open(sys.argv[1], "rb"))["roles"]["tutor"]; json.dump({"model": r["model"], "maxTokens": r["max_tokens"], "effort": r["reasoning_effort"]}, open(sys.argv[2], "w"), indent=2); open(sys.argv[2], "a").write("\n")' "$nomi/config/models.toml" "$root/vendor/tutor-role.json"

fixtures="$root/packages/lesson-wasm/test/fixtures"
cp "$nomi/schemas/board-canvas/fixtures/report-heart-moon.json" "$fixtures/report-heart-moon.json"
for part in scripts decks tags/levers; do
  mkdir -p "$fixtures/$part"
  rsync -a --existing "$nomi/core/crates/nomi-lesson/tests/fixtures/$part/" "$fixtures/$part/"
done

design="$nomi/apps/macos/Packages/NomiDesign"
ui="$root/src/ui"
cp "$design/figma-tokens.json" "$ui/figma-tokens.json"
cp "$design/Sources/NomiDesign/Resources/board-tools.json" "$ui/toolbar/board-tools.json"
for set in line fill tabler; do
  rsync -a "$design/Sources/NomiDesign/Icons/$set/" "$ui/icons/$set/"
done
for licence in "$ui"/fonts/*OFL*; do
  cp "$design/Sources/NomiDesign/Fonts/$(basename "$licence")" "$licence"
done
(cd "$root" && pnpm exec prettier --log-level warn --write src/ui/toolbar/board-tools.json "src/ui/fonts/*OFL*")

heavy() {
  if [ -n "${NOMI_HEAVY_HELD:-}" ] || ! command -v just >/dev/null; then
    "$@"
  else
    just --justfile "$nomi/justfile" --working-directory "$nomi" heavy --stall 1800 -- "$@"
  fi
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export WEB_FIXTURES_OUT="$work" WEB_FIXTURES_PACKS="$packs" NOMI_CORE="$nomi/core"
heavy sh -c 'cd "$1/core" && exec cargo test -p nomi-api --lib web_fixtures -- --ignored --nocapture' sh "$nomi"
[ -s "$work/prompt-native.json" ] || fail "this Nomi commit has no web_fixtures test (nomi-api, lesson/web_fixtures_tests.rs), so the golden logs and prompt-native.json cannot be written"
cp "$work/prompt-native.json" "$fixtures/prompt-native.json"
for log in "$fixtures"/golden/*.json; do
  cp "$work/golden/$(basename "$log")" "$log"
done
heavy sh "$root/scripts/build-wasm.sh"

cat > "$root/packages/lesson-wasm/SOURCE" <<'TEXT'
The Rust code is the Nomi crates nomi-lesson, nomi-board and nomi-learn, at the commit named in vendor/SOURCE.

pkg/                                  built by scripts/build-wasm.sh (wasm-bindgen, target web)
test/fixtures/scripts, decks, tags/levers, report-heart-moon.json   copied from Nomi by scripts/sync-core.sh
test/fixtures/golden/, prompt-native.json   written by the Nomi test web_fixtures (nomi-api, lesson/web_fixtures_tests.rs) in the same run
src/                                  the web facade over the Nomi crates; it follows nomi-api/src/lesson.rs
TEXT
echo "Nomi $commit $date" > "$root/vendor/SOURCE"
echo "synced from $commit ($date), prompt v$prompt"
