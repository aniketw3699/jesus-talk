#!/usr/bin/env bash
# Assemble the static frontend into public/.
# Vercel's Python runtime only serves static files from public/;
# root-level .html/.js are ignored and every request hits the FastAPI app.
# Firebase Hosting also serves this same public/ bundle.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf public
mkdir -p public
for f in jesus.html bible.html bible-study.html christian-prayer-app.html \
         prayer-guides.html offline-bible.html offline.html blogs.html \
         blessing.html privacy.html terms.html refund.html 404.html \
         about.html assurance.html methodology.html security.html sample-review.html \
         bible-manifest.js billing-config.js firebase-config.js launch-config.js \
         local-bible-engine.js local-experiences.js local-knowledge.js \
         local-scripture-data.js bible-qa.js offline-core.js private-sync.js blog-player.js \
         service-worker.js company.css seo-pages.css manifest.webmanifest robots.txt \
         BG1.png card-bg.png brand-logo.png brand-logo.svg favicon-32.png \
         favicon.svg pwa-icon.svg ambient.mp3; do
  [ -f "$f" ] && cp "$f" public/
done
for d in blogs guides; do [ -d "$d" ] && cp -R "$d" public/; done
# Jesus Chat is the home page on its own domains.
cp jesus.html public/index.html
# Cache busting: stamp every local .js/.css reference (and the service-worker
# registration) with a content hash of the bundle's code. Unversioned URLs
# like /offline-core.js were served stale from browser/SW caches after a
# deploy, so the live page kept running the old engine. The hash changes
# whenever any stamped file changes, forcing a fresh fetch; HTML itself is
# served no-cache (see vercel.json headers) so new hashes are picked up.
BUILD_HASH="$(cat public/*.js public/*.css public/*.html 2>/dev/null | sha256sum | cut -c1-12)"
find public -name '*.html' -type f -print0 | xargs -0 perl -i -pe \
  "s{((?:src|href)=\"(?!https?:|//|data:)[^\"]+\\.(?:js|css))\"}{\$1?v=$BUILD_HASH\"}g; s{(/service-worker\\.js)(?![?\\w])}{\$1?v=$BUILD_HASH}g"
echo "build hash: $BUILD_HASH"
echo "public bundle:"; find public -type f | wc -l; du -sh public
