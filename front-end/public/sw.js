/* eslint-env serviceworker */
const STATIC_CACHE = "cori-public-v2";
const OFFLINE = "/offline.html";
const STATIC_FILES = [OFFLINE, "/theme.js", "/icons/cori-192.png", "/icons/cori-512.png"];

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

// A push can carry one opaque delivery reference. Never render text or navigate to a URL
// from the message. Authorization and the real destination come from the authenticated inbox.
function delivery(value) {
  return typeof value === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value)
    ? value.toLowerCase()
    : "inbox";
}

self.addEventListener("push", (event) => {
  let notice = "inbox";
  try {
    const message = event.data?.json();
    if (message?.kind === "refresh") notice = delivery(message.notice);
  } catch {
    // An empty or obsolete payload is just a request to check the inbox.
  }
  event.waitUntil(
    self.registration.showNotification("Cori", {
      body: "Você tem uma atualização no Cori.",
      icon: "/icons/cori-192.png",
      lang: "pt-BR",
      tag: "cori-" + notice,
      data: { notice },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notice = delivery(event.notification.data?.notice);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      for (const tab of windows) {
        const url = new URL(tab.url);
        if (
          url.origin !== self.location.origin ||
          !/^\/(?:psicologo\/|paciente\/portal|entrar)/.test(url.pathname)
        )
          continue;
        try {
          await tab.focus();
          tab.postMessage({ type: "cori:pending", notice });
          return;
        } catch {
          /* Browser may require opening a fresh window. */
        }
      }
      // The fragment stays off HTTP logs. The entry script removes it before the router runs.
      await self.clients.openWindow("/#aviso=" + notice);
    })(),
  );
});
