import { parseProjectJson, type ProjectDocument } from "./project";

const DATABASE = "civil-engineering-solver";
const VERSION = 1;
const STORE = "projects";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in globalThis)) {
      reject(new Error("IndexedDB is unavailable in this browser."));
      return;
    }
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "metadata.id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local project storage."));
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
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
      request.onsuccess = () => {
        if (request.result === undefined) { resolve(null); return; }
        try { resolve(parseProjectJson(JSON.stringify(request.result))); }
        catch (cause) { reject(cause instanceof Error ? cause : new Error("Saved project data is invalid.")); }
      };
      request.onerror = () => reject(request.error ?? new Error("Could not load project."));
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
      const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result as unknown[]);
      request.onerror = () => reject(request.error ?? new Error("Could not list local projects."));
    });
    return stored.map(value => parseProjectJson(JSON.stringify(value)))
      .sort((a, b) => Date.parse(b.metadata.updatedAt) - Date.parse(a.metadata.updatedAt));
  } finally {
    db.close();
  }
}
