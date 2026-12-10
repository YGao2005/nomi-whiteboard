const CACHE = "nomi-web-pictures";
const WEB_PACK = /\/pack\/web-[^/]+@1\//;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!WEB_PACK.test(url.pathname)) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(url.origin + url.pathname))
      .then((found) => found ?? new Response(null, { status: 404 })),
  );
});
