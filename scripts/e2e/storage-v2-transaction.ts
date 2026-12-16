import { applyStoredInputWorkspaceV2Action } from "../../src/input/storage";
import type { InputWorkspaceDocumentV1 } from "../../src/input/schema-v2";

const DATABASE = "civil-input-workspaces";
const WORKSPACES = "workspaces";
const ASSETS = "assets";
const originalBytes = "original-source-blob-must-survive";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function fixture(): InputWorkspaceDocumentV1 {
  return {
    format: "CIVIL_INPUT_WORKSPACE",
    schemaVersion: 1,
    metadata: {
      id: "v2-transaction-workspace",
      title: "v2 transaction test",
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:01:00.000Z",
    },
    revision: { id: "revision-v1", number: 1 },
    coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
    items: [
      { id: "item-first", kind: "text", sequence: 50, createdAt: "2026-12-16T00:00:01.000Z", position: { x: 10, y: 10 }, text: "first" },
      { id: "item-second", kind: "text", sequence: 2, createdAt: "2026-12-16T00:00:02.000Z", position: { x: 20, y: 20 }, text: "second" },
    ],
    assets: [{
      id: "asset-original",
      fileName: "original-source.txt",
      mimeType: "text/plain",
      sizeBytes: originalBytes.length,
      acquisition: "file-picker",
      createdAt: "2026-12-16T00:00:03.000Z",
    }],
  };
}

async function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORKSPACES)) {
        db.createObjectStore(WORKSPACES, { keyPath: "metadata.id" });
      }
      if (!db.objectStoreNames.contains(ASSETS)) {
        const assets = db.createObjectStore(ASSETS, { keyPath: "id" });
        assets.createIndex("workspaceId", "workspaceId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open IndexedDB."));
  });
}

async function seedV1(): Promise<void> {
  const db = await openDatabase();
  const document = fixture();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([WORKSPACES, ASSETS], "readwrite");
    transaction.objectStore(WORKSPACES).put(document);
    transaction.objectStore(ASSETS).put({
      id: "asset-original",
      workspaceId: document.metadata.id,
      fileName: "original-source.txt",
      mimeType: "text/plain",
      blob: new Blob([originalBytes], { type: "text/plain" }),
    });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Seed transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Seed transaction aborted."));
  });
  db.close();
}

async function readStored(): Promise<{ document: any; blobText: string }> {
  const db = await openDatabase();
  const result = await new Promise<{ document: any; blobText: string }>((resolve, reject) => {
    const transaction = db.transaction([WORKSPACES, ASSETS], "readonly");
    const documentRequest = transaction.objectStore(WORKSPACES).get("v2-transaction-workspace");
    const assetRequest = transaction.objectStore(ASSETS).get("asset-original");
    transaction.oncomplete = async () => {
      try {
        resolve({ document: documentRequest.result, blobText: await assetRequest.result.blob.text() });
      } catch (error) {
        reject(error);
      }
    };
    transaction.onerror = () => reject(transaction.error ?? new Error("Read transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Read transaction aborted."));
  });
  db.close();
  return result;
}

async function run(): Promise<Record<string, unknown>> {
  await seedV1();

  // Abort after the production function has queued the workspace put request.
  // This exercises IndexedDB's actual transaction rollback, not only pure preparation.
  const prototype = IDBObjectStore.prototype;
  const originalPut = prototype.put;
  let injectedAbort = false;
  prototype.put = function (...args: Parameters<IDBObjectStore["put"]>) {
    const request = Reflect.apply(originalPut, this, args);
    if (!injectedAbort && this.transaction.db.name === DATABASE
      && this.name === WORKSPACES && this.transaction.mode === "readwrite") {
      injectedAbort = true;
      const transaction = this.transaction;
      queueMicrotask(() => {
        try { transaction.abort(); } catch { /* transaction may already have completed */ }
      });
    }
    return request;
  };

  let abortedWriteRejected = false;
  try {
    await applyStoredInputWorkspaceV2Action(
      "v2-transaction-workspace",
      "revision-v1",
      { type: "set-z-order", itemIds: ["item-second", "item-first"] },
      { revisionId: "revision-migration-aborted", updatedAt: "2026-12-16T00:02:00.000Z" },
      { revisionId: "revision-action-aborted", updatedAt: "2026-12-16T00:03:00.000Z" },
    );
  } catch {
    abortedWriteRejected = true;
  } finally {
    prototype.put = originalPut;
  }
  assert(injectedAbort, "The transaction abort injector did not intercept the v2 workspace put.");
  assert(abortedWriteRejected, "The v2 migration promise must reject when its IndexedDB transaction aborts.");

  const afterAbort = await readStored();
  assert(afterAbort.document.schemaVersion === 1, "An aborted v2 migration must leave the original v1 document stored.");
  assert(afterAbort.document.revision.id === "revision-v1", "An aborted migration must preserve the original revision.");
  assert(afterAbort.document.items.map((item: any) => item.id).join(",") === "item-first,item-second",
    "An aborted migration must preserve the original v1 item-array order.");
  assert(afterAbort.blobText === originalBytes, "An aborted migration must preserve original Blob bytes.");

  const migrated = await applyStoredInputWorkspaceV2Action(
    "v2-transaction-workspace",
    "revision-v1",
    { type: "set-z-order", itemIds: ["item-second", "item-first"] },
    { revisionId: "revision-migration-success", updatedAt: "2026-12-16T00:04:00.000Z" },
    { revisionId: "revision-action-success", updatedAt: "2026-12-16T00:05:00.000Z" },
  );
  const afterCommit = await readStored();
  assert(migrated.schemaVersion === 2 && afterCommit.document.schemaVersion === 2,
    "The successful first-use action must commit a v2 document.");
  assert(afterCommit.document.zOrder.join(",") === "item-second,item-first",
    "The requested v2 z-order operation must be committed with migration.");
  assert(afterCommit.document.items.map((item: any) => item.id).join(",") === "item-first,item-second",
    "Migration must preserve the original v1 item-array order independently of zOrder.");
  assert(afterCommit.document.items.map((item: any) => item.sequence).join(",") === "50,2",
    "Migration must preserve sequence metadata without sorting it.");
  assert(afterCommit.blobText === originalBytes, "A successful metadata-only migration must leave the original Blob bytes unchanged.");

  let staleFirstActionRejected = false;
  try {
    await applyStoredInputWorkspaceV2Action(
      "v2-transaction-workspace",
      "revision-v1",
      { type: "set-z-order", itemIds: ["item-first", "item-second"] },
      { revisionId: "revision-stale-migration", updatedAt: "2026-12-16T00:06:00.000Z" },
      { revisionId: "revision-stale-action", updatedAt: "2026-12-16T00:07:00.000Z" },
    );
  } catch {
    staleFirstActionRejected = true;
  }
  assert(staleFirstActionRejected, "A first-use action with a stale expected revision must be rejected.");
  const afterStaleAttempt = await readStored();
  assert(afterStaleAttempt.document.revision.id === "revision-action-success",
    "A stale first-use action must not overwrite the committed v2 revision.");
  assert(afterStaleAttempt.document.zOrder.join(",") === "item-second,item-first",
    "A stale first-use action must not overwrite the committed z-order.");
  assert(afterStaleAttempt.blobText === originalBytes,
    "A stale first-use action must not modify the original Blob bytes.");

  return {
    rollback: "passed",
    atomicFirstUseMigration: "passed",
    itemArrayOrderPreserved: true,
    sequenceMetadataPreserved: true,
    originalBlobBytesPreserved: true,
    staleFirstActionRejected: true,
    staleActionPreservedCommittedV2: true,
    resultingRevision: afterCommit.document.revision,
    resultingZOrder: afterCommit.document.zOrder,
  };
}

const output = document.querySelector<HTMLPreElement>("#result");
run().then(result => {
  if (output) {
    output.dataset.status = "success";
    output.textContent = JSON.stringify(result, null, 2);
  }
}).catch(error => {
  if (output) {
    output.dataset.status = "error";
    output.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
  }
});
