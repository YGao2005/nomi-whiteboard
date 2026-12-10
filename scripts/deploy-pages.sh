#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
base="/nomi-whiteboard/"
remote="$(git remote get-url origin)"

pnpm exec tsc --noEmit
pnpm exec vite build --base "$base"

mv dist/index.html dist/replay.html
cat > dist/index.html <<'HTML'
<!doctype html>
<meta charset="utf-8">
<title>Nomi whiteboard</title>
<script>location.replace("lesson.html" + location.search + location.hash);</script>
<noscript><a href="lesson.html">Open the lesson</a></noscript>
HTML
touch dist/.nojekyll

rm -rf dist/.git
git -C dist init -q -b gh-pages
git -C dist add -A
git -C dist -c user.name="nomi-pages" -c user.email="pages@users.noreply.github.com" commit -q -m "Deploy $(git rev-parse --short HEAD)"
git -C dist push -q --force "$remote" gh-pages:gh-pages
rm -rf dist/.git
echo "https://ygao2005.github.io/nomi-whiteboard/"
