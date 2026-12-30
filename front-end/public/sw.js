/* eslint-env serviceworker */
const STATIC_CACHE = "cori-public-v1";
const OFFLINE = "/offline.html";
const STATIC_FILES = [OFFLINE, "/icons/cori-192.png", "/icons/cori-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) =>
      cache.addAll(
        STATIC_FILES.map(
          (path) =>
            new Request(path, {
              credentials: "omit",
              redirect: "error",
              cache: "reload",
            }),
        ),
      ),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("cori-public-") && key !== STATIC_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

// Only the fixed public assets above may enter Cache Storage. Never store a navigation,
// a response from the API, an authenticated request or a URL containing a query string.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Authorization")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        return (await cache.match(OFFLINE)) || Response.error();
      }),
    );
  } else if (!url.search && STATIC_FILES.includes(url.pathname)) {
    event.respondWith(
      caches
        .open(STATIC_CACHE)
        .then(async (cache) => (await cache.match(url.pathname)) || fetch(request)),
    );
  }
});

// Do not trust push payload text, URLs, identifiers or images on a shared lock screen.
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("Cori", {
      body: "Você tem uma atualização no Cori.",
      icon: "/icons/cori-192.png",
      lang: "pt-BR",
      tag: "cori-update",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // A fresh navigation always crosses the login/identity boundary. Never target a stale view.
  event.waitUntil(self.clients.openWindow("/"));
});
