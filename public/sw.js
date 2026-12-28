const CACHE_NAME = "civil-shell-v8";
const OCR_PACKAGE_VERSION = "parisa-f5a8ea1-onnx1311-v2";
const OCR_ASSET_CACHE = `civil-ocr-assets-${OCR_PACKAGE_VERSION}`;
const OCR_STAGING_CACHE = `civil-ocr-staging-${OCR_PACKAGE_VERSION}`;
const OCR_UPSTREAM = "https://raw.githubusercontent.com/givia/ParisaOCR/f5a8ea1e134b4ca9a964e1298e87339a92df77aa/";
const OCR_ASSET_MANIFEST = {
  "vendor/ort/ort.wasm.min.mjs": { size: 53725, sha: "6d998c3993e70d1abaf0f4499084807506644a77" },
  "vendor/ort/ort-wasm-simd-threaded.mjs": { size: 24738, sha: "f176af635ae26c4d5ebf62a84aff3dd9fda5174c" },
  "vendor/ort/ort-wasm-simd-threaded.wasm": { size: 14848852, sha: "8b883986f9ac577c67639c48d31f580594819789" },
  "models/recognizer.json": { size: 1222, sha: "443e0d62c0e9c36ad0ed9abb9e4b9e81988fe56c" },
  "models/parisaocr-fa-0.2.onnx": { size: 6125748, sha: "8f88a3f05a08e4aa3395a7e95c82091d8eac6534" },
  "models/ppocrv6-det-small.onnx": { size: 9929594, sha: "b7f8a245ee467eb5f3e8ad114d2a94a474230083" },
};
const OCR_ASSETS = new Set(Object.keys(OCR_ASSET_MANIFEST));

async function makeVerifiedOcrResponse(response, assetPath) {
  const expected = OCR_ASSET_MANIFEST[assetPath];
  if (!expected || !response.ok || response.type === "opaque") {
    throw new Error("دریافت فایل OCR معتبر نبود: " + assetPath);
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== expected.size) {
    throw new Error("اندازهٔ فایل OCR با نسخهٔ قفل‌شده سازگار نیست: " + assetPath);
  }
  const prefix = new TextEncoder().encode("blob " + bytes.byteLength + "\0");
  const payload = new Uint8Array(prefix.byteLength + bytes.byteLength);
  payload.set(prefix);
  payload.set(new Uint8Array(bytes), prefix.byteLength);
  const digest = await crypto.subtle.digest("SHA-1", payload);
  const actualSha = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
  if (actualSha !== expected.sha) {
    throw new Error("سلامت فایل OCR تأیید نشد: " + assetPath);
  }
  const headers = new Headers(response.headers);
  headers.delete("content-encoding");
  headers.set("Content-Length", String(expected.size));
  if (assetPath.endsWith(".mjs")) headers.set("Content-Type", "text/javascript; charset=utf-8");
  else if (assetPath.endsWith(".wasm")) headers.set("Content-Type", "application/wasm");
  else if (assetPath.endsWith(".json")) headers.set("Content-Type", "application/json; charset=utf-8");
  else if (assetPath.endsWith(".onnx")) headers.set("Content-Type", "application/octet-stream");
  headers.set("X-Civil-OCR-Blob-SHA1", expected.sha);
  return new Response(bytes, { status: 200, headers });
}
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
    await Promise.all(keys.filter(key =>
      key.startsWith("civil-shell-") && key !== CACHE_NAME
    ).map(key => caches.delete(key)));
    // Keep previous verified OCR packages until the replacement is fully staged and promoted.
    await Promise.all(keys.filter(key =>
      key.startsWith("civil-ocr-staging-") && key !== OCR_STAGING_CACHE
    ).map(key => caches.delete(key)));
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
      // Reuse a byte-identical asset from a previous verified package while an
      // updated package is being staged. The SHA check prevents cross-version mixing.
      const fallback = await findVerifiedOcrAsset(assetPath, OCR_ASSET_CACHE);
      if (fallback) {
        try { await cache.put(request, fallback.clone()); } catch { /* best effort */ }
        return fallback;
      }
      try {
        const response = await fetch(new URL(assetPath, OCR_UPSTREAM), {
          mode: "cors",
          credentials: "omit",
        });
        const localResponse = await makeVerifiedOcrResponse(response, assetPath);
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


const OCR_ASSET_PATHS = [...OCR_ASSETS];

async function findVerifiedOcrAsset(assetPath, excludedCacheName) {
  const expectedSha = OCR_ASSET_MANIFEST[assetPath]?.sha;
  if (!expectedSha) return null;
  const request = new Request(new URL("/__ocr_asset__/" + assetPath, self.location.origin));
  const names = await caches.keys();
  for (const name of names) {
    if (name === excludedCacheName
      || (!name.startsWith("civil-ocr-assets-") && !name.startsWith("civil-ocr-staging-"))) continue;
    const candidateCache = await caches.open(name);
    const candidate = await candidateCache.match(request);
    if (candidate?.headers.get("X-Civil-OCR-Blob-SHA1") === expectedSha) return candidate;
    if (candidate) await candidateCache.delete(request);
  }
  return null;
}

async function getOcrCacheStatus(cache, cacheName) {
  const cached = [];
  const missing = [];
  for (const assetPath of OCR_ASSET_PATHS) {
    const request = new Request(new URL("/__ocr_asset__/" + assetPath, self.location.origin));
    let response = await cache.match(request);
    if (response?.headers.get("X-Civil-OCR-Blob-SHA1") !== OCR_ASSET_MANIFEST[assetPath].sha) {
      if (response) await cache.delete(request);
      response = await findVerifiedOcrAsset(assetPath, cacheName);
      if (response) {
        // Copy only after matching the exact SHA pinned by this service worker.
        await cache.put(request, response.clone());
        response = await cache.match(request);
      }
    }
    if (response?.headers.get("X-Civil-OCR-Blob-SHA1") === OCR_ASSET_MANIFEST[assetPath].sha) {
      cached.push(assetPath);
    } else {
      missing.push(assetPath);
    }
  }
  return { ready: missing.length === 0, cached, missing, packageVersion: OCR_PACKAGE_VERSION };
}

async function downloadOcrAssets(port, requestId) {
  const activeCache = await caches.open(OCR_ASSET_CACHE);
  const activeStatus = await getOcrCacheStatus(activeCache, OCR_ASSET_CACHE);
  if (activeStatus.ready) return activeStatus;

  // Download and verify the complete package in an isolated staging cache.
  // The currently active package remains untouched until staging is complete.
  const stagingCache = await caches.open(OCR_STAGING_CACHE);
  const stagedStatus = await getOcrCacheStatus(stagingCache, OCR_STAGING_CACHE);
  let completed = stagedStatus.cached.length;
  const total = OCR_ASSET_PATHS.length;
  for (const assetPath of stagedStatus.missing) {
    const response = await fetch(new URL(assetPath, OCR_UPSTREAM), {
      mode: "cors", credentials: "omit", cache: "no-cache",
    });
    const verified = await makeVerifiedOcrResponse(response, assetPath);
    const cacheRequest = new Request(new URL("/__ocr_asset__/" + assetPath, self.location.origin));
    await stagingCache.put(cacheRequest, verified);
    completed += 1;
    port.postMessage({
      type: "progress", requestId, completed, total, asset: assetPath,
      packageVersion: OCR_PACKAGE_VERSION,
    });
  }
  const verifiedStage = await getOcrCacheStatus(stagingCache, OCR_STAGING_CACHE);
  if (!verifiedStage.ready) {
    throw new Error("بستهٔ جدید OCR در مرحلهٔ آماده‌سازی کامل یا معتبر نیست؛ نسخهٔ قبلی حفظ شد.");
  }

  // Promote only verified bytes. A failed copy leaves the old package intact;
  // the next attempt revalidates and resumes from staging.
  for (const assetPath of OCR_ASSET_PATHS) {
    const request = new Request(new URL("/__ocr_asset__/" + assetPath, self.location.origin));
    const response = await stagingCache.match(request);
    if (!response || response.headers.get("X-Civil-OCR-Blob-SHA1") !== OCR_ASSET_MANIFEST[assetPath].sha) {
      throw new Error("اعتبار یکی از فایل‌های مرحلهٔ انتشار OCR از بین رفت؛ نسخهٔ قبلی حفظ شد.");
    }
    await activeCache.put(request, response);
  }
  const promoted = await getOcrCacheStatus(activeCache, OCR_ASSET_CACHE);
  if (!promoted.ready) {
    throw new Error("انتشار بستهٔ OCR کامل نشد؛ نسخهٔ قبلی تا تکمیل انتشار نگهداری می‌شود.");
  }

  await caches.delete(OCR_STAGING_CACHE);
  const cacheNames = await caches.keys();
  await Promise.all(cacheNames.filter(name =>
    name.startsWith("civil-ocr-assets-") && name !== OCR_ASSET_CACHE
  ).map(name => caches.delete(name)));
  return promoted;
}

self.addEventListener("message", event => {
  const message = event.data;
  const port = event.ports && event.ports[0];
  if (!message || !port || typeof message.requestId !== "string") return;
  if (message.type !== "CIVIL_OCR_GET_STATUS" && message.type !== "CIVIL_OCR_PRECACHE") return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(OCR_ASSET_CACHE);
      const status = message.type === "CIVIL_OCR_PRECACHE"
        ? await downloadOcrAssets(port, message.requestId)
        : await getOcrCacheStatus(cache, OCR_ASSET_CACHE);
      port.postMessage({ type: message.type === "CIVIL_OCR_PRECACHE" ? "complete" : "status", requestId: message.requestId, ...status });
    } catch (error) {
      port.postMessage({
        type: "error",
        requestId: message.requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  })());
});
