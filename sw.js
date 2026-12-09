const cachePrefix = `driplog-app-shell:${self.registration.scope}:`;
const cacheName = `${cachePrefix}v2`;
const indexUrl = new URL("./index.html", self.registration.scope).href;
const appUrls = new Set([
  "./index.html",
  "./styles.css",
  "./app.js",
  "./brew.js",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./assets/apple-touch-icon.png",
].map((path) => new URL(path, self.registration.scope).href));

self.addEventListener("install", (event) => {
  const requests = [...appUrls].map((url) => new Request(url, { cache: "reload" }));
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(requests)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

async function serveAppFile(cacheKey, request) {
  const cache = await caches.open(cacheName);
  return await cache.match(cacheKey) ?? fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  url.search = "";
  const cacheKey = request.mode === "navigate" && url.href === self.registration.scope
    ? indexUrl
    : url.href;

  if (appUrls.has(cacheKey)) {
    event.respondWith(serveAppFile(cacheKey, request));
  }
});
