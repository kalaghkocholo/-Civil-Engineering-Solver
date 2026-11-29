import { parseProjectJson, type ProjectDocument } from "./project";

const DATABASE = "civil-engineering-solver";
const VERSION = 1;
const STORE = "projects";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof globalThis.indexedDB === "undefined" || typeof globalThis.indexedDB.open !== "function") {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const request = globalThis.indexedDB.open(DATABASE, VERSION);
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "metadata.id" });
      }
    };
    request.onblocked = () => fail(new Error("Local project storage upgrade is blocked by another open tab. Close or refresh other tabs and retry."));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (settled) { db.close(); return; }
      settled = true;
      resolve(db);
    };
    request.onerror = () => fail(request.error ?? new Error("Could not open local project storage."));
  });
}

export async function saveProjectLocally(project: ProjectDocument): Promise<void> {
  const validated = parseProjectJson(JSON.stringify(project));
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).put(validated);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save project."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Project save was aborted."));
    });
  } finally {
    db.close();
  }
}

export async function loadProjectLocally(id: string): Promise<ProjectDocument | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).get(id);
      let loaded: ProjectDocument | null = null;
      let requestCompleted = false;
      request.onsuccess = () => {
        try {
          loaded = request.result === undefined ? null : parseProjectJson(JSON.stringify(request.result));
          requestCompleted = true;
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error("Saved project data is invalid."));
        }
      };
      request.onerror = () => reject(request.error ?? new Error("Could not load project."));
      transaction.oncomplete = () => {
        if (requestCompleted) resolve(loaded);
        else reject(new Error("Project read transaction completed without a result."));
      };
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not load project."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Project read was aborted."));
    });
  } finally {
    db.close();
  }
}


/** Return saved project documents newest-first. Stored values are revalidated at the storage boundary. */
export async function listProjectsLocally(): Promise<ProjectDocument[]> {
  const db = await openDatabase();
  try {
    const stored = await new Promise<unknown[]>((resolve, reject) => {
      const transaction = db.transaction(STORE, "readonly");
      const request = transaction.objectStore(STORE).getAll();
      let values: unknown[] = [];
      let requestCompleted = false;
      request.onsuccess = () => {
        values = request.result as unknown[];
        requestCompleted = true;
      };
      request.onerror = () => reject(request.error ?? new Error("Could not list local projects."));
      transaction.oncomplete = () => {
        if (requestCompleted) resolve(values);
        else reject(new Error("Project list transaction completed without a result."));
      };
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not list local projects."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Project list was aborted."));
    });
    return stored.map(value => parseProjectJson(JSON.stringify(value)))
      .sort((a, b) => Date.parse(b.metadata.updatedAt) - Date.parse(a.metadata.updatedAt));
  } finally {
    db.close();
  }
}
