import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:4174";
const selected = process.env.PLAYWRIGHT_BROWSER ?? "both";
const engines = selected === "both" ? ["chromium", "webkit"] : [selected];
const results = [];

for (const engine of engines) {
  const browserType = engine === "webkit" ? webkit : chromium;
  let browser;
  let context;
  let userDataDir;
  if (engine === "webkit") {
    const fs = await import("node:fs/promises");
    const os = await import("node:os");
    const path = await import("node:path");
    userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "civil-idb-diagnostic-"));
    context = await webkit.launchPersistentContext(userDataDir, {
      headless: true,
      viewport: { width: 1280, height: 900 }
    });
  } else {
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  }

  try {
    const page = await context.newPage();
    const response = await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 90000 });
    assert.equal(response?.status(), 200, `${engine}: preview must return HTTP 200`);

    await page.locator("body").evaluate(body => {
      const input = document.createElement("input");
      input.type = "file";
      input.id = "civil-picker-file-diagnostic";
      input.hidden = true;
      input.multiple = true;
      body.append(input);
    });
    await page.locator("#civil-picker-file-diagnostic").setInputFiles([
      {
        name: "مسئله-آزمایش.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.7\\nCivil picker File roundtrip\\n%%EOF")
      },
      {
        name: "نقشه-سازه.png",
        mimeType: "image/png",
        buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
      },
      {
        name: "یادداشت-آزمایش.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Civil repeated File persistence diagnostic")
      }
    ]);

    const report = await page.evaluate(async () => {
      const prefix = `civil-idb-diagnostic-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const stages = [];
      const timeoutMs = 5000;

      const bounded = async (label, operation) => {
        const startedAt = performance.now();
        let timer;
        try {
          const value = await Promise.race([
            operation(),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
            })
          ]);
          stages.push({ label, status: "passed", durationMs: Math.round(performance.now() - startedAt), detail: value ?? null });
          return value;
        } catch (error) {
          stages.push({ label, status: "failed", durationMs: Math.round(performance.now() - startedAt), error: String(error) });
          throw error;
        } finally {
          clearTimeout(timer);
        }
      };

      const openDb = (name) => bounded("open", () => new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("records", { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("open request error"));
        request.onblocked = () => reject(new Error("open request blocked"));
      }));

      const runTransaction = (db, label, mode, enqueue) => bounded(label, () => new Promise((resolve, reject) => {
        let requestResult;
        let requestError;
        let transaction;
        try {
          transaction = db.transaction("records", mode);
          enqueue(transaction.objectStore("records"), value => { requestResult = value; }, error => { requestError = error; });
        } catch (error) {
          reject(error);
          return;
        }
        transaction.oncomplete = () => resolve({ requestResult: requestResult ?? null });
        transaction.onerror = () => reject(transaction.error ?? requestError ?? new Error("transaction error"));
        transaction.onabort = () => reject(transaction.error ?? requestError ?? new Error("transaction aborted"));
      }));

      const db = await openDb(prefix);
      try {
        await runTransaction(db, "scalar-put-transaction", "readwrite", (store, setResult) => {
          const request = store.put({ id: "scalar", value: "indexeddb-ok" });
          request.onsuccess = () => setResult(request.result);
          request.onerror = () => setResult(`request-error:${request.error?.name}`);
        });
        const scalarRead = await runTransaction(db, "scalar-get-transaction", "readonly", (store, setResult) => {
          const request = store.get("scalar");
          request.onsuccess = () => setResult(request.result?.value ?? null);
          request.onerror = () => setResult(`request-error:${request.error?.name}`);
        });
        if (scalarRead.requestResult !== "indexeddb-ok") throw new Error("scalar value did not round-trip");
        await runTransaction(db, "blob-put-transaction", "readwrite", (store, setResult) => {
          const blob = new Blob(["civil-idb-blob-roundtrip"], { type: "application/pdf" });
          const request = store.put({ id: "blob", blob });
          request.onsuccess = () => setResult(request.result);
          request.onerror = () => setResult(`request-error:${request.error?.name}`);
        });
        const blobRead = await runTransaction(db, "blob-get-transaction", "readonly", (store, setResult) => {
          const request = store.get("blob");
          request.onsuccess = () => setResult({
            size: request.result?.blob?.size ?? null,
            type: request.result?.blob?.type ?? null
          });
          request.onerror = () => setResult(`request-error:${request.error?.name}`);
        });
        if (blobRead.requestResult?.size !== 24 || blobRead.requestResult?.type !== "application/pdf") throw new Error("Blob metadata did not round-trip");

        const fileFixtures = [
          { id: "file-text", file: new File(["civil-idb-file-roundtrip"], "source.txt", { type: "text/plain" }) },
          { id: "file-image", file: new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])], "source.png", { type: "image/png" }) }
        ];
        for (const fixture of fileFixtures) {
          let directFileStored = false;
          try {
            await runTransaction(db, `${fixture.id}-direct-file-put-transaction`, "readwrite", (store, setResult) => {
              const request = store.put({ id: fixture.id, blob: fixture.file });
              request.onsuccess = () => setResult(request.result);
              request.onerror = () => setResult(`request-error:${request.error?.name}`);
            });
            directFileStored = true;
            const directRead = await runTransaction(db, `${fixture.id}-direct-file-get-transaction`, "readonly", (store, setResult) => {
              const request = store.get(fixture.id);
              request.onsuccess = () => setResult({
                tag: Object.prototype.toString.call(request.result?.blob),
                isFile: request.result?.blob instanceof File,
                size: request.result?.blob?.size ?? null,
                type: request.result?.blob?.type ?? null,
                name: request.result?.blob?.name ?? null,
                text: request.result?.blob?.text ? "text-readable" : "text-unavailable"
              });
              request.onerror = () => setResult(`request-error:${request.error?.name}`);
            });
            if (directRead.requestResult?.size !== fixture.file.size || directRead.requestResult?.type !== fixture.file.type) {
              throw new Error(`${fixture.id}: direct File metadata did not round-trip`);
            }
          } catch (error) {
            stages.push({ label: `${fixture.id}-direct-file-summary`, status: "failed", error: String(error) });
          }
          const normalizedBlob = new Blob([fixture.file], { type: fixture.file.type });
          await runTransaction(db, `${fixture.id}-normalized-blob-put-transaction`, "readwrite", (store, setResult) => {
            const request = store.put({ id: `${fixture.id}-normalized`, blob: normalizedBlob });
            request.onsuccess = () => setResult(request.result);
            request.onerror = () => setResult(`request-error:${request.error?.name}`);
          }).then(() => {
            stages.push({ label: `${fixture.id}-normalized-blob-summary`, status: "passed", detail: {
              directFileStored,
              sourceTag: Object.prototype.toString.call(fixture.file),
              normalizedTag: Object.prototype.toString.call(normalizedBlob),
              size: normalizedBlob.size,
              type: normalizedBlob.type
            } });
          }).catch(error => {
            stages.push({ label: `${fixture.id}-normalized-blob-summary`, status: "failed", error: String(error) });
          });
        }
        const pickerFile = document.querySelector("#civil-picker-file-diagnostic")?.files?.[0];
        if (!(pickerFile instanceof File)) throw new Error("Native file-input selection did not produce a File");
        let pickerDirectFileStored = false;
        let pickerDirectFileError = null;
        try {
          await runTransaction(db, "picker-file-direct-put-transaction", "readwrite", (store, setResult) => {
            const request = store.put({ id: "picker-file-direct", blob: pickerFile });
            request.onsuccess = () => setResult(request.result);
            request.onerror = () => setResult(`request-error:${request.error?.name}`);
          });
          pickerDirectFileStored = true;
        } catch (error) {
          pickerDirectFileError = String(error);
        }
        const pickerNormalizedBlob = new Blob([pickerFile], { type: pickerFile.type });
        await runTransaction(db, "picker-file-normalized-blob-put-transaction", "readwrite", (store, setResult) => {
          const request = store.put({ id: "picker-file-normalized", blob: pickerNormalizedBlob });
          request.onsuccess = () => setResult(request.result);
          request.onerror = () => setResult(`request-error:${request.error?.name}`);
        });
        const pickerNormalizedRead = await runTransaction(db, "picker-file-normalized-blob-get-transaction", "readonly", (store, setResult) => {
          const request = store.get("picker-file-normalized");
          request.onsuccess = () => setResult({
            size: request.result?.blob?.size ?? null,
            type: request.result?.blob?.type ?? null
          });
          request.onerror = () => setResult(`request-error:${request.error?.name}`);
        });
        const pickerBytes = new Uint8Array(await pickerFile.arrayBuffer());
        const normalizedBytes = new Uint8Array(await pickerNormalizedBlob.arrayBuffer());
        if (pickerNormalizedRead.requestResult?.size !== pickerFile.size
          || pickerNormalizedRead.requestResult?.type !== pickerFile.type
          || pickerBytes.length !== normalizedBytes.length
          || pickerBytes.some((byte, index) => byte !== normalizedBytes[index])) {
          throw new Error("Picker File normalization did not preserve original bytes, size, and MIME type");
        }
        stages.push({
          label: "picker-file-normalization-preserves-bytes-and-metadata",
          status: "passed",
          detail: {
            directFileStored: pickerDirectFileStored,
            directFileError: pickerDirectFileError,
            sourceConstructor: pickerFile.constructor?.name ?? null,
            normalizedConstructor: pickerNormalizedBlob.constructor?.name ?? null,
            fileName: pickerFile.name,
            size: pickerFile.size,
            type: pickerFile.type,
            bytesPreserved: true
          }
        });

        const pickerFiles = Array.from(document.querySelector("#civil-picker-file-diagnostic").files ?? []);
        const persistFileBatch = (label, keySuffix) => bounded(label, () => new Promise((resolve, reject) => {
          const tx = db.transaction("records", "readwrite");
          const store = tx.objectStore("records");
          const requestErrors = [];
          for (let index = 0; index < pickerFiles.length; index += 1) {
            const file = pickerFiles[index];
            const request = store.put({ id: `picker-batch-${keySuffix}-${index}`, blob: file, fileName: file.name, mimeType: file.type });
            request.onerror = () => requestErrors.push({ name: file.name, error: request.error?.name ?? "unknown" });
          }
          tx.oncomplete = () => resolve({ fileCount: pickerFiles.length, requestErrors });
          tx.onerror = () => reject(tx.error ?? new Error(JSON.stringify(requestErrors)));
          tx.onabort = () => reject(tx.error ?? new Error(`batch aborted: ${JSON.stringify(requestErrors)}`));
        }));
        await persistFileBatch("picker-file-first-multi-asset-transaction", "first");
        try {
          const repeated = await persistFileBatch("picker-file-repeat-multi-asset-transaction", "repeat");
          stages.push({
            label: "picker-file-repeated-write-summary",
            status: "passed",
            detail: { fileCount: repeated.fileCount, requestErrors: repeated.requestErrors, sameFileObjectsReused: true }
          });
        } catch (error) {
          stages.push({
            label: "picker-file-repeated-write-summary",
            status: "failed",
            error: String(error),
            detail: { fileCount: pickerFiles.length, sameFileObjectsReused: true }
          });
        }

        await bounded("multi-request-atomic-transaction", () => new Promise((resolve, reject) => {
          const tx = db.transaction("records", "readwrite");
          const store = tx.objectStore("records");
          const first = store.put({ id: "atomic-a", value: 1 });
          const second = store.put({ id: "atomic-b", value: 2, blob: new Blob(["two"]) });
          const requestErrors = [];
          first.onerror = () => requestErrors.push(first.error?.name ?? "first-error");
          second.onerror = () => requestErrors.push(second.error?.name ?? "second-error");
          tx.oncomplete = () => resolve({ requestErrors });
          tx.onerror = () => reject(tx.error ?? new Error(requestErrors.join(",")));
          tx.onabort = () => reject(tx.error ?? new Error(`atomic transaction aborted: ${requestErrors.join(",")}`));
        }));
        await bounded("connection-close", async () => {
          db.close();
          return "closed";
        });
      } finally {
        db.close();
      }

      return { origin: location.origin, databaseName: prefix, stages };
    }, { timeout: 45000 });

    const failed = report.stages.filter(stage => stage.status !== "passed");
    results.push({ engine, report });
    if (failed.length) throw new Error(`${engine} IndexedDB diagnostic failed: ${JSON.stringify(failed)}`);
  } catch (error) {
    results.push({ engine, error: String(error) });
    throw error;
  } finally {
    await context.close();
    if (browser) await browser.close();
    if (userDataDir) {
      const fs = await import("node:fs/promises");
      await fs.rm(userDataDir, { recursive: true, force: true });
    }
  }
}

await import("node:fs/promises").then(fs => fs.writeFile(
  "indexeddb-engine-diagnostic.json",
  JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)
));
console.log(JSON.stringify(results, null, 2));
