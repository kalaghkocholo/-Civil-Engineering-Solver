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
      const sequentialFirst = document.createElement("input");
      sequentialFirst.type = "file";
      sequentialFirst.id = "civil-sequential-first";
      sequentialFirst.hidden = true;
      body.append(sequentialFirst);
      const sequentialSecond = document.createElement("input");
      sequentialSecond.type = "file";
      sequentialSecond.id = "civil-sequential-second";
      sequentialSecond.hidden = true;
      body.append(sequentialSecond);
    });
    // Mimic Civil's two distinct file inputs and a later reuse of the first input.
    await page.locator("#civil-sequential-first").setInputFiles({
      name: "sequence-source.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\\nCivil sequential picker diagnostic\\n%%EOF")
    });
    await page.locator("#civil-sequential-first").evaluate(input => {
      window.__civilSequentialFiles = { pdf: input.files[0] };
      input.value = "";
    });
    const sequentialPngDataUrl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 32;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create sequential PNG fixture");
      context.fillStyle = "#d6e4ec";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#234b63";
      context.fillRect(8, 8, 48, 16);
      return canvas.toDataURL("image/png");
    });
    await page.locator("#civil-sequential-second").setInputFiles({
      name: "sequence-image.png",
      mimeType: "image/png",
      buffer: Buffer.from(sequentialPngDataUrl.split(",")[1], "base64")
    });
    await page.locator("#civil-sequential-second").evaluate(input => {
      window.__civilSequentialFiles.image = input.files[0];
      input.value = "";
    });
    await page.locator("#civil-sequential-first").setInputFiles({
      name: "sequence-later.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("A later file selected through the first input")
    });
    await page.locator("#civil-sequential-first").evaluate(input => {
      window.__civilSequentialFiles.text = input.files[0];
      input.value = "";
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

        // Reproduce Civil's actual two-store persistence topology and operation order.
        // Capture the File objects first, then clear the input exactly as InputWorkspace.addFiles does.
        const fileInput = document.querySelector("#civil-picker-file-diagnostic");
        const civilFiles = Array.from(fileInput.files ?? []);
        fileInput.value = "";
        if (fileInput.files?.length !== 0 || civilFiles.length !== 3) {
          throw new Error("Civil-style file capture/clear behavior did not match expectations");
        }
        stages.push({
          label: "civil-style-capture-then-clear-file-input",
          status: "passed",
          detail: { capturedFileCount: civilFiles.length, inputCleared: fileInput.files.length === 0 }
        });

        const civilDbName = `${prefix}-civil-shaped`;
        const civilDb = await bounded("civil-shaped-open", () => new Promise((resolve, reject) => {
          const request = indexedDB.open(civilDbName, 1);
          request.onupgradeneeded = () => {
            const db = request.result;
            db.createObjectStore("workspaces", { keyPath: "metadata.id" });
            const assets = db.createObjectStore("assets", { keyPath: "id" });
            assets.createIndex("workspaceId", "workspaceId", { unique: false });
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error ?? new Error("civil-shaped open failed"));
          request.onblocked = () => reject(new Error("civil-shaped open blocked"));
        }));

        const workspaceId = "civil-diagnostic-workspace";
        const civilAssets = civilFiles.map((file, index) => ({
          id: `civil-asset-${index}`,
          fileName: file.name || "untitled",
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size
        }));
        const civilBlobs = new Map(civilFiles.map((file, index) => [civilAssets[index].id, file]));
        const saveCivilStyleSnapshot = (label, revisionNumber, blobSource = civilBlobs) => bounded(label, () => new Promise((resolve, reject) => {
          const document = {
            metadata: { id: workspaceId, updatedAt: new Date().toISOString() },
            revision: { id: `revision-${revisionNumber}`, number: revisionNumber },
            items: [{ id: `text-${revisionNumber}`, kind: "text", text: `revision ${revisionNumber}` }],
            assets: civilAssets
          };
          let saveError = null;
          let transaction;
          try {
            transaction = civilDb.transaction(["workspaces", "assets"], "readwrite");
            const workspaceStore = transaction.objectStore("workspaces");
            const assetStore = transaction.objectStore("assets");
            const existingRequest = workspaceStore.get(workspaceId);
            existingRequest.onsuccess = () => {
              try {
                workspaceStore.put(document);
                const keep = new Set(document.assets.map(asset => asset.id));
                const cursorRequest = assetStore.index("workspaceId")
                  .openCursor(IDBKeyRange.only(workspaceId));
                cursorRequest.onsuccess = () => {
                  const cursor = cursorRequest.result;
                  if (!cursor) return;
                  const stored = cursor.value;
                  if (!keep.has(stored.id)) cursor.delete();
                  cursor.continue();
                };
                for (const asset of document.assets) {
                  const blob = blobSource.get(asset.id);
                  if (blob) {
                    assetStore.put({
                      id: asset.id,
                      workspaceId,
                      fileName: asset.fileName,
                      mimeType: asset.mimeType,
                      blob
                    });
                  }
                }
              } catch (error) {
                saveError = error instanceof Error ? error : new Error(String(error));
                transaction.abort();
              }
            };
            existingRequest.onerror = () => {
              saveError = existingRequest.error ?? new Error("workspace get failed");
              transaction.abort();
            };
          } catch (error) {
            reject(error);
            return;
          }
          transaction.oncomplete = () => resolve({ fileCount: civilAssets.length, revisionNumber });
          transaction.onabort = () => reject(saveError ?? transaction.error ?? new Error("civil-style transaction aborted"));
          transaction.onerror = () => {};
        }));

        await saveCivilStyleSnapshot("civil-shaped-first-save-two-stores-cursor-and-files", 1);
        await saveCivilStyleSnapshot("civil-shaped-second-save-reuses-same-files", 2);
        const civilReadback = await bounded("civil-shaped-readback", () => new Promise((resolve, reject) => {
          const tx = civilDb.transaction(["workspaces", "assets"], "readonly");
          const workspaceRequest = tx.objectStore("workspaces").get(workspaceId);
          const assetRequest = tx.objectStore("assets").index("workspaceId").getAll(IDBKeyRange.only(workspaceId));
          let workspace;
          let assets;
          workspaceRequest.onsuccess = () => { workspace = workspaceRequest.result; };
          assetRequest.onsuccess = () => { assets = assetRequest.result; };
          tx.oncomplete = () => resolve({
            revisionNumber: workspace?.revision?.number ?? null,
            assetCount: assets?.length ?? 0,
            fileNames: (assets ?? []).map(asset => asset.fileName),
            sizes: (assets ?? []).map(asset => asset.blob?.size ?? null)
          });
          tx.onerror = () => reject(tx.error ?? new Error("civil-shaped readback failed"));
          tx.onabort = () => reject(tx.error ?? new Error("civil-shaped readback aborted"));
        }));
        if (civilReadback.revisionNumber !== 2 || civilReadback.assetCount !== 3
          || civilReadback.sizes.some((size, index) => size !== civilFiles[index].size)) {
          throw new Error(`Civil-shaped storage readback mismatch: ${JSON.stringify(civilReadback)}`);
        }
        stages.push({
          label: "civil-shaped-second-save-readback-summary",
          status: "passed",
          detail: civilReadback
        });
        const reloadedAssetBlobs = await bounded("civil-shaped-read-assets-for-next-edit", () => new Promise((resolve, reject) => {
          const tx = civilDb.transaction("assets", "readonly");
          const request = tx.objectStore("assets").index("workspaceId").getAll(IDBKeyRange.only(workspaceId));
          request.onsuccess = () => resolve(new Map((request.result ?? []).map(record => [record.id, record.blob])));
          request.onerror = () => reject(request.error ?? new Error("could not reload persisted asset Blobs"));
        }));
        const reloadedKinds = Array.from(reloadedAssetBlobs.values()).map(blob => ({
          constructor: blob?.constructor?.name ?? null,
          tag: Object.prototype.toString.call(blob),
          isBlob: blob instanceof Blob,
          size: blob?.size ?? null,
          type: blob?.type ?? null
        }));
        // Mirror the mounted editor's exact image-preview lifecycle after IDB
        // reload: create original object URLs, decode the original image,
        // render a downsampled WebP preview, create its URL, then revoke both
        // URL sets before the next metadata edit triggers another save.
        const reloadedOriginalUrls = Array.from(reloadedAssetBlobs.values(), blob => URL.createObjectURL(blob));
        const reloadedPreviewUrls = [];
        const previewStages = [];
        for (const [assetId, source] of reloadedAssetBlobs) {
          if (!source?.type?.startsWith("image/")) continue;
          const bitmap = await bounded(`reloaded-image-preview-decode-${assetId}`, () => createImageBitmap(source));
          try {
            const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
            const width = Math.max(1, Math.round(bitmap.width * scale));
            const height = Math.max(1, Math.round(bitmap.height * scale));
            let preview = source;
            if (width !== bitmap.width || height !== bitmap.height) {
              if (typeof OffscreenCanvas !== "undefined") {
                const canvas = new OffscreenCanvas(width, height);
                const context = canvas.getContext("2d");
                if (!context) throw new Error("Could not create diagnostic OffscreenCanvas context");
                context.drawImage(bitmap, 0, 0, width, height);
                preview = await canvas.convertToBlob({ type: "image/webp", quality: 0.84 });
              } else {
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext("2d");
                if (!context) throw new Error("Could not create diagnostic canvas context");
                context.drawImage(bitmap, 0, 0, width, height);
                preview = await new Promise((resolve, reject) => canvas.toBlob(
                  value => value ? resolve(value) : reject(new Error("Could not encode diagnostic WebP preview")),
                  "image/webp",
                  0.84
                ));
              }
            }
            reloadedPreviewUrls.push(URL.createObjectURL(preview));
            previewStages.push({
              assetId,
              sourceConstructor: source.constructor?.name ?? null,
              sourceSize: source.size,
              previewSize: preview.size,
              width,
              height
            });
          } finally {
            bitmap.close();
          }
        }
        for (const url of reloadedOriginalUrls) URL.revokeObjectURL(url);
        for (const url of reloadedPreviewUrls) URL.revokeObjectURL(url);
        stages.push({
          label: "civil-shaped-reloaded-file-editor-preview-lifecycle",
          status: "passed",
          detail: { previewStages, revokedOriginalUrls: reloadedOriginalUrls.length, revokedPreviewUrls: reloadedPreviewUrls.length }
        });
        await saveCivilStyleSnapshot("civil-shaped-third-save-reuses-idb-reloaded-files-after-preview-lifecycle", 3, reloadedAssetBlobs);
        const reloadedReadback = await bounded("civil-shaped-reloaded-files-readback", () => new Promise((resolve, reject) => {
          const tx = civilDb.transaction(["workspaces", "assets"], "readonly");
          const workspaceRequest = tx.objectStore("workspaces").get(workspaceId);
          const assetRequest = tx.objectStore("assets").index("workspaceId").getAll(IDBKeyRange.only(workspaceId));
          let workspace;
          let assets;
          workspaceRequest.onsuccess = () => { workspace = workspaceRequest.result; };
          assetRequest.onsuccess = () => { assets = assetRequest.result; };
          tx.oncomplete = () => resolve({
            revisionNumber: workspace?.revision?.number ?? null,
            assetCount: assets?.length ?? 0,
            sizes: (assets ?? []).map(asset => asset.blob?.size ?? null)
          });
          tx.onerror = () => reject(tx.error ?? new Error("reloaded-file readback failed"));
          tx.onabort = () => reject(tx.error ?? new Error("reloaded-file readback aborted"));
        }));
        if (reloadedReadback.revisionNumber !== 3 || reloadedReadback.assetCount !== 3
          || reloadedReadback.sizes.some((size, index) => size !== civilFiles[index].size)) {
          throw new Error(`Reloaded-file persistence mismatch: ${JSON.stringify(reloadedReadback)}`);
        }
        stages.push({
          label: "civil-shaped-idb-reloaded-file-reuse-summary",
          status: "passed",
          detail: { reloadedKinds, reloadedReadback }
        });
        civilDb.close();

        // Exact staged picker sequence: PDF from input A, image from input B,
        // then a later text file from input A; save the accumulated File objects
        // after each stage, including createImageBitmap/close for the image.
        const sequentialFiles = window.__civilSequentialFiles;
        if (!(sequentialFiles?.pdf instanceof File)
          || !(sequentialFiles?.image instanceof File)
          || !(sequentialFiles?.text instanceof File)) {
          throw new Error("Sequential native picker File references were not retained");
        }
        let imageBitmap = null;
        try {
          imageBitmap = await createImageBitmap(sequentialFiles.image);
          stages.push({
            label: "sequential-image-createImageBitmap-close",
            status: "passed",
            detail: { width: imageBitmap.width, height: imageBitmap.height }
          });
        } finally {
          imageBitmap?.close();
        }
        const sequentialDb = await bounded("sequential-civil-shaped-open", () => new Promise((resolve, reject) => {
          const request = indexedDB.open(`${prefix}-sequential-civil`, 1);
          request.onupgradeneeded = () => {
            const db = request.result;
            db.createObjectStore("workspaces", { keyPath: "metadata.id" });
            const assets = db.createObjectStore("assets", { keyPath: "id" });
            assets.createIndex("workspaceId", "workspaceId", { unique: false });
          };
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error ?? new Error("sequential DB open failed"));
        }));
        const sequentialWorkspaceId = "civil-sequential-workspace";
        const sequentialMap = new Map([
          ["seq-pdf", sequentialFiles.pdf],
          ["seq-image", sequentialFiles.image],
          ["seq-text", sequentialFiles.text]
        ]);
        const sequentialAssetMeta = {
          "seq-pdf": { id: "seq-pdf", fileName: sequentialFiles.pdf.name, mimeType: sequentialFiles.pdf.type, sizeBytes: sequentialFiles.pdf.size },
          "seq-image": { id: "seq-image", fileName: sequentialFiles.image.name, mimeType: sequentialFiles.image.type, sizeBytes: sequentialFiles.image.size },
          "seq-text": { id: "seq-text", fileName: sequentialFiles.text.name, mimeType: sequentialFiles.text.type, sizeBytes: sequentialFiles.text.size }
        };
        const saveSequentialSnapshot = (label, revisionNumber, ids) => bounded(label, () => new Promise((resolve, reject) => {
          const assets = ids.map(id => sequentialAssetMeta[id]);
          const document = {
            metadata: { id: sequentialWorkspaceId, updatedAt: new Date().toISOString() },
            revision: { id: `sequential-revision-${revisionNumber}`, number: revisionNumber },
            items: [{ id: `sequential-text-${revisionNumber}`, kind: "text", text: `revision ${revisionNumber}` }],
            assets
          };
          let transaction;
          let saveError = null;
          try {
            transaction = sequentialDb.transaction(["workspaces", "assets"], "readwrite");
            const workspaceStore = transaction.objectStore("workspaces");
            const assetStore = transaction.objectStore("assets");
            const existingRequest = workspaceStore.get(sequentialWorkspaceId);
            existingRequest.onsuccess = () => {
              try {
                workspaceStore.put(document);
                const keep = new Set(assets.map(asset => asset.id));
                const cursorRequest = assetStore.index("workspaceId").openCursor(IDBKeyRange.only(sequentialWorkspaceId));
                cursorRequest.onsuccess = () => {
                  const cursor = cursorRequest.result;
                  if (!cursor) return;
                  if (!keep.has(cursor.value.id)) cursor.delete();
                  cursor.continue();
                };
                for (const asset of assets) {
                  const file = sequentialMap.get(asset.id);
                  assetStore.put({
                    id: asset.id,
                    workspaceId: sequentialWorkspaceId,
                    fileName: asset.fileName,
                    mimeType: asset.mimeType,
                    blob: file
                  });
                }
              } catch (error) {
                saveError = error instanceof Error ? error : new Error(String(error));
                transaction.abort();
              }
            };
            existingRequest.onerror = () => {
              saveError = existingRequest.error ?? new Error("sequential workspace get failed");
              transaction.abort();
            };
          } catch (error) {
            reject(error);
            return;
          }
          transaction.oncomplete = () => resolve({ revisionNumber, assetIds: ids });
          transaction.onabort = () => reject(saveError ?? transaction.error ?? new Error("sequential transaction aborted"));
          transaction.onerror = () => {};
        }));
        await saveSequentialSnapshot("sequential-save-1-pdf-from-first-picker", 1, ["seq-pdf"]);
        // Mirror the editor's object-URL effect cleanup/recreation when a new
        // image changes the Blob map. WebKit must still be able to persist the
        // earlier PDF File after its previous object URL has been revoked.
        const firstRevisionUrls = [sequentialFiles.pdf].map(file => URL.createObjectURL(file));
        const appImageBitmap = await createImageBitmap(sequentialFiles.image);
        appImageBitmap.close();
        for (const url of firstRevisionUrls) URL.revokeObjectURL(url);
        const secondRevisionUrls = [sequentialFiles.pdf, sequentialFiles.image]
          .map(file => URL.createObjectURL(file));
        await saveSequentialSnapshot("sequential-save-2-pdf-plus-image-after-object-url-revoke", 2, ["seq-pdf", "seq-image"]);
        for (const url of secondRevisionUrls) URL.revokeObjectURL(url);
        const thirdRevisionUrls = [sequentialFiles.pdf, sequentialFiles.image, sequentialFiles.text]
          .map(file => URL.createObjectURL(file));
        await saveSequentialSnapshot("sequential-save-3-add-text-through-first-picker-after-url-recreate", 3, ["seq-pdf", "seq-image", "seq-text"]);
        for (const url of thirdRevisionUrls) URL.revokeObjectURL(url);
        await saveSequentialSnapshot("sequential-save-4-repeat-all-after-revision", 4, ["seq-pdf", "seq-image", "seq-text"]);
        stages.push({
          label: "sequential-native-picker-flow-summary",
          status: "passed",
          detail: {
            distinctInputCount: 2,
            firstInputReused: true,
            fileConstructors: [sequentialFiles.pdf, sequentialFiles.image, sequentialFiles.text].map(file => file.constructor.name),
            fileNames: [sequentialFiles.pdf.name, sequentialFiles.image.name, sequentialFiles.text.name],
            saveStages: 4
          }
        });
        sequentialDb.close();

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
