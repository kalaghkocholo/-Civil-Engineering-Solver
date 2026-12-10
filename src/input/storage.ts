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
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save the input workspace."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Input workspace save was aborted."));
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
      const assetRequest = transaction.objectStore(ASSETS).getAll();
      let documents: InputWorkspaceDocument[] = [];
      let assets: StoredInputAsset[] = [];
      let workspaceDone = false;
      let assetsDone = false;
      const finish = () => {
        if (!workspaceDone || !assetsDone) return;
        documents.sort((a, b) => Date.parse(b.metadata.updatedAt) - Date.parse(a.metadata.updatedAt));
        const document = documents[0];
        if (!document) {
          resolve(null);
          return;
        }
        const blobs = new Map<string, Blob>();
        for (const asset of assets) {
          if (asset.workspaceId === document.metadata.id) blobs.set(asset.id, asset.blob);
        }
        resolve({ document, blobs });
      };
      workspaceRequest.onsuccess = () => {
        documents = workspaceRequest.result as InputWorkspaceDocument[];
        workspaceDone = true;
        finish();
      };
      assetRequest.onsuccess = () => {
        assets = assetRequest.result as StoredInputAsset[];
        assetsDone = true;
        finish();
      };
      workspaceRequest.onerror = () => reject(workspaceRequest.error ?? new Error("Could not load saved input workspaces."));
      assetRequest.onerror = () => reject(assetRequest.error ?? new Error("Could not load saved input files."));
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not read local input storage."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Input workspace read was aborted."));
    });
  } finally {
    db.close();
  }
}
