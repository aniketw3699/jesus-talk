/* 1into1 with Jesus service worker — honest offline fallback only.
 * Pages/scripts/styles/config: NETWORK-FIRST (online = always fresh,
 * cache copy served only when network fails), so no stale build.
 * Bible book JSON (public-domain WEB from GitHub): cache-first with
 * background revalidation — books opened online may reopen offline;
 * unopened books are NOT available offline, no full-Bible download.
 * Images/icons: cache-first + revalidate. API/chat/tts/transcribe/
 * analytics/auth/non-GET/audio/video: never intercepted or cached.
 * Only this worker's own versioned cache is read. */
"use strict";
const CACHE_NAME = "1into1-shell-2027-01-02-1";
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [
  "/jesus.html","/bible.html","/offline-bible.html",OFFLINE_URL,
  "/privacy.html","/terms.html","/refund.html","/manifest.webmanifest",
  "/favicon.svg","/favicon-32.png","/pwa-icon.svg","/brand-logo.png",
  "/seo-pages.css","/company.css","/bible-manifest.js",
  "/local-bible-engine.js","/local-knowledge.js","/local-scripture-data.js",
  "/bible-qa.js","/offline-core.js","/local-experiences.js",
  "/private-sync.js","/firebase-config.js","/launch-config.js",
  "/billing-config.js"
];
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(PRECACHE_URLS.map((url) =>
      cache.add(new Request(url, { cache: "reload" }))));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.startsWith("1into1-shell-") && k !== CACHE_NAME)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
function isBibleBookJson(url) {
  return url.hostname === "raw.githubusercontent.com" &&
    url.pathname.includes("/world-english-bible/") &&
    url.pathname.endsWith(".json");
}
function isNeverCache(url) {
  return url.hostname.endsWith(".workers.dev") ||
    url.hostname.includes("google-analytics") ||
    url.hostname.includes("googletagmanager") ||
    url.hostname.includes("firebase") ||
    url.hostname.includes("lemonsqueezy") ||
    /\/(chat|tts|transcribe|entitlement|webhook)(\/|$)/.test(url.pathname);
}
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const offline = await cache.match(OFFLINE_URL);
      if (offline) return offline;
    }
    throw err;
  }
}
async function cacheFirstRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request).then((response) => {
    if (response && (response.ok || response.type === "opaque")) {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  }).catch(() => null);
  if (cached) { event.waitUntil(network.catch(() => {})); return cached; }
  const response = await network;
  if (response) return response;
  throw new Error("Offline and not cached: " + request.url);
}
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try { url = new URL(request.url); } catch (_) { return; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (isNeverCache(url)) return;
  if (request.destination === "audio" || request.destination === "video") return;
  if (isBibleBookJson(url)) { event.respondWith(cacheFirstRevalidate(request, event)); return; }
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate" ||
      ["document","script","style","worker","manifest"].includes(request.destination) ||
      /\.(html|js|css|json|webmanifest)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (request.destination === "image" || /\.(png|jpe?g|svg|webp|ico)$/.test(url.pathname)) {
    event.respondWith(cacheFirstRevalidate(request, event));
  }
});
