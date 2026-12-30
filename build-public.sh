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
         local-scripture-data.js offline-core.js private-sync.js blog-player.js \
         service-worker.js company.css seo-pages.css manifest.webmanifest robots.txt \
         BG1.png card-bg.png brand-logo.png brand-logo.svg favicon-32.png \
         favicon.svg pwa-icon.svg ambient.mp3; do
  [ -f "$f" ] && cp "$f" public/
done
for d in blogs guides; do [ -d "$d" ] && cp -R "$d" public/; done
# Jesus Chat is the home page on its own domains.
cp jesus.html public/index.html
echo "public bundle:"; find public -type f | wc -l; du -sh public
