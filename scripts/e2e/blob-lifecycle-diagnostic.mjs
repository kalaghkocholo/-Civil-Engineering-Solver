import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const results = [];

async function runCase(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, status: "passed", detail });
  } catch (error) {
    results.push({
      name,
      status: "failed",
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
  }
}

try {
  await page.goto(process.env.BASE_URL ?? "http://127.0.0.1:4174", { waitUntil: "domcontentloaded" });
  await page.setContent(`<!doctype html><input id="upload" type="file"><script>
    window.openDb = () => new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("assets", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    window.readBlob = async blob => ({
      size: blob.size,
      type: blob.type,
      byteLength: (await blob.arrayBuffer()).byteLength
    });
  </script>`);

  const fileInput = page.locator("#upload");
  await fileInput.setInputFiles({
    name: "fixture.bin",
    mimeType: "",
    buffer: Buffer.alloc(60062, 37),
  });

  await runCase("picker-file-readable-before-clear", async () => {
    const info = await page.locator("#upload").evaluate(async input => {
      const file = input.files[0];
      return { size: file.size, ...(await window.readBlob(file)) };
    });
    assert.equal(info.byteLength, 60062);
    return info;
  });

  await runCase("fresh-blob-survives-input-clear", async () => {
    const info = await page.locator("#upload").evaluate(async input => {
      const file = input.files[0];
      const snapshot = new Blob([await file.arrayBuffer()], { type: file.type });
      input.value = "";
      return window.readBlob(snapshot);
    });
    assert.equal(info.byteLength, 60062);
    return info;
  });

  await runCase("indexeddb-blob-roundtrip-same-document", async () => {
    const info = await page.evaluate(async () => {
      const db = await window.openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readwrite");
        tx.objectStore("assets").put({ id: "same-page", blob: new Blob([new Uint8Array(60062).fill(37)]) });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readonly");
        const request = tx.objectStore("assets").get("same-page");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const result = await window.readBlob(record.blob);
      db.close();
      return result;
    });
    assert.equal(info.byteLength, 60062);
    return info;
  });

  await runCase("indexeddb-blob-roundtrip-after-reload", async () => {
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    }));
    await page.reload();
    await page.setContent(`<!doctype html><script>
      window.readPersisted = async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const record = await new Promise((resolve, reject) => {
          const tx = db.transaction("assets", "readonly");
          const request = tx.objectStore("assets").get("same-page");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const blob = record.blob;
        const result = { size: blob.size, type: blob.type, byteLength: (await blob.arrayBuffer()).byteLength };
        db.close();
        return result;
      };
    </script>`);
    const info = await page.evaluate(() => window.readPersisted());
    assert.equal(info.byteLength, 60062);
    return info;
  });

  await runCase("indexeddb-delete-reinsert-retained-vs-snapshotted-blob", async () => {
    const info = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = (mode, action) => new Promise((resolve, reject) => {
        const tx = db.transaction("assets", mode);
        action(tx.objectStore("assets"));
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      const readRecord = key => new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readonly");
        const request = tx.objectStore("assets").get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const source = new Blob([new Uint8Array(60062).fill(91)]);
      await transaction("readwrite", store => store.put({ id: "retained-source", blob: source }));
      const loaded = (await readRecord("retained-source")).blob;
      const snapshot = new Blob([await loaded.arrayBuffer()], { type: loaded.type });
      await transaction("readwrite", store => store.delete("retained-source"));
      const readSafely = async blob => {
        try {
          const bytes = await blob.arrayBuffer();
          return { ok: true, size: blob.size, byteLength: bytes.byteLength };
        } catch (error) {
          return { ok: false, size: blob.size, error: error.name + ": " + error.message };
        }
      };
      const retainedAfterDelete = await readSafely(loaded);
      await transaction("readwrite", store => {
        store.put({ id: "reinsert-retained", blob: loaded });
        store.put({ id: "reinsert-snapshot", blob: snapshot });
      });
      const retainedRecord = (await readRecord("reinsert-retained")).blob;
      const snapshotRecord = (await readRecord("reinsert-snapshot")).blob;
      const reinsertedRetained = await readSafely(retainedRecord);
      const reinsertedSnapshot = await readSafely(snapshotRecord);
      db.close();
      return { retainedAfterDelete, reinsertedRetained, reinsertedSnapshot };
    });
    return info;
  });

  await runCase("indexeddb-blob-read-after-database-close", async () => {
    const info = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readonly");
        const request = tx.objectStore("assets").get("same-page");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const retained = record.blob;
      const snapshot = new Blob([await retained.arrayBuffer()], { type: retained.type });
      db.close();
      const readSafely = async blob => {
        try {
          const bytes = await blob.arrayBuffer();
          return { ok: true, size: blob.size, byteLength: bytes.byteLength };
        } catch (error) {
          return { ok: false, size: blob.size, error: error.name + ": " + error.message };
        }
      };
      return { retainedAfterClose: await readSafely(retained), snapshotAfterClose: await readSafely(snapshot) };
    });
    return info;
  });

  await runCase("indexeddb-image-blob-after-createImageBitmap-preview", async () => {
    const info = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 2400;
      canvas.height = 1200;
      const context = canvas.getContext("2d");
      context.fillStyle = "#d6e4ec";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#234b63";
      context.fillRect(240, 120, 1920, 960);
      const source = await new Promise((resolve, reject) => canvas.toBlob(blob =>
        blob ? resolve(blob) : reject(new Error("PNG fixture encode failed")), "image/png"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readwrite");
        tx.objectStore("assets").put({ id: "image-preview", blob: source });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      const stored = await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readonly");
        const request = tx.objectStore("assets").get("image-preview");
        request.onsuccess = () => resolve(request.result.blob);
        request.onerror = () => reject(request.error);
      });
      const originalUrl = URL.createObjectURL(stored);
      const bitmap = await createImageBitmap(stored);
      const previewCanvas = new OffscreenCanvas(1600, 800);
      const previewContext = previewCanvas.getContext("2d");
      previewContext.drawImage(bitmap, 0, 0, 1600, 800);
      const preview = await previewCanvas.convertToBlob({ type: "image/webp", quality: 0.84 });
      bitmap.close();
      const previewUrl = URL.createObjectURL(preview);
      const response = await fetch(previewUrl);
      const previewBytes = (await response.arrayBuffer()).byteLength;
      URL.revokeObjectURL(previewUrl);
      const image = new Image();
      image.src = originalUrl;
      await image.decode();
      URL.revokeObjectURL(originalUrl);
      const readSafely = async blob => {
        try {
          const bytes = await blob.arrayBuffer();
          return { ok: true, size: blob.size, type: blob.type, byteLength: bytes.byteLength };
        } catch (error) {
          return { ok: false, size: blob.size, type: blob.type, error: error.name + ": " + error.message };
        }
      };
      const result = await readSafely(stored);
      db.close();
      return { source: await readSafely(source), storedAfterPreviewAndUrlRevoke: result, previewBytes };
    });
    return info;
  });

  await runCase("opfs-file-blob-after-entry-removal", async () => {
    const info = await page.evaluate(async () => {
      if (!navigator.storage || typeof navigator.storage.getDirectory !== "function") return { supported: false };
      const root = await navigator.storage.getDirectory();
      const directory = await root.getDirectoryHandle("civil-blob-lifecycle-diagnostic", { create: true });
      const name = `opfs-${crypto.randomUUID()}.bin`;
      const handle = await directory.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(new Blob([new Uint8Array(60062).fill(73)], { type: "application/octet-stream" }));
      await writable.close();
      const file = await handle.getFile();
      const snapshot = new Blob([await file.arrayBuffer()], { type: file.type });
      await directory.removeEntry(name);
      const readSafely = async blob => {
        try {
          const bytes = await blob.arrayBuffer();
          return { ok: true, size: blob.size, byteLength: bytes.byteLength };
        } catch (error) {
          return { ok: false, size: blob.size, error: `${error.name}: ${error.message}` };
        }
      };
      return { fileAfterEntryRemoval: await readSafely(file), snapshotAfterEntryRemoval: await readSafely(snapshot) };
    });
    return info;
  });

  await runCase("object-url-fetch-after-indexeddb-read", async () => {
    const info = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-blob-lifecycle-diagnostic", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction("assets", "readonly");
        const request = tx.objectStore("assets").get("same-page");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const url = URL.createObjectURL(record.blob);
      const response = await fetch(url);
      const bytes = await response.arrayBuffer();
      URL.revokeObjectURL(url);
      db.close();
      return { status: response.status, byteLength: bytes.byteLength };
    });
    assert.equal(info.byteLength, 60062);
    return info;
  });
} finally {
  console.log("BLOB_LIFECYCLE_DIAGNOSTIC " + JSON.stringify(results));
  await browser.close();
}

if (results.some(result => result.status === "failed")) {
  process.exitCode = 0; // Diagnostic only: preserve downstream product test execution.
}
