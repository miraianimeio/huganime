const VERSION = "huganime-v3";
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;

const PRECACHE = [
  "/home",
  "/css/home.css",
  "/css/navbar.css",
  "/css/nav-links.css",
  "/css/footer.css",
  "/css/modal.css",
  "/css/scrollbar.css",
  "/assets/logo-frieren.png",
  "/assets/logo-staff.png",
  "/assets/favicon-frieren.png"
];

const API_PATHS = new Set(["/server-check", "/s2-episode", "/s2-debug", "/skip-times", "/status-data", "/dub-counts"]);
const STATIC_EXT = /\.(?:png|jpe?g|webp|gif|svg|ico|woff2?)$/i;
const CODE_EXT = /\.(?:js|css|json)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(url))))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function store(cacheName, request, response) {
  if (!response || !response.ok || response.status !== 200) return;
  const copy = response.clone();
  caches.open(cacheName).then((cache) => cache.put(request, copy));
}

function networkFirst(request, cacheName, fallbackUrl) {
  return fetch(request)
    .then((response) => {
      store(cacheName, request, response);
      return response;
    })
    .catch(() =>
      caches.match(request).then((cached) => cached || (fallbackUrl ? caches.match(fallbackUrl) : undefined) || Response.error())
    );
}

function staleWhileRevalidate(event, cacheName) {
  const { request } = event;
  const refresh = fetch(request, { cache: "no-cache" })
    .then((response) => {
      store(cacheName, request, response);
      return response;
    })
    .catch(() => null);
  event.waitUntil(refresh);
  return caches.match(request).then((cached) => cached || refresh.then((response) => response || Response.error()));
}

function cacheFirst(request, cacheName) {
  return caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      store(cacheName, request, response);
      return response;
    });
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (API_PATHS.has(url.pathname) || url.pathname === "/service-worker.js") return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, PAGE_CACHE, "/home"));
    return;
  }
  if (CODE_EXT.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(event, STATIC_CACHE));
    return;
  }
  if (STATIC_EXT.test(url.pathname)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
  }
});
