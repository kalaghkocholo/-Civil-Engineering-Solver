import { assertInputWorkspaceJsonWithinLimit, validateInputWorkspaceDocument, type InputWorkspaceDocument } from "./schema";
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
  /** Byte length recorded for new assets; absent on legacy IndexedDB records. */
  sizeBytes?: number;
  /** Missing on legacy records, which are treated as IndexedDB-backed. */
  storage?: "indexeddb" | "opfs";
  /** Optional SHA-256 digest for integrity verification of newly stored bytes. */
  sha256?: string;
  /** New IndexedDB fallback payload; legacy records may still contain Blob/File. */
  bytes?: ArrayBuffer;
  /** Original File metadata, when the incoming asset was a File. */
  lastModified?: number;
  /** Legacy IndexedDB records only; retained for backward compatibility. */
  blob?: Blob;
};

type OpfsWritableLike = {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
};

type OpfsFileHandleLike = {
  createWritable(): Promise<OpfsWritableLike>;
  getFile(): Promise<File>;
};

type OpfsDirectoryHandleLike = {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<OpfsDirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<OpfsFileHandleLike>;
  removeEntry(name: string): Promise<void>;
};

const OPFS_ASSET_DIRECTORY = "civil-input-assets";
/** Tiny attachments are cheaper and more reliable in IndexedDB than in OPFS. */
export const INPUT_OPFS_ASSET_THRESHOLD_BYTES = 512 * 1024;

export function shouldStoreInputAssetInOpfs(sizeBytes: number): boolean {
  return Number.isSafeInteger(sizeBytes) && sizeBytes >= INPUT_OPFS_ASSET_THRESHOLD_BYTES;
}

const knownAssetBlobs = new WeakMap<Blob, string>();

const INPUT_STORAGE_TRACE_PREFIX = "[civil-input-storage-trace]";
let inputStorageTraceSequence = 0;

function isInputStorageTraceEnabled(): boolean {
  try {
    return typeof window !== "undefined"
      && new URLSearchParams(window.location.search).get("inputStorageTrace") === "1";
  } catch {
    return false;
  }
}

function inputStorageTraceNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function traceInputStorageEvent(
  stage: string,
  phase: "start" | "complete" | "error" | "info",
  details: Record<string, unknown> = {},
): void {
  if (!isInputStorageTraceEnabled()) return;
  const sequence = ++inputStorageTraceSequence;
  console.info(INPUT_STORAGE_TRACE_PREFIX, JSON.stringify({
    sequence,
    timestamp: new Date().toISOString(),
    stage,
    phase,
    ...details,
  }));
}

async function traceInputStorageAwait<T>(
  stage: string,
  operation: () => Promise<T>,
  details: Record<string, unknown> = {},
): Promise<T> {
  if (!isInputStorageTraceEnabled()) return operation();
  const startedAt = inputStorageTraceNow();
  traceInputStorageEvent(stage, "start", details);
  try {
    const result = await operation();
    traceInputStorageEvent(stage, "complete", {
      ...details,
      durationMs: Math.round((inputStorageTraceNow() - startedAt) * 100) / 100,
    });
    return result;
  } catch (cause) {
    traceInputStorageEvent(stage, "error", {
      ...details,
      durationMs: Math.round((inputStorageTraceNow() - startedAt) * 100) / 100,
      errorName: cause instanceof Error ? cause.name : "UnknownError",
      errorMessage: cause instanceof Error ? cause.message : String(cause),
    });
    throw cause;
  }
}

function opfsStorage(): { getDirectory?: () => Promise<OpfsDirectoryHandleLike> } | null {
  const storage = storageManager();
  return storage as unknown as { getDirectory?: () => Promise<OpfsDirectoryHandleLike> } | null;
}

async function getOpfsAssetDirectory(create: boolean): Promise<OpfsDirectoryHandleLike | null> {
  const storage = opfsStorage();
  const getDirectory = storage?.getDirectory;
  if (!storage || typeof getDirectory !== "function") return null;
  const root = await traceInputStorageAwait("opfs.get-root-directory", () => getDirectory.call(storage));
  try {
    return await traceInputStorageAwait("opfs.get-asset-directory", () => root.getDirectoryHandle(OPFS_ASSET_DIRECTORY, { create }), { create });
  } catch (cause) {
    if (!create && cause instanceof DOMException && cause.name === "NotFoundError") return null;
    throw cause;
  }
}


type InputAssetDigestResult = { digest: string | null; reason: string };

async function inspectInputAssetDigest(blob: Blob): Promise<InputAssetDigestResult> {
  if (typeof crypto === "undefined") return { digest: null, reason: "crypto-unavailable" };
  if (!crypto.subtle || typeof crypto.subtle.digest !== "function") {
    return { digest: null, reason: "subtle-crypto-unavailable" };
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await traceInputStorageAwait("hash.blob-array-buffer", () => blob.arrayBuffer(), { bytes: blob.size });
  } catch (cause) {
    return {
      digest: null,
      reason: cause instanceof Error ? `blob-arraybuffer:${cause.name}:${cause.message}` : "blob-arraybuffer:unknown-error",
    };
  }
  try {
    const digest = await traceInputStorageAwait("hash.sha256-digest", () => crypto.subtle.digest("SHA-256", bytes), { bytes: bytes.byteLength });
    return {
      digest: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""),
      reason: "ok",
    };
  } catch (cause) {
    return {
      digest: null,
      reason: cause instanceof Error ? `subtle-digest:${cause.name}:${cause.message}` : "subtle-digest:unknown-error",
    };
  }
}

async function digestInputAsset(blob: Blob): Promise<string | null> {
  return (await inspectInputAssetDigest(blob)).digest;
}

/** Hash already-materialized IndexedDB bytes without allocating a second copy of the asset. */
async function digestInputAssetBytes(bytes: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle || typeof crypto.subtle.digest !== "function") return null;
  try {
    const digest = await traceInputStorageAwait("hash.sha256-digest", () => crypto.subtle.digest("SHA-256", bytes), {
      bytes: bytes.byteLength,
    });
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/**
 * Blob object identity is not a durable asset identity: browsers may return a
 * different Blob/File wrapper for the same stored bytes. When an asset ID is
 * already committed, compare content before accepting a different wrapper.
 */
async function assertSameInputAssetContent(
  incoming: Blob,
  stored: StoredInputAsset,
): Promise<void> {
  const incomingResult = await inspectInputAssetDigest(incoming);
  // New records already carry a verified digest. Avoid reopening and copying a
  // potentially large OPFS file just to compare a stable asset ID on save.
  const storedResult = stored.sha256
    ? { digest: stored.sha256, reason: "stored-sha256-metadata" }
    : await inspectInputAssetDigest(await readStoredInputAssetBlob(stored));
  const incomingDigest = incomingResult.digest;
  const storedDigest = storedResult.digest;
  const sizeMatches = stored.sizeBytes === undefined || stored.sizeBytes === incoming.size;
  if (!incomingDigest || !storedDigest || incomingDigest !== storedDigest || !sizeMatches) {
    const knownId = knownAssetBlobs.get(incoming) ?? "unknown";
    const incomingPrefix = incomingDigest?.slice(0, 12) ?? "unavailable";
    const storedPrefix = storedDigest?.slice(0, 12) ?? "unavailable";
    throw new Error(
      `محتوای فایل با شناسهٔ ثابت تغییر کرده یا اندازهٔ آن ناسازگار است. asset=${stored.id}; storage=${stored.storage ?? "indexeddb"}; knownAssetId=${knownId}; incoming=${incoming.size}B/${incoming.type || "unknown"}/${incomingPrefix}; incomingDigestReason=${incomingResult.reason}; storedSize=${stored.sizeBytes ?? "legacy"}; stored=${storedPrefix}; storedDigestReason=${storedResult.reason}. برای جایگزینی فایل، آن را با شناسهٔ جدید وارد کنید.`,
    );
  }
  knownAssetBlobs.set(incoming, stored.id);
}

function opfsAssetName(id: string): string {
  return encodeURIComponent(id);
}

async function writeOpfsAsset(id: string, blob: Blob): Promise<boolean> {
  const directory = await traceInputStorageAwait("opfs.resolve-directory", () => getOpfsAssetDirectory(true));
  if (!directory) {
    traceInputStorageEvent("opfs.unavailable", "info");
    return false;
  }
  const handle = await traceInputStorageAwait("opfs.get-file-handle", () => directory.getFileHandle(opfsAssetName(id), { create: true }), { bytes: blob.size });
  const writable = await traceInputStorageAwait("opfs.create-writable", () => handle.createWritable(), { bytes: blob.size });
  try {
    await traceInputStorageAwait("opfs.write", () => writable.write(blob), { bytes: blob.size });
    await traceInputStorageAwait("opfs.close", () => writable.close(), { bytes: blob.size });
    knownAssetBlobs.set(blob, id);
    return true;
  } catch (cause) {
    try { await writable.abort?.(); } catch { /* Preserve the original write error. */ }
    throw cause;
  }
}

async function readOpfsAsset(id: string, mimeType?: string): Promise<Blob> {
  const directory = await getOpfsAssetDirectory(false);
  if (!directory) throw new Error("فایل اصلی در فضای OPFS پیدا نشد؛ برای جلوگیری از نمایش پروژه ناقص، بازیابی متوقف شد.");
  try {
    const file = await (await directory.getFileHandle(opfsAssetName(id))).getFile();
    // OPFS File objects may become unreadable after their directory entry is
    // removed, even while the editor still retains them for Undo. Snapshot the
    // bytes into an independent Blob before returning it to editor state.
    const blob = new Blob([await file.arrayBuffer()], { type: file.type || mimeType || "application/octet-stream" });
    knownAssetBlobs.set(blob, id);
    return blob;
  } catch {
    throw new Error("یکی از فایل‌های اصلی پروژه در فضای OPFS در دسترس نیست. داده‌های پروژه حذف یا بازنویسی نشدند؛ از نسخهٔ پشتیبان استفاده کنید.");
  }
}

async function readStoredInputAssetBlob(asset: StoredInputAsset): Promise<Blob> {
  if (asset.storage === "opfs") return readOpfsAsset(asset.id, asset.mimeType);

  if (asset.bytes instanceof ArrayBuffer) {
    const options = { type: asset.mimeType || "application/octet-stream" };
    if (typeof File !== "undefined" && typeof asset.lastModified === "number") {
      return new File([asset.bytes], asset.fileName, {
        ...options,
        lastModified: asset.lastModified,
      });
    }
    return new Blob([asset.bytes], options);
  }

  // Read pre-migration records without rewriting or discarding their Blob/File.
  if (asset.blob instanceof Blob) return asset.blob;
  throw new Error("Stored input asset has no readable binary payload.");
}

function assertStoredInputAssetSize(asset: StoredInputAsset, blob: Blob): void {
  if (asset.sizeBytes !== undefined
    && (!Number.isSafeInteger(asset.sizeBytes) || asset.sizeBytes < 0 || blob.size !== asset.sizeBytes)) {
    throw new Error(`Stored input asset size mismatch: asset=${asset.id}; expected=${asset.sizeBytes}; actual=${blob.size}.`);
  }
}

/** Reuse the IndexedDB ArrayBuffer for verification instead of copying a large Blob again. */
async function digestStoredInputAsset(asset: StoredInputAsset, blob: Blob): Promise<string | null> {
  return asset.bytes instanceof ArrayBuffer
    ? digestInputAssetBytes(asset.bytes)
    : digestInputAsset(blob);
}

async function removeOpfsAsset(id: string): Promise<void> {
  try {
    const directory = await getOpfsAssetDirectory(false);
    await directory?.removeEntry(opfsAssetName(id));
  } catch {
    // Cleanup is best-effort and never invalidates a successfully committed workspace.
  }
}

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
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    if (typeof indexedDB === "undefined") {
      fail(new Error("Local storage is unavailable in this browser."));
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
      // A blocked request may still complete after its Promise has rejected.
      // Close that late connection so it cannot block a later schema upgrade.
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      resolve(db);
    };
    request.onerror = () => fail(request.error ?? new Error("Could not open input workspace storage."));
    request.onblocked = () => fail(new Error("Input storage is busy in another tab. Close or refresh the other tab and retry."));
  });
}

export function inputStorageAbortError(cause: DOMException | null): Error {
  if (cause?.name === "QuotaExceededError") {
    return new Error("فضای ذخیره‌سازی دستگاه کافی نیست. فایل‌های اصلی حذف نشده‌اند؛ ابتدا از پروژه خروجی پشتیبان بگیرید یا فضای دستگاه را آزاد کنید.");
  }
  return cause ?? new Error("Input workspace save was aborted.");
}

function validateAnyDocument(document: InputWorkspaceDocumentAny): void {
  assertInputWorkspaceJsonWithinLimit(document);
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
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

type StoredWorkspaceRevisionMetadata = {
  schemaVersion: number;
  revision: { id: string; number: number };
};

function readStoredWorkspaceRevisionMetadata(value: unknown): StoredWorkspaceRevisionMetadata {
  if (!isRecord(value) || !isFiniteNumber(value.schemaVersion) || !isRecord(value.revision)
    || typeof value.revision.id !== "string" || value.revision.id.trim().length === 0
    || !isFiniteNumber(value.revision.number)) {
    throw new Error("اطلاعات نسخهٔ ذخیره‌شده برای کنترل هم‌زمانی معتبر نیست؛ دادهٔ اصلی دست‌نخورده باقی ماند.");
  }
  return {
    schemaVersion: value.schemaVersion,
    revision: { id: value.revision.id, number: value.revision.number },
  };
}

/** Compare only the small version envelope; never serialize/parse the full stored document for a revision check. */
export function assertInputWorkspaceRevisionIsCurrent(
  incoming: InputWorkspaceDocumentAny,
  storedValue: unknown,
  expectedStoredRevisionId?: string | null,
): void {
  const stored = readStoredWorkspaceRevisionMetadata(storedValue);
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

export function assertInputWorkspaceSaveIsCurrent(
  incoming: InputWorkspaceDocumentAny,
  stored: InputWorkspaceDocumentAny,
  expectedStoredRevisionId?: string | null,
): void {
  assertInputWorkspaceRevisionIsCurrent(incoming, stored, expectedStoredRevisionId);
}

/** Saves either schema version using the existing stores and atomic transaction. */
export async function saveInputWorkspaceAny(
  document: InputWorkspaceDocumentAny,
  blobs: Map<string, Blob>,
  expectedStoredRevisionId?: string | null,
): Promise<void> {
  const saveStartedAt = inputStorageTraceNow();
  traceInputStorageEvent("save.begin", "info", {
    schemaVersion: document.schemaVersion,
    assetCount: document.assets.length,
    suppliedBlobCount: blobs.size,
  });
  validateAnyDocument(document);
  const db = await traceInputStorageAwait("idb.open-database", () => openDatabase());
  try {
    // Check the workspace revision before inspecting or writing assets. A stale
    // tab must report the cross-tab conflict first, rather than an unrelated
    // stable-asset-ID error. The authoritative check is repeated atomically in
    // the final readwrite transaction below to close the race after this preflight.
    await traceInputStorageAwait("idb.revision-preflight", () => new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES], "readonly");
      const request = transaction.objectStore(WORKSPACES).get(document.metadata.id);
      request.onsuccess = () => {
        try {
          const rawExisting = request.result as InputWorkspaceDocumentAny | undefined;
          if (rawExisting) {
            assertInputWorkspaceRevisionIsCurrent(document, rawExisting, expectedStoredRevisionId);
          } else if (expectedStoredRevisionId !== undefined && expectedStoredRevisionId !== null) {
            throw new Error("پروژهٔ ذخیره‌شده دیگر در دسترس نیست؛ برای جلوگیری از بازنویسی اطلاعات، ذخیره انجام نشد.");
          }
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error("Could not verify the current workspace revision."));
        }
      };
      request.onerror = () => reject(request.error ?? new Error("Could not inspect the current workspace revision."));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Workspace revision inspection failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Workspace revision inspection was aborted."));
    }));

    // Read existing asset metadata before touching OPFS. IndexedDB transactions
    // must not be held open while asynchronous file-system operations run.
    const existingAssets = await traceInputStorageAwait("idb.read-existing-assets", () => new Promise<StoredInputAsset[]>((resolve, reject) => {
      const transaction = db.transaction([ASSETS], "readonly");
      const request = transaction.objectStore(ASSETS).index("workspaceId")
        .getAll(IDBKeyRange.only(document.metadata.id));
      let records: StoredInputAsset[] = [];
      request.onsuccess = () => { records = request.result as StoredInputAsset[]; };
      request.onerror = () => reject(request.error ?? new Error("Could not inspect stored input assets."));
      transaction.oncomplete = () => resolve(records);
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not inspect stored input assets."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Asset inspection was aborted."));
    }), { assetCount: document.assets.length });
    const existingById = new Map(existingAssets.map(asset => [asset.id, asset]));
    const recordsToWrite: StoredInputAsset[] = [];
    const newlyWrittenOpfsIds: string[] = [];

    for (const asset of document.assets) {
      const existing = existingById.get(asset.id);
      const incomingBlob = blobs.get(asset.id);

      if (existing) {
        // Assets are immutable once assigned a stable ID. A Blob loaded from
        // this record is already known to belong to that ID, so ordinary canvas
        // edits must not re-read, re-hash, rewrite, or migrate its binary data.
        if (incomingBlob && knownAssetBlobs.get(incomingBlob) === asset.id) continue;

        if (incomingBlob) {
          await traceInputStorageAwait("asset.verify-existing-content", () => assertSameInputAssetContent(incomingBlob, existing), {
            assetIndex: document.assets.indexOf(asset),
            bytes: incomingBlob.size,
          });
          continue;
        }

        // A missing in-memory copy is unusual (for example, an import/restore
        // boundary). Verify that the committed payload is still readable before
        // retaining its metadata reference.
        const storedBlob = await traceInputStorageAwait("asset.verify-existing-readable", () => readStoredInputAssetBlob(existing), {
          assetIndex: document.assets.indexOf(asset),
          bytes: existing.sizeBytes ?? null,
        });
        if (existing.sizeBytes !== undefined && storedBlob.size !== existing.sizeBytes) {
          throw new Error("اندازهٔ فایل ذخیره‌شده با مشخصات ثبت‌شده مطابقت ندارد؛ ذخیره متوقف شد تا ارجاع خراب ایجاد نشود.");
        }
        knownAssetBlobs.set(storedBlob, asset.id);
        continue;
      }

      const blob = incomingBlob;
      if (!blob) {
        throw new Error("فایل پیوست‌شده در حافظهٔ محلی پیدا نشد؛ ذخیره متوقف شد تا ارجاع ناقص ایجاد نشود.");
      }

      // OPFS is reserved for larger files. Small text/PDF/image attachments
      // avoid filesystem setup entirely and go straight to IndexedDB.
      let storedInOpfs = false;
      if (shouldStoreInputAssetInOpfs(blob.size)) {
        // Track the target even if OPFS creation fails partway through. After
        // the metadata transaction we reconcile it against committed records.
        newlyWrittenOpfsIds.push(asset.id);
        try {
          storedInOpfs = await traceInputStorageAwait("asset.write-opfs-total", () => writeOpfsAsset(asset.id, blob), {
            assetIndex: document.assets.indexOf(asset),
            assetCount: document.assets.length,
            bytes: blob.size,
          });
        } catch {
          // OPFS may be unsupported, denied, unavailable or full. The
          // browser-compatible IndexedDB ArrayBuffer path remains authoritative.
          storedInOpfs = false;
        }
      }

      // Materialize the binary payload before opening the IndexedDB transaction.
      // Reuse these exact bytes for hashing instead of allocating a second copy.
      const bytes = storedInOpfs
        ? undefined
        : await traceInputStorageAwait("asset.indexeddb-array-buffer", () => blob.arrayBuffer(), {
          assetIndex: document.assets.indexOf(asset),
          bytes: blob.size,
        });
      const sha256 = await traceInputStorageAwait(
        "asset.digest-total",
        () => bytes ? digestInputAssetBytes(bytes) : digestInputAsset(blob),
        { assetIndex: document.assets.indexOf(asset), bytes: blob.size },
      );
      const lastModified = typeof File !== "undefined" && blob instanceof File
        ? blob.lastModified
        : undefined;
      recordsToWrite.push({
        id: asset.id,
        workspaceId: document.metadata.id,
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        sizeBytes: blob.size,
        storage: storedInOpfs ? "opfs" : "indexeddb",
        ...(sha256 ? { sha256 } : {}),
        ...(storedInOpfs ? {} : { bytes }),
        ...(lastModified !== undefined ? { lastModified } : {}),
      });
      knownAssetBlobs.set(blob, asset.id);
    }

    let obsoleteOpfsIds: string[];
    try {
      obsoleteOpfsIds = await traceInputStorageAwait("idb.commit-workspace-and-assets", () => new Promise<string[]>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readwrite");
      const workspaceStore = transaction.objectStore(WORKSPACES);
      const assetStore = transaction.objectStore(ASSETS);
      let saveError: Error | null = null;
      const obsolete: string[] = [];
      let cursorRows = 0;
      const existingRequest = workspaceStore.get(document.metadata.id);
      traceInputStorageEvent("idb.commit.get-workspace", "start");

      existingRequest.onsuccess = () => {
        traceInputStorageEvent("idb.commit.get-workspace", "complete", { found: Boolean(existingRequest.result) });
        try {
          const rawExisting = existingRequest.result as InputWorkspaceDocumentAny | undefined;
          if (rawExisting) {
            assertInputWorkspaceRevisionIsCurrent(document, rawExisting, expectedStoredRevisionId);
          } else if (expectedStoredRevisionId !== undefined && expectedStoredRevisionId !== null) {
            throw new Error("پروژهٔ ذخیره‌شده دیگر در دسترس نیست؛ برای جلوگیری از بازنویسی اطلاعات، ذخیره انجام نشد.");
          }

          const workspacePut = workspaceStore.put(document);
          traceInputStorageEvent("idb.commit.put-workspace", "start");
          workspacePut.onsuccess = () => traceInputStorageEvent("idb.commit.put-workspace", "complete");
          workspacePut.onerror = () => traceInputStorageEvent("idb.commit.put-workspace", "error", { errorName: workspacePut.error?.name ?? "UnknownError", errorMessage: workspacePut.error?.message ?? "" });
          for (const [assetIndex, record] of recordsToWrite.entries()) {
            const assetPut = assetStore.put(record);
            traceInputStorageEvent("idb.commit.put-asset", "start", { assetIndex, bytes: record.bytes?.byteLength ?? record.blob?.size ?? null, storage: record.storage, hasBlob: Boolean(record.blob), hasBytes: Boolean(record.bytes) });
            assetPut.onsuccess = () => traceInputStorageEvent("idb.commit.put-asset", "complete", { assetIndex });
            assetPut.onerror = () => traceInputStorageEvent("idb.commit.put-asset", "error", { assetIndex, errorName: assetPut.error?.name ?? "UnknownError", errorMessage: assetPut.error?.message ?? "" });
          }

          const keep = new Set(document.assets.map(asset => asset.id));
          const cursorRequest = assetStore.index("workspaceId").openCursor(IDBKeyRange.only(document.metadata.id));
          traceInputStorageEvent("idb.commit.open-asset-cursor", "start");
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) {
              traceInputStorageEvent("idb.commit.asset-cursor-exhausted", "complete", { cursorRows });
              return;
            }
            cursorRows += 1;
            const stored = cursor.value as StoredInputAsset;
            if (!keep.has(stored.id)) {
              if (stored.storage === "opfs") obsolete.push(stored.id);
              cursor.delete();
            }
            cursor.continue();
          };
          cursorRequest.onerror = () => traceInputStorageEvent("idb.commit.open-asset-cursor", "error", { errorName: cursorRequest.error?.name ?? "UnknownError", errorMessage: cursorRequest.error?.message ?? "" });
        } catch (cause) {
          saveError = cause instanceof Error ? cause : new Error("Could not save input workspace.");
          traceInputStorageEvent("idb.commit.callback-error", "error", { errorName: saveError.name, errorMessage: saveError.message });
          transaction.abort();
        }
      };
      existingRequest.onerror = () => {
        saveError = existingRequest.error ?? new Error("Could not check the current workspace revision.");
        traceInputStorageEvent("idb.commit.get-workspace", "error", { errorName: saveError.name, errorMessage: saveError.message });
        transaction.abort();
      };
      transaction.oncomplete = () => {
        traceInputStorageEvent("idb.commit.transaction", "complete", { cursorRows, obsoleteCount: obsolete.length });
        resolve(obsolete);
      };
      transaction.onabort = () => {
        traceInputStorageEvent("idb.commit.transaction", "error", { phase: "abort", cursorRows, errorName: transaction.error?.name ?? "UnknownError", errorMessage: transaction.error?.message ?? "" });
        reject(saveError ?? inputStorageAbortError(transaction.error));
      };
      transaction.onerror = () => {
        traceInputStorageEvent("idb.commit.transaction", "error", { phase: "error", cursorRows, errorName: transaction.error?.name ?? "UnknownError", errorMessage: transaction.error?.message ?? "" });
      };
      }), { recordsToWrite: recordsToWrite.length });
    } catch (cause) {
      // If the metadata commit failed after OPFS writes, remove only files that
      // are still unreferenced. A concurrent tab's committed file is preserved.
      try {
        const committedAssets = await traceInputStorageAwait("idb.reconcile-after-failed-commit", () => new Promise<StoredInputAsset[]>((resolve, reject) => {
          const transaction = db.transaction([ASSETS], "readonly");
          const request = transaction.objectStore(ASSETS).index("workspaceId")
            .getAll(IDBKeyRange.only(document.metadata.id));
          let records: StoredInputAsset[] = [];
          request.onsuccess = () => { records = request.result as StoredInputAsset[]; };
          request.onerror = () => reject(request.error ?? new Error("Could not reconcile OPFS assets."));
          transaction.oncomplete = () => resolve(records);
          transaction.onerror = () => reject(transaction.error ?? new Error("Could not reconcile OPFS assets."));
          transaction.onabort = () => reject(transaction.error ?? new Error("OPFS reconciliation was aborted."));
        }));
        const committedOpfsIds = new Set(committedAssets.filter(asset => asset.storage === "opfs").map(asset => asset.id));
        for (const id of newlyWrittenOpfsIds) {
          if (!committedOpfsIds.has(id)) await traceInputStorageAwait("opfs.remove-uncommitted-asset", () => removeOpfsAsset(id));
        }
      } catch {
        // Keep any uncertain file rather than risk deleting a concurrent save.
      }
      throw cause;
    }

    try {
      // Reconcile writes against committed metadata. This also removes partial
      // OPFS files left by a failed write that safely fell back to IndexedDB.
      const committedAssets = await traceInputStorageAwait("idb.reconcile-committed-assets", () => new Promise<StoredInputAsset[]>((resolve, reject) => {
        const transaction = db.transaction([ASSETS], "readonly");
        const request = transaction.objectStore(ASSETS).index("workspaceId")
          .getAll(IDBKeyRange.only(document.metadata.id));
        let records: StoredInputAsset[] = [];
        request.onsuccess = () => { records = request.result as StoredInputAsset[]; };
        request.onerror = () => reject(request.error ?? new Error("Could not reconcile committed OPFS assets."));
        transaction.oncomplete = () => resolve(records);
        transaction.onerror = () => reject(transaction.error ?? new Error("Could not reconcile committed OPFS assets."));
        transaction.onabort = () => reject(transaction.error ?? new Error("OPFS reconciliation was aborted."));
      }));
      const committedOpfsIds = new Set(committedAssets.filter(asset => asset.storage === "opfs").map(asset => asset.id));
      for (const id of newlyWrittenOpfsIds) {
        if (!committedOpfsIds.has(id)) await traceInputStorageAwait("opfs.remove-uncommitted-asset", () => removeOpfsAsset(id));
      }
  
  
    } catch {
      // The metadata commit already succeeded; cleanup failure must not mark
      // the saved workspace as failed or risk deleting a referenced asset.
    }

    // Remove OPFS bytes only after the metadata transaction has committed.
    for (const id of obsoleteOpfsIds) await traceInputStorageAwait("opfs.remove-obsolete-asset", () => removeOpfsAsset(id));
    traceInputStorageEvent("save.complete", "info", {
      totalDurationMs: Math.round((inputStorageTraceNow() - saveStartedAt) * 100) / 100,
      recordsWritten: recordsToWrite.length,
      obsoleteAssetCount: obsoleteOpfsIds.length,
    });
  } catch (cause) {
    traceInputStorageEvent("save.failed", "error", {
      totalDurationMs: Math.round((inputStorageTraceNow() - saveStartedAt) * 100) / 100,
      errorName: cause instanceof Error ? cause.name : "UnknownError",
      errorMessage: cause instanceof Error ? cause.message : String(cause),
    });
    throw cause;
  } finally {
    db.close();
    traceInputStorageEvent("idb.close-database", "info");
  }
}



export type StoredInputWorkspaceSummary = {
  id: string;
  title: string;
  updatedAt: string;
  schemaVersion: number;
};

/** Lists valid local input workspaces without loading their binary assets. */
export async function listInputWorkspaces(): Promise<StoredInputWorkspaceSummary[]> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES], "readonly");
      const request = transaction.objectStore(WORKSPACES).getAll();
      request.onsuccess = () => {
        try {
          const summaries = (request.result as InputWorkspaceDocumentAny[])
            .map(raw => {
              const document = parseInputWorkspaceDocumentJson(JSON.stringify(raw));
              validateAnyDocument(document);
              return {
                id: document.metadata.id,
                title: document.metadata.title,
                updatedAt: document.metadata.updatedAt,
                schemaVersion: document.schemaVersion,
              };
            })
            .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
          resolve(summaries);
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error("Could not list input workspaces."));
        }
      };
      request.onerror = () => reject(request.error ?? new Error("Could not list input workspaces."));
      transaction.onerror = () => reject(transaction.error ?? new Error("Input workspace listing failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Input workspace listing was aborted."));
    });
  } finally {
    db.close();
  }
}

/**
 * Deletes one workspace and its asset metadata atomically. OPFS bytes are
 * removed only after IndexedDB confirms the metadata transaction committed.
 */
export async function deleteInputWorkspace(workspaceId: string): Promise<boolean> {
  const db = await openDatabase();
  let opfsIds: string[] = [];
  try {
    const deleted = await new Promise<boolean>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readwrite");
      const workspaceStore = transaction.objectStore(WORKSPACES);
      const assetStore = transaction.objectStore(ASSETS);
      let found = false;
      const workspaceRequest = workspaceStore.get(workspaceId);
      workspaceRequest.onsuccess = () => {
        if (!workspaceRequest.result) return;
        found = true;
        workspaceStore.delete(workspaceId);
        const assetsRequest = assetStore.index("workspaceId").getAll(IDBKeyRange.only(workspaceId));
        assetsRequest.onsuccess = () => {
          const assets = assetsRequest.result as StoredInputAsset[];
          opfsIds = assets.filter(asset => asset.storage === "opfs").map(asset => asset.id);
          for (const asset of assets) assetStore.delete(asset.id);
        };
        assetsRequest.onerror = () => {
          try { transaction.abort(); } catch { /* transaction may already be inactive */ }
        };
      };
      workspaceRequest.onerror = () => {
        try { transaction.abort(); } catch { /* transaction may already be inactive */ }
      };
      transaction.oncomplete = () => resolve(found);
      transaction.onerror = () => reject(transaction.error ?? new Error("Workspace deletion failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Workspace deletion was aborted."));
    });
    if (deleted) {
      for (const id of opfsIds) await removeOpfsAsset(id);
    }
    return deleted;
  } finally {
    db.close();
  }
}

/**
 * Removes only unreferenced OPFS files older than 24 hours. The age threshold
 * protects files being written by another tab before their metadata commits.
 * If directory iteration is unsupported, cleanup safely does nothing.
 */
export async function cleanupOrphanedOpfsAssets(): Promise<number> {
  const directory = await getOpfsAssetDirectory(false);
  if (!directory) return 0;
  const db = await openDatabase();
  let referencedIds = new Set<string>();
  try {
    referencedIds = await new Promise<Set<string>>((resolve, reject) => {
      const transaction = db.transaction([ASSETS], "readonly");
      const request = transaction.objectStore(ASSETS).getAll();
      request.onsuccess = () => {
        const records = request.result as StoredInputAsset[];
        resolve(new Set(records.filter(asset => asset.storage === "opfs").map(asset => asset.id)));
      };
      request.onerror = () => reject(request.error ?? new Error("Could not inspect OPFS references."));
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not inspect OPFS references."));
      transaction.onabort = () => reject(transaction.error ?? new Error("OPFS reference scan was aborted."));
    });
  } finally {
    db.close();
  }

  const iterable = directory as unknown as {
    entries?: () => AsyncIterableIterator<[string, { getFile?: () => Promise<File> }]>;
  };
  if (typeof iterable.entries !== "function") return 0;

  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  let removed = 0;
  for await (const [name, handle] of iterable.entries()) {
    let id: string;
    try { id = decodeURIComponent(name); } catch { continue; }
    if (referencedIds.has(id) || typeof handle.getFile !== "function") continue;
    try {
      const file = await handle.getFile();
      if (file.lastModified > 0 && file.lastModified < cutoff) {
        await directory.removeEntry(name);
        removed += 1;
      }
    } catch {
      // Keep uncertain entries; cleanup must never compromise committed data.
    }
  }
  return removed;
}



/** Loads a specific saved workspace and its original binary assets by identity. */
export async function loadInputWorkspaceById(workspaceId: string): Promise<{
  document: InputWorkspaceDocumentAny;
  blobs: Map<string, Blob>;
} | null> {
  const db = await openDatabase();
  try {
    const loaded = await new Promise<{ document: InputWorkspaceDocumentAny; assets: StoredInputAsset[] } | null>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readonly");
      const workspaceRequest = transaction.objectStore(WORKSPACES).get(workspaceId);
      let document: InputWorkspaceDocumentAny | null = null;
      let assets: StoredInputAsset[] = [];
      workspaceRequest.onsuccess = () => {
        try {
          if (!workspaceRequest.result) return;
          document = parseInputWorkspaceDocumentJson(JSON.stringify(workspaceRequest.result));
          validateAnyDocument(document);
          const assetRequest = transaction.objectStore(ASSETS).index("workspaceId")
            .getAll(IDBKeyRange.only(workspaceId));
          assetRequest.onsuccess = () => { assets = assetRequest.result as StoredInputAsset[]; };
          assetRequest.onerror = () => reject(assetRequest.error ?? new Error("Could not load saved input files."));
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error("Saved input workspace is invalid."));
        }
      };
      workspaceRequest.onerror = () => reject(workspaceRequest.error ?? new Error("Could not load selected input workspace."));
      transaction.oncomplete = () => {
        if (!document) resolve(null);
        else resolve({ document, assets });
      };
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not read selected input workspace."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Selected input workspace read was aborted."));
    });
    if (!loaded) return null;
    const blobs = new Map<string, Blob>();
    for (const asset of loaded.assets) {
      const blob = await readStoredInputAssetBlob(asset);
      if (!blob) throw new Error("یکی از فایل‌های فضای انتخاب‌شده فاقد دادهٔ اصلی است؛ اطلاعات ناقص نمایش داده نشد.");
      assertStoredInputAssetSize(asset, blob);
      if (asset.sha256) {
        const actualDigest = await digestStoredInputAsset(asset, blob);
        if (!actualDigest) {
          throw new Error("مرورگر امکان بررسی یکپارچگی فایل ذخیره‌شده را فراهم نمی‌کند؛ برای جلوگیری از استفادهٔ بدون کنترل، بارگذاری متوقف شد.");
        }
        if (actualDigest !== asset.sha256) {
          throw new Error("یک فایل از فضای انتخاب‌شده با اثر انگشت SHA-256 ثبت‌شده مطابقت ندارد؛ بارگذاری متوقف شد.");
        }
      }
      knownAssetBlobs.set(blob, asset.id);
      blobs.set(asset.id, blob);
    }
    return { document: loaded.document, blobs };
  } finally {
    db.close();
  }
}

/**
 * Loads one original binary asset by stable identity without reading every
 * other asset in the workspace. The workspace reference and stored asset
 * ownership are checked before any OPFS/Blob bytes are opened.
 */
export async function loadInputWorkspaceAssetById(
  workspaceId: string,
  assetId: string,
): Promise<Blob | null> {
  if (!workspaceId.trim() || !assetId.trim()) {
    throw new Error("Workspace and asset IDs must be non-empty.");
  }

  const db = await openDatabase();
  let loaded: { asset: StoredInputAsset } | null;
  try {
    loaded = await new Promise<{ asset: StoredInputAsset } | null>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readonly");
      const workspaceRequest = transaction.objectStore(WORKSPACES).get(workspaceId);
      let document: InputWorkspaceDocumentAny | null = null;
      let asset: StoredInputAsset | null = null;
      let failure: Error | null = null;

      const abortWith = (cause: unknown) => {
        failure = cause instanceof Error ? cause : new Error("Could not load the requested input asset.");
        try { transaction.abort(); } catch { /* Preserve the original failure. */ }
      };

      workspaceRequest.onsuccess = () => {
        try {
          if (!workspaceRequest.result) return;
          document = parseInputWorkspaceDocumentJson(JSON.stringify(workspaceRequest.result));
          validateAnyDocument(document);
          if (!document.assets.some(candidate => candidate.id === assetId)) {
            abortWith(new Error("The requested asset is not referenced by this workspace."));
            return;
          }

          const assetRequest = transaction.objectStore(ASSETS).get(assetId);
          assetRequest.onsuccess = () => {
            const candidate = assetRequest.result as StoredInputAsset | undefined;
            if (!candidate || candidate.workspaceId !== workspaceId || candidate.id !== assetId) {
              abortWith(new Error("The workspace references an asset whose stored ownership record is missing or inconsistent."));
              return;
            }
            asset = candidate;
          };
          assetRequest.onerror = () => abortWith(
            assetRequest.error ?? new Error("Could not read the requested input asset record."),
          );
        } catch (cause) {
          abortWith(cause);
        }
      };
      workspaceRequest.onerror = () => abortWith(
        workspaceRequest.error ?? new Error("Could not read the requested input workspace."),
      );

      transaction.oncomplete = () => {
        if (failure) reject(failure);
        else if (!document) resolve(null);
        else if (!asset) reject(new Error("The requested asset record was not available."));
        else resolve({ asset });
      };
      transaction.onerror = () => {
        if (failure) reject(failure);
        else reject(transaction.error ?? new Error("Input asset lookup failed."));
      };
      transaction.onabort = () => reject(failure ?? inputStorageAbortError(transaction.error));
    });
  } finally {
    db.close();
  }

  if (!loaded) return null;
  const blob = await readStoredInputAssetBlob(loaded.asset);
  assertStoredInputAssetSize(loaded.asset, blob);
  if (loaded.asset.sha256) {
    const actualDigest = await digestStoredInputAsset(loaded.asset, blob);
    if (!actualDigest) {
      throw new Error("The browser cannot verify the stored asset SHA-256 digest; loading was stopped.");
    }
    if (actualDigest !== loaded.asset.sha256) {
      throw new Error("The requested input asset does not match its stored SHA-256 digest; loading was stopped.");
    }
  }
  knownAssetBlobs.set(blob, loaded.asset.id);
  return blob;
}

/** Loads the most recently updated workspace and dispatches validation by schema version. */
export async function loadLatestInputWorkspaceAny(): Promise<{
  document: InputWorkspaceDocumentAny;
  blobs: Map<string, Blob>;
} | null> {
  const db = await openDatabase();
  try {
    const loaded = await new Promise<{ document: InputWorkspaceDocumentAny; assets: StoredInputAsset[] } | null>((resolve, reject) => {
      const transaction = db.transaction([WORKSPACES, ASSETS], "readonly");
      const workspaceRequest = transaction.objectStore(WORKSPACES).getAll();
      let document: InputWorkspaceDocumentAny | null = null;
      let assets: StoredInputAsset[] = [];

      workspaceRequest.onsuccess = () => {
        try {
          const documents = (workspaceRequest.result as Array<{ metadata?: { updatedAt?: string } }>)
            .filter(value => value && value.metadata && typeof value.metadata.updatedAt === "string");
          documents.sort((a, b) => Date.parse(b.metadata!.updatedAt!) - Date.parse(a.metadata!.updatedAt!));
          const raw = documents[0];
          if (!raw) return;
          document = parseInputWorkspaceDocumentJson(JSON.stringify(raw));
          validateAnyDocument(document);
          const assetRequest = transaction.objectStore(ASSETS).index("workspaceId")
            .getAll(IDBKeyRange.only(document.metadata.id));
          assetRequest.onsuccess = () => { assets = assetRequest.result as StoredInputAsset[]; };
          assetRequest.onerror = () => reject(assetRequest.error ?? new Error("Could not load saved input files."));
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error("Saved input workspace is invalid."));
        }
      };
      workspaceRequest.onerror = () => reject(workspaceRequest.error ?? new Error("Could not load saved input workspaces."));
      transaction.oncomplete = () => {
        if (!document) resolve(null);
        else resolve({ document, assets });
      };
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not read local input storage."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Input workspace read was aborted."));
    });

    if (!loaded) return null;
    const blobs = new Map<string, Blob>();
    for (const asset of loaded.assets) {
      const blob = await readStoredInputAssetBlob(asset);
      if (!blob) {
        throw new Error("یکی از فایل‌های پروژه فاقد دادهٔ اصلی است؛ بازیابی متوقف شد تا اطلاعات ناقص نمایش داده نشود.");
      }
      assertStoredInputAssetSize(asset, blob);
      if (asset.sha256) {
        const actualDigest = await digestStoredInputAsset(asset, blob);
        if (!actualDigest) {
          throw new Error("مرورگر امکان بررسی یکپارچگی فایل ذخیره‌شده را فراهم نمی‌کند؛ برای جلوگیری از استفادهٔ بدون کنترل، بارگذاری متوقف شد.");
        }
        if (actualDigest !== asset.sha256) {
          throw new Error("یک فایل ذخیره‌شده با اثر انگشت SHA-256 ثبت‌شده مطابقت ندارد؛ برای جلوگیری از استفاده از دادهٔ خراب، بارگذاری متوقف شد.");
        }
      }
      knownAssetBlobs.set(blob, asset.id);
      blobs.set(asset.id, blob);
    }
    return { document: loaded.document, blobs };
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
          validateAnyDocument(result);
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
          validateAnyDocument(targetDocument);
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
          validateAnyDocument(result);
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
