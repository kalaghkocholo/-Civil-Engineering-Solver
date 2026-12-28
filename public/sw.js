const CACHE_NAME = "civil-shell-v8";
const OCR_ASSET_CACHE = "civil-ocr-assets-v1";
const OCR_UPSTREAM = "https://raw.githubusercontent.com/givia/ParisaOCR/f5a8ea1e134b4ca9a964e1298e87339a92df77aa/";
const OCR_ASSETS = new Set([
  "vendor/ort/ort.wasm.min.mjs",
  "vendor/ort/ort-wasm-simd-threaded.wasm",
  "models/recognizer.json",
  "models/parisaocr-fa-0.2.onnx",
  "models/ppocrv6-det-small.onnx",
]);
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
  const requestUrl = new URL(request.url);
  const ocrPrefix = "/__ocr_asset__/";
  if (request.method === "GET" && requestUrl.origin === self.location.origin
    && requestUrl.pathname.startsWith(ocrPrefix)) {
    const assetPath = requestUrl.pathname.slice(ocrPrefix.length);
    if (!OCR_ASSETS.has(assetPath)) {
      event.respondWith(new Response("Unknown OCR asset", { status: 404 }));
      return;
    }
    event.respondWith((async () => {
      const cache = await caches.open(OCR_ASSET_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(new URL(assetPath, OCR_UPSTREAM), {
          mode: "cors",
          credentials: "omit",
        });
        if (!response.ok || response.type === "opaque") return response;
        const headers = new Headers(response.headers);
        if (assetPath.endsWith(".mjs")) headers.set("Content-Type", "text/javascript; charset=utf-8");
        else if (assetPath.endsWith(".wasm")) headers.set("Content-Type", "application/wasm");
        else if (assetPath.endsWith(".json")) headers.set("Content-Type", "application/json; charset=utf-8");
        else if (assetPath.endsWith(".onnx")) headers.set("Content-Type", "application/octet-stream");
        const localResponse = new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
        try {
          await cache.put(request, localResponse.clone());
        } catch (cacheError) {
          // A full browser cache must not prevent this online OCR session from running.
          console.warn("Civil OCR asset could not be cached for offline use.", cacheError);
        }
        return localResponse;
      } catch {
        return Response.error();
      }
    })());
    return;
  }
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin) return;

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
