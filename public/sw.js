const CACHE_NAME = "civil-shell-v3";
const APP_SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/.vite/manifest.json"];

async function precacheApplication() {
  const response = await fetch("/.vite/manifest.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("The Vite asset manifest could not be fetched.");
  const manifest = await response.json();
  const assets = new Set(APP_SHELL);
  for (const entry of Object.values(manifest)) {
    if (!entry || typeof entry !== "object") continue;
    if (typeof entry.file === "string") assets.add("/" + entry.file.replace(/^\\//, ""));
    for (const file of [...(entry.css || []), ...(entry.assets || [])]) {
      if (typeof file === "string") assets.add("/" + file.replace(/^\\//, ""));
    }
  }
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll([...assets]);
}

self.addEventListener("install", event => {
  event.waitUntil(
    precacheApplication()
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith("civil-shell-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  // Always try the network first for navigations so deployments can update the app shell.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put("/", response.clone());
        }
        return response;
      } catch {
        return (await caches.match("/")) || Response.error();
      }
    })());
    return;
  }

  // Vite's hashed build assets are safe to cache-first within this versioned cache.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return Response.error();
    }
  })());
});
