import type { InputWorkspaceDocument } from "./schema";
import {
  applyInputWorkspaceV2Operation,
  type InputWorkspaceV2Operation,
  type InputWorkspaceV2OperationOptions,
} from "./operations-v2";
import {
  migrateInputWorkspaceV1ToV2,
  parseInputWorkspaceDocumentJson,
  validateInputWorkspaceDocumentV2,
  type InputWorkspaceDocumentAny,
  type InputWorkspaceDocumentV1,
  type InputWorkspaceDocumentV2,
  type InputWorkspaceMigrationOptionsV1ToV2,
} from "./schema-v2";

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

function validateAnyDocument(document: InputWorkspaceDocumentAny): void {
  if (document.schemaVersion === 1) {
    // The v1 validator remains the authoritative legacy contract.
    const { validateInputWorkspaceDocument } = requireV1Validation();
    const errors = validateInputWorkspaceDocument(document).filter(issue => issue.severity === "error");
    if (errors.length) throw new Error("Invalid input workspace v1: " + errors.map(issue => issue.code).join(", ") + ".");
    return;
  }
  const errors = validateInputWorkspaceDocumentV2(document).filter(issue => issue.severity === "error");
  if (errors.length) throw new Error("Invalid input workspace v2: " + errors.map(issue => issue.code).join(", ") + ".");
}

// Static import indirection keeps the v1 validator explicit without changing its implementation.
import { validateInputWorkspaceDocument } from "./schema";
function requireV1Validation() {
  return { validateInputWorkspaceDocument };
}

/**
 * Creates a FIFO queue for autosaves. A failed operation does not poison the
 * queue; later saves still run and can retry from the last committed baseline.
 */
export function createInputWorkspaceSaveQueue(): <T>(operation: () => Promise<T>) => Promise<T> {
  let tail: Promise<void> = Promise.resolve();
  return <T>(operation: () => Promise<T>): Promise<T> => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

/** Existing v1 save API retained for legacy callers. */
export async function saveInputWorkspace(
  document: InputWorkspaceDocument,
  blobs: Map<string, Blob>,
  expectedStoredRevisionId?: string | null,
): Promise<void> {
  await saveInputWorkspaceAny(document, blobs, expectedStoredRevisionId);
}

/**
 * Rejects stale or cross-version writes. A save is valid only when it keeps
 * the stored schema version and either re-saves the same revision or is a
 * direct child of the currently stored revision.
 */
export function assertInputWorkspaceSaveIsCurrent(
  incoming: InputWorkspaceDocumentAny,
  stored: InputWorkspaceDocumentAny,
  expectedStoredRevisionId?: string | null,
): void {
  if (incoming.schemaVersion !== stored.schemaVersion) {
    throw new Error("ساختار پروژه در برگهٔ دیگری تغییر کرده است. برای جلوگیری از بازنویسی اطلاعات جدید، این برگه را دوباره بارگذاری کنید.");
  }
  if (expectedStoredRevisionId !== undefined) {
    if (stored.revision.id !== expectedStoredRevisionId) {
      throw new Error("نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است. این برگه ذخیره نشد؛ صفحه را دوباره بارگذاری کنید تا تغییرات جدید از بین نرود.");
    }
    if (incoming.revision.id === stored.revision.id) return;
    if (incoming.revision.number > stored.revision.number) return;
    throw new Error("نسخهٔ محلی پروژه جدیدتر از نسخهٔ ذخیره‌شده نیست؛ برای جلوگیری از بازنویسی اطلاعات، ذخیره انجام نشد.");
  }
  if (incoming.revision.id === stored.revision.id) return;
  if (incoming.revision.parentRevisionId === stored.revision.id) return;
  throw new Error("نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است. این برگه ذخیره نشد؛ صفحه را دوباره بارگذاری کنید تا تغییرات جدید از بین نرود.");
}

/** Saves either schema version using the existing stores and atomic transaction. */
export async function saveInputWorkspaceAny(
  document: InputWorkspaceDocumentAny,
  blobs: Map<string, Blob>,
  expectedStoredRevisionId?: string | null,
): Promise<void> {
  validateAnyDocument(document);
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readwrite");
      const workspaceStore = transaction.objectStore(WORKSPACES);
      const assetStore = transaction.objectStore(ASSETS);
      let saveError: Error | null = null;

      const existingRequest = workspaceStore.get(document.metadata.id);
      existingRequest.onsuccess = () => {
        try {
          const rawExisting = existingRequest.result as InputWorkspaceDocumentAny | undefined;
          if (rawExisting) {
            const existing = parseInputWorkspaceDocumentJson(JSON.stringify(rawExisting));
            assertInputWorkspaceSaveIsCurrent(document, existing, expectedStoredRevisionId);
          } else if (expectedStoredRevisionId !== undefined && expectedStoredRevisionId !== null) {
            throw new Error("پروژهٔ ذخیره‌شده دیگر در دسترس نیست؛ برای جلوگیری از بازنویسی اطلاعات، ذخیره انجام نشد.");
          }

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
        } catch (cause) {
          saveError = cause instanceof Error ? cause : new Error("Could not save input workspace.");
          transaction.abort();
        }
      };
      existingRequest.onerror = () => {
        saveError = existingRequest.error ?? new Error("Could not check the current workspace revision.");
        transaction.abort();
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(saveError ?? inputStorageAbortError(transaction.error));
      transaction.onerror = () => {
        // onabort owns the final rejection to avoid reporting a transient request error.
      };
    });
  } finally {
    db.close();
  }
}

/** Loads the most recently updated workspace and dispatches validation by schema version. */
export async function loadLatestInputWorkspaceAny(): Promise<{
  document: InputWorkspaceDocumentAny;
  blobs: Map<string, Blob>;
} | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readonly");
      const workspaceRequest = transaction.objectStore(WORKSPACES).getAll();

      workspaceRequest.onsuccess = () => {
        try {
          const documents = (workspaceRequest.result as Array<{ metadata?: { updatedAt?: string } }>)
            .filter(value => value && value.metadata && typeof value.metadata.updatedAt === "string");
          documents.sort((a, b) => Date.parse(b.metadata!.updatedAt!) - Date.parse(a.metadata!.updatedAt!));
          const raw = documents[0];
          if (!raw) {
            resolve(null);
            return;
          }
          const document = parseInputWorkspaceDocumentJson(JSON.stringify(raw));
          validateAnyDocument(document);
          const assetRequest = transaction.objectStore(ASSETS)
            .index("workspaceId")
            .getAll(IDBKeyRange.only(document.metadata.id));
          assetRequest.onsuccess = () => {
            const blobs = new Map<string, Blob>();
            for (const asset of assetRequest.result as StoredInputAsset[]) blobs.set(asset.id, asset.blob);
            resolve({ document, blobs });
          };
          assetRequest.onerror = () => reject(assetRequest.error ?? new Error("Could not load saved input files."));
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error("Saved input workspace is invalid."));
        }
      };

      workspaceRequest.onerror = () => reject(workspaceRequest.error ?? new Error("Could not load saved input workspaces."));
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not read local input storage."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Input workspace read was aborted."));
    });
  } finally {
    db.close();
  }
}

/**
 * Legacy editor guard: it cannot edit v2 yet. Refuse rather than letting a v1
 * editor rewrite a v2 record and silently discard its additional contract fields.
 */
export async function loadLatestInputWorkspace(): Promise<{
  document: InputWorkspaceDocument;
  blobs: Map<string, Blob>;
} | null> {
  const saved = await loadLatestInputWorkspaceAny();
  if (saved && saved.document.schemaVersion !== 1) {
    throw new Error("این پروژه با ساختار نسخهٔ ۲ ذخیره شده است. برای جلوگیری از حذف اطلاعات جدید، ویرایشگر قدیمی آن را باز نمی‌کند؛ ابتدا سازگاری کامل ویرایشگر را فعال کنید.");
  }
  return saved as { document: InputWorkspaceDocument; blobs: Map<string, Blob> } | null;
}

/**
 * Pure preparation step for the first v2-only user action. A v1 document is
 * migrated only when this function is called by that action, never on open.
 */
export function prepareInputWorkspaceV2Action(
  document: InputWorkspaceDocumentAny,
  operation: InputWorkspaceV2Operation,
  migrationOptions: InputWorkspaceMigrationOptionsV1ToV2,
  operationOptions: InputWorkspaceV2OperationOptions,
): InputWorkspaceDocumentV2 {
  const v2 = document.schemaVersion === 1
    ? migrateInputWorkspaceV1ToV2(document as InputWorkspaceDocumentV1, migrationOptions)
    : document as InputWorkspaceDocumentV2;
  return applyInputWorkspaceV2Operation(v2, operation, operationOptions);
}

/**
 * Atomically applies a subsequent V2 operation to an already migrated workspace.
 * This path never migrates V1 and never opens or mutates the assets store.
 */
export async function applyStoredInputWorkspaceV2Operation(
  workspaceId: string,
  expectedStoredRevisionId: string,
  operation: InputWorkspaceV2Operation,
  operationOptions: InputWorkspaceV2OperationOptions,
): Promise<InputWorkspaceDocumentV2> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES], "readwrite");
      const store = transaction.objectStore(WORKSPACES);
      const request = store.get(workspaceId);
      let result: InputWorkspaceDocumentV2 | null = null;
      let operationError: Error | null = null;

      request.onsuccess = () => {
        try {
          if (!request.result) throw new Error("Input workspace no longer exists.");
          const current = parseInputWorkspaceDocumentJson(JSON.stringify(request.result));
          if (current.metadata.id !== workspaceId) throw new Error("Input workspace identity mismatch.");
          if (current.schemaVersion !== 2) {
            throw new Error("The workspace must complete its first V2 migration before another V2 operation.");
          }
          if (current.revision.id !== expectedStoredRevisionId) {
            throw new Error("نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است. عملیات جدید انجام نشد؛ ابتدا پروژه را دوباره بارگذاری کنید.");
          }
          result = applyInputWorkspaceV2Operation(current, operation, operationOptions);
          store.put(result);
        } catch (cause) {
          operationError = cause instanceof Error ? cause : new Error("Could not apply V2 workspace operation.");
          transaction.abort();
        }
      };
      request.onerror = () => {
        operationError = request.error ?? new Error("Could not read input workspace for V2 operation.");
        transaction.abort();
      };
      transaction.oncomplete = () => {
        if (result) resolve(result);
        else reject(new Error("V2 operation completed without a document."));
      };
      transaction.onabort = () => reject(operationError ?? inputStorageAbortError(transaction.error));
      transaction.onerror = () => {
        // onabort owns the final rejection to avoid reporting a transient request error.
      };
    });
  } finally {
    db.close();
  }
}

/**
 * Persists a V2 Undo/Redo snapshot as a new revision.
 * The caller supplies a reducer-produced next revision; this transaction
 * verifies its parent against the stored head before committing it.
 * Only workspace metadata is touched; the assets store and original Blobs
 * remain outside this transaction.
 */
export async function applyStoredInputWorkspaceV2HistoryRestore(
  workspaceId: string,
  expectedStoredRevisionId: string,
  targetDocument: InputWorkspaceDocumentV2,
): Promise<InputWorkspaceDocumentV2> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES], "readwrite");
      const store = transaction.objectStore(WORKSPACES);
      const request = store.get(workspaceId);
      let result: InputWorkspaceDocumentV2 | null = null;
      let operationError: Error | null = null;

      request.onsuccess = () => {
        try {
          if (!request.result) throw new Error("Input workspace no longer exists.");
          const current = parseInputWorkspaceDocumentJson(JSON.stringify(request.result));
          if (current.metadata.id !== workspaceId) throw new Error("Input workspace identity mismatch.");
          if (current.schemaVersion !== 2) throw new Error("V2 history restore requires a schema-version 2 workspace.");
          if (current.revision.id !== expectedStoredRevisionId) {
            throw new Error("نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است. واگرد/ازنو انجام نشد؛ ابتدا پروژه را دوباره بارگذاری کنید.");
          }
          if (targetDocument.schemaVersion !== 2 || targetDocument.metadata.id !== workspaceId) {
            throw new Error("V2 history snapshot does not belong to this workspace.");
          }
          if (targetDocument.revision.parentRevisionId !== current.revision.id
            || targetDocument.revision.number !== current.revision.number + 1
            || !targetDocument.revision.id.trim()) {
            throw new Error("V2 history restore must be the next revision of the stored workspace.");
          }
          const errors = validateInputWorkspaceDocumentV2(targetDocument)
            .filter(issue => issue.severity === "error");
          if (errors.length > 0) {
            throw new Error("V2 history restore rejected: " + errors.map(issue => issue.code).join(", ") + ".");
          }
          result = targetDocument;
          store.put(result);
        } catch (cause) {
          operationError = cause instanceof Error ? cause : new Error("Could not restore V2 workspace history.");
          transaction.abort();
        }
      };
      request.onerror = () => {
        operationError = request.error ?? new Error("Could not read input workspace for V2 history restore.");
        transaction.abort();
      };
      transaction.oncomplete = () => {
        if (result) resolve(result);
        else reject(new Error("V2 history restore completed without a document."));
      };
      transaction.onabort = () => reject(operationError ?? inputStorageAbortError(transaction.error));
      transaction.onerror = () => {
        // onabort owns the final rejection to avoid reporting a transient request error.
      };
    });
  } finally {
    db.close();
  }
}

/**
 * Atomically performs the first v2-only action. If the stored document is v1,
 * migration and the requested operation are committed together in one metadata
 * transaction. The assets store is deliberately not opened or modified.
 */
export async function applyStoredInputWorkspaceV2Action(
  workspaceId: string,
  expectedStoredRevisionId: string,
  operation: InputWorkspaceV2Operation,
  migrationOptions: InputWorkspaceMigrationOptionsV1ToV2,
  operationOptions: InputWorkspaceV2OperationOptions,
): Promise<InputWorkspaceDocumentV2> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES], "readwrite");
      const store = transaction.objectStore(WORKSPACES);
      const request = store.get(workspaceId);
      let result: InputWorkspaceDocumentV2 | null = null;
      let operationError: Error | null = null;

      request.onsuccess = () => {
        try {
          if (!request.result) throw new Error("Input workspace no longer exists.");
          const current = parseInputWorkspaceDocumentJson(JSON.stringify(request.result));
          if (current.metadata.id !== workspaceId) throw new Error("Input workspace identity mismatch.");
          if (current.revision.id !== expectedStoredRevisionId) {
            throw new Error("نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است. عملیات جدید انجام نشد؛ ابتدا پروژه را دوباره بارگذاری کنید.");
          }
          result = prepareInputWorkspaceV2Action(current, operation, migrationOptions, operationOptions);
          store.put(result);
        } catch (cause) {
          operationError = cause instanceof Error ? cause : new Error("Could not migrate input workspace.");
          transaction.abort();
        }
      };
      request.onerror = () => {
        operationError = request.error ?? new Error("Could not read input workspace for migration.");
        transaction.abort();
      };
      transaction.oncomplete = () => {
        if (result) resolve(result);
        else reject(new Error("Input workspace migration completed without a document."));
      };
      transaction.onabort = () => reject(operationError ?? inputStorageAbortError(transaction.error));
      transaction.onerror = () => {
        // onabort owns the final rejection to avoid reporting a transient request error.
      };
    });
  } finally {
    db.close();
  }
}
