const CACHE_NAME = "civil-shell-v7";
const APP_SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/manifest.json"];

// Precache the entry chunks and their static dependency graph, plus the application's own
// lazy-loaded workspace chunks (see src/App.tsx) so every workspace keeps working offline.
// Other dynamic imports (the PDF.js library, the optional HEIC decoder, ...) are NOT precached:
// they are fetched on demand and cached by the fetch handler after the user actually needs them.
function addStaticChunk(manifest, key, assets, visited) {
  if (visited.has(key)) return;
  const entry = manifest[key];
  if (!entry || typeof entry !== "object") return;

  visited.add(key);
  if (typeof entry.file === "string") assets.add("/" + entry.file);

  for (const file of [...(entry.css || []), ...(entry.assets || [])]) {
    if (typeof file === "string") assets.add("/" + file);
  }

  for (const importedKey of entry.imports || []) {
    if (typeof importedKey === "string") {
      addStaticChunk(manifest, importedKey, assets, visited);
    }
  }
}

// First-party lazy workspace chunks: dynamic entries under src/ whose file name ends in Workspace.tsx.
function isLazyWorkspaceKey(key, entry) {
  return entry?.isDynamicEntry === true && key.startsWith("src/") && /Workspace\.tsx$/.test(key);
}

async function precacheApplication() {
  const response = await fetch("/manifest.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("The Vite asset manifest could not be fetched.");
  const manifest = await response.json();
  const assets = new Set(APP_SHELL);
  const visited = new Set();
  const entryKeys = Object.keys(manifest).filter(key => manifest[key]?.isEntry === true);

  if (entryKeys.length === 0) {
    throw new Error("The Vite asset manifest does not contain an application entry.");
  }

  for (const key of entryKeys) {
    addStaticChunk(manifest, key, assets, visited);
  }

  const workspaceKeys = Object.keys(manifest).filter(key => isLazyWorkspaceKey(key, manifest[key]));
  if (workspaceKeys.length === 0) {
    // Do not fail the install: the app still works online, but lazy workspaces would not be
    // available offline until they have been opened once.
    console.warn("Service worker: no lazy workspace chunks were found in the Vite manifest.");
  }
  for (const key of workspaceKeys) {
    addStaticChunk(manifest, key, assets, visited);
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

  const url = new URL(request.url);
  // Cache only fingerprinted static build assets. Never cache arbitrary same-origin
  // GET responses such as API data, user-generated documents, or dynamic endpoints.
  // .mjs is included because the PDF.js worker and renderer are emitted as .mjs files.
  const isFingerprintedAsset = url.pathname.startsWith("/assets/")
    && /-[A-Za-z0-9_-]{8,}\.(?:js|mjs|css|woff2?|svg|png|jpe?g|webp|avif)$/i.test(url.pathname);
  if (!isFingerprintedAsset) return;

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
