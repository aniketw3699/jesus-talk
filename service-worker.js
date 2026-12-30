// Retire the former root-scoped PWA service worker.
// The old worker cached the app shell (including /offline-core.js), so
// returning visitors kept running a stale engine after deploys. This
// worker takes over, deletes EVERY cache (not just "1into1-*" — cache
// names changed across versions and leftovers kept serving old files),
// reloads open pages once so they fetch the current bundle, then
// unregisters itself. Pages only register this when an old worker is
// actually present, so fresh visitors never install it and the reload
// cannot loop.
self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));

    await self.clients.claim();

    const clients = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    await self.registration.unregister();

    for (const client of clients) {
      try {
        await client.navigate(client.url);
      } catch (_) {}
    }
  })());
});

// No fetch handler: nothing is served from cache while retiring.
