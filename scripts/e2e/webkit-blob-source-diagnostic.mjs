import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "playwright";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4174";
const browser = await webkit.launch({ headless: true });
const persistentProfile = await mkdtemp(join(tmpdir(), "civil-webkit-persistent-"));
const allResults = [];

async function diagnoseContext(context, contextMode) {
  const page = await context.newPage();
  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    const results = await page.evaluate(async () => {
      const sourceBytes = new TextEncoder().encode("%PDF-1.4\\n% input workspace browser test\\n");
      const file = new File([sourceBytes], "fixture.pdf", {
        type: "application/pdf",
        lastModified: 1_765_900_000_000,
      });
      const blob = new Blob([sourceBytes], { type: "application/pdf" });
      let opfsStatus;
      try {
        const root = await navigator.storage.getDirectory();
        const probeName = "civil-opfs-session-probe";
        const probe = await root.getDirectoryHandle(probeName, { create: true });
        await probe.getFileHandle("probe.bin", { create: true });
        await probe.removeEntry("probe.bin");
        await root.removeEntry(probeName);
        opfsStatus = "available";
      } catch (error) {
        opfsStatus = {
          errorName: error?.name ?? "Error",
          errorMessage: error?.message ?? String(error),
        };
      }

      let persistenceStatus = null;
      try {
        persistenceStatus = typeof navigator.storage.persisted === "function"
          ? await navigator.storage.persisted()
          : "unsupported";
      } catch (error) {
        persistenceStatus = { errorName: error?.name ?? "Error", message: error?.message ?? String(error) };
      }

      const cases = [
        { name: "legacy-file", data: file, expectedBytes: sourceBytes.byteLength },
        { name: "legacy-blob", data: blob, expectedBytes: sourceBytes.byteLength },
        { name: "arraybuffer", data: sourceBytes.buffer.slice(0), expectedBytes: sourceBytes.byteLength },
        { name: "uint8array", data: sourceBytes.slice(), expectedBytes: sourceBytes.byteLength },
      ];
      // Match the application fallback: all asynchronous conversion happens
      // before opening the IndexedDB transaction.
      const bytes = await file.arrayBuffer();
      const envelope = {
        id: "arraybuffer-envelope",
        bytes,
        fileName: file.name,
        mimeType: file.type,
        lastModified: file.lastModified,
      };
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("civil-webkit-blob-source-diagnostic", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("assets", { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      async function writeAndRead(id, data) {
        const writeResult = await new Promise(resolve => {
          const tx = db.transaction("assets", "readwrite");
          const request = tx.objectStore("assets").put({ id, data });
          let requestError = null;
          request.onerror = () => {
            requestError = { name: request.error?.name, message: request.error?.message };
          };
          tx.oncomplete = () => resolve({ transaction: "complete", requestError });
          tx.onabort = () => resolve({
            transaction: "abort",
            requestError: requestError ?? { name: tx.error?.name, message: tx.error?.message },
          });
          tx.onerror = () => {};
        });
        let readback = null;
        if (writeResult.transaction === "complete") {
          readback = await new Promise(resolve => {
            const tx = db.transaction("assets", "readonly");
            const request = tx.objectStore("assets").get(id);
            request.onsuccess = async () => {
              const value = request.result?.data;
              let binary = null;
              if (value instanceof Blob) binary = await value.arrayBuffer();
              else if (value instanceof ArrayBuffer) binary = value;
              else if (ArrayBuffer.isView(value)) {
                binary = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
              } else if (value?.bytes instanceof ArrayBuffer) binary = value.bytes;
              const byteLength = binary?.byteLength ?? null;
              const actual = binary ? new Uint8Array(binary) : null;
              const contentMatches = Boolean(actual)
                && actual.length === sourceBytes.length
                && actual.every((byte, index) => byte === sourceBytes[index]);
              let reconstructed = value;
              if (value?.bytes instanceof ArrayBuffer) {
                reconstructed = new File([value.bytes], value.fileName, {
                  type: value.mimeType,
                  ...(typeof value.lastModified === "number" ? { lastModified: value.lastModified } : {}),
                });
              }
              readback = value;
              resolve({
                found: Boolean(request.result),
                constructor: value?.constructor?.name ?? null,
                byteLength,
                contentMatches,
                reconstructedConstructor: reconstructed?.constructor?.name ?? null,
                fileName: reconstructed?.name ?? value?.fileName ?? null,
                mimeType: reconstructed?.type ?? value?.mimeType ?? null,
                lastModified: reconstructed?.lastModified ?? value?.lastModified ?? null,
              });
            };
            request.onerror = () => resolve({ error: request.error?.message ?? "read failed" });
          });
        }
        return { ...writeResult, readback };
      }

      const results = [];
      for (const testCase of cases) {
        const result = await writeAndRead(testCase.name, testCase.data);
        results.push({
          name: testCase.name,
          inputConstructor: testCase.data.constructor?.name,
          expectedBytes: testCase.expectedBytes,
          ...result,
        });
      }
      const envelopeResult = await writeAndRead("arraybuffer-envelope", envelope);
      results.push({
        name: "arraybuffer-envelope",
        inputConstructor: "File -> ArrayBuffer record",
        expectedBytes: sourceBytes.byteLength,
        ...envelopeResult,
      });
      db.close();
      return { opfsStatus, persistenceStatus, results };
    });
    allResults.push({ contextMode, ...results });
  } finally {
    await page.close();
  }
}

try {
  const ephemeralContext = await browser.newContext();
  try {
    await diagnoseContext(ephemeralContext, "isolated-browser-context");
  } finally {
    await ephemeralContext.close();
  }

  const persistentContext = await webkit.launchPersistentContext(persistentProfile, { headless: true });
  try {
    await diagnoseContext(persistentContext, "persistent-profile-context");
  } finally {
    await persistentContext.close();
  }
  console.log("WEBKIT_BLOB_SOURCE_DIAGNOSTIC " + JSON.stringify(allResults));
} catch (error) {
  console.log("WEBKIT_BLOB_SOURCE_DIAGNOSTIC_ERROR " + JSON.stringify({
    name: error?.name ?? "Error",
    message: error?.message ?? String(error),
  }));
  process.exitCode = 1;
} finally {
  await browser.close();
  await rm(persistentProfile, { recursive: true, force: true });
}
