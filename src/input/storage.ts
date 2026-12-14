import type { InputWorkspaceDocument } from "./schema";

const DATABASE = "civil-input-workspaces";
const VERSION = 1;
const WORKSPACES = "workspaces";
const ASSETS = "assets";

type StoredInputAsset = {
  id: string;
  workspaceId: string;
  fileName: string;
  mimeType: string;
  blob: Blob;
};

export type InputStorageStatus = {
  supported: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  persistent: boolean | null;
};

function storageManager(): StorageManager | null {
  if (typeof navigator === "undefined" || !navigator.storage) return null;
  return navigator.storage;
}

/** Returns browser-provided estimates; values are approximate, not a guaranteed free-space count. */
export async function inspectInputStorage(): Promise<InputStorageStatus> {
  const storage = storageManager();
  if (!storage) {
    return { supported: false, usageBytes: null, quotaBytes: null, persistent: null };
  }

  const [estimate, persistent] = await Promise.all([
    typeof storage.estimate === "function"
      ? storage.estimate().catch(() => null)
      : Promise.resolve(null),
    typeof storage.persisted === "function"
      ? storage.persisted().catch(() => null)
      : Promise.resolve(null),
  ]);

  return {
    supported: true,
    usageBytes: typeof estimate?.usage === "number" ? estimate.usage : null,
    quotaBytes: typeof estimate?.quota === "number" ? estimate.quota : null,
    persistent,
  };
}

/** Must be called from an explicit user action; browsers may deny the request. */
export async function requestInputStoragePersistence(): Promise<boolean | null> {
  const storage = storageManager();
  if (!storage || typeof storage.persist !== "function") return null;
  return storage.persist();
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Local storage is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(WORKSPACES)) {
        db.createObjectStore(WORKSPACES, { keyPath: "metadata.id" });
      }
      if (!db.objectStoreNames.contains(ASSETS)) {
        const store = db.createObjectStore(ASSETS, { keyPath: "id" });
        store.createIndex("workspaceId", "workspaceId", { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open input workspace storage."));
    request.onblocked = () => reject(new Error("Input storage is busy in another tab. Close or refresh the other tab and retry."));
  });
}

export function inputStorageAbortError(cause: DOMException | null): Error {
  if (cause?.name === "QuotaExceededError") {
    return new Error("فضای ذخیره‌سازی دستگاه کافی نیست. فایل‌های اصلی حذف نشده‌اند؛ ابتدا از پروژه خروجی پشتیبان بگیرید یا فضای دستگاه را آزاد کنید.");
  }
  return cause ?? new Error("Input workspace save was aborted.");
}

export async function saveInputWorkspace(
  document: InputWorkspaceDocument,
  blobs: Map<string, Blob>,
): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readwrite");
      const workspaceStore = transaction.objectStore(WORKSPACES);
      const assetStore = transaction.objectStore(ASSETS);
      workspaceStore.put(document);
      const keep = new Set(document.assets.map(asset => asset.id));
      const cursorRequest = assetStore.index("workspaceId").openCursor(IDBKeyRange.only(document.metadata.id));
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const stored = cursor.value as StoredInputAsset;
        if (!keep.has(stored.id)) cursor.delete();
        cursor.continue();
      };
      for (const asset of document.assets) {
        const blob = blobs.get(asset.id);
        if (blob) {
          const record: StoredInputAsset = {
            id: asset.id,
            workspaceId: document.metadata.id,
            fileName: asset.fileName,
            mimeType: asset.mimeType,
            blob,
          };
          assetStore.put(record);
        }
      }
      transaction.oncomplete = () => resolve();
      // Request errors bubble to the transaction before its abort event. Let onabort
      // report the final cause so QuotaExceededError receives the user-facing message.
      transaction.onabort = () => {
        reject(inputStorageAbortError(transaction.error));
      };
    });
  } finally {
    db.close();
  }
}

export async function loadLatestInputWorkspace(): Promise<{
  document: InputWorkspaceDocument;
  blobs: Map<string, Blob>;
} | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readonly");
      const workspaceRequest = transaction.objectStore(WORKSPACES).getAll();

      workspaceRequest.onsuccess = () => {
        const documents = workspaceRequest.result as InputWorkspaceDocument[];
        documents.sort((a, b) => Date.parse(b.metadata.updatedAt) - Date.parse(a.metadata.updatedAt));
        const document = documents[0];
        if (!document) {
          resolve(null);
          return;
        }

        // Load only this workspace's binary assets instead of materializing every stored Blob.
        const assetRequest = transaction.objectStore(ASSETS)
          .index("workspaceId")
          .getAll(IDBKeyRange.only(document.metadata.id));
        assetRequest.onsuccess = () => {
          const blobs = new Map<string, Blob>();
          for (const asset of assetRequest.result as StoredInputAsset[]) {
            blobs.set(asset.id, asset.blob);
          }
          resolve({ document, blobs });
        };
        assetRequest.onerror = () => reject(assetRequest.error ?? new Error("Could not load saved input files."));
      };

      workspaceRequest.onerror = () => reject(workspaceRequest.error ?? new Error("Could not load saved input workspaces."));
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not read local input storage."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Input workspace read was aborted."));
    });
  } finally {
    db.close();
  }
}
