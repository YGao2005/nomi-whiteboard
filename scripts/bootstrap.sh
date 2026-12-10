#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

node_floor="22.18.0"

fail() {
  printf '\nbootstrap: %s\n' "$1" >&2
  exit 1
}

step() {
  printf '\n== %s\n' "$1"
}

step "Node.js $node_floor or later"
command -v node >/dev/null || fail "Node.js is missing. Install Node.js 24 LTS from https://nodejs.org (or run 'nvm install' in this folder)."
node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
const ok = major > 22 || (major === 22 && minor >= 18);
if (!ok) { console.error("Node.js " + process.versions.node + " is too old: the scripts run TypeScript directly, which needs 22.18 or later."); process.exit(1); }
console.log("Node.js " + process.versions.node);
' || fail "update Node.js, then run 'pnpm bootstrap' again."

step "pnpm"
command -v pnpm >/dev/null || fail "pnpm is missing. Run 'corepack enable' (Node.js 24 and older), or 'npm install --global pnpm@9'."
echo "pnpm $(pnpm --version)"

step "Packages"
pnpm install --frozen-lockfile

step "Chromium for the Playwright tests"
pnpm exec playwright install chromium

step "Lesson brain (WebAssembly)"
if [ -z "${NOMI_CORE:-}" ]; then
  echo "Uses the committed build in packages/lesson-wasm/pkg. You do not need Rust."
  echo "To build it again from a Nomi checkout: NOMI_CORE=<nomi>/core pnpm bootstrap"
else
  pnpm build:wasm
fi

step "Type check"
pnpm typecheck

cat <<'DONE'

Ready. Next:
  pnpm dev        then open http://localhost:5173/lesson.html?replay=caching-draw&autostart=1
                  (a saved lesson: no key, no network)
  pnpm check      type check, lint, format and the module tests
  pnpm test:e2e   every Playwright spec (about 25 minutes, no key needed)
DONE
