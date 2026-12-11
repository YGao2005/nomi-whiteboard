#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
sh scripts/sync-core.sh
git diff --exit-code vendor packages src/ui
untracked=$(git status --porcelain -- vendor packages src/ui)
[ -z "$untracked" ] || { echo "sync:check: the sync left files that are not committed:" >&2; echo "$untracked" >&2; exit 1; }
