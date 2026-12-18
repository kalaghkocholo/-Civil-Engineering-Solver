/**
 * Local IndexedDB sidecar for recognition hypotheses and human review decisions.
 *
 * Recognition data is stored separately from the source workspace. Each record
 * is keyed by the exact workspace/revision pair, so it can never be silently
 * rebound to a newer canvas revision.
 */
import type { InputWorkspaceDocumentAny } from "./schema-v2";
import {
  MAX_RECOGNITION_RESULT_JSON_BYTES,
  type RecognitionResultSet,
} from "./recognition-schema";
import {
  assertRecognitionResultSetCurrent,
  inspectRecognitionResultSetForSource,
} from "./recognition-session";

const DATABASE = "civil-recognition-sessions";
const DATABASE_VERSION = 1;
const STORE = "sessions";

type StoredRecognitionSession = {
  workspaceId: string;
  inputRevisionId: string;
  resultSet: RecognitionResultSet;
  updatedAt: string;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    if (typeof indexedDB === "undefined") {
      fail(new Error("ذخیره‌سازی محلی نتایج تشخیص در این مرورگر در دسترس نیست."));
      return;
    }
    const request = indexedDB.open(DATABASE, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: ["workspaceId", "inputRevisionId"] });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      resolve(db);
    };
    request.onerror = () => fail(request.error ?? new Error("بازکردن فضای ذخیره‌سازی نتایج تشخیص ناموفق بود."));
    request.onblocked = () => fail(new Error("ذخیره‌سازی نتایج تشخیص در برگهٔ دیگری مشغول است؛ آن برگه را ببندید و دوباره تلاش کنید."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("خواندن رکورد نتایج تشخیص ناموفق بود."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("تراکنش ذخیره‌سازی نتایج تشخیص لغو شد."));
    transaction.onerror = () => reject(transaction.error ?? new Error("تراکنش ذخیره‌سازی نتایج تشخیص ناموفق بود."));
  });
}

/** Load only the sidecar belonging to this exact source revision. */
export async function loadRecognitionResultSetForSource(
  source: InputWorkspaceDocumentAny,
): Promise<RecognitionResultSet | null> {
  const db = await openDatabase();
  try {
    const transaction = db.transaction(STORE, "readonly");
    const done = transactionDone(transaction);
    const record = await requestResult(
      transaction.objectStore(STORE).get([source.metadata.id, source.revision.id]) as IDBRequest<StoredRecognitionSession | undefined>,
    );
    await done;
    if (!record) return null;
    const inspection = inspectRecognitionResultSetForSource(record.resultSet, source);
    if (inspection.status !== "current") {
      throw new Error("رکورد ذخیره‌شدهٔ تشخیص با نسخهٔ فعلی بوم منطبق یا معتبر نیست؛ برای جلوگیری از استفادهٔ اشتباه بارگذاری نشد.");
    }
    return record.resultSet;
  } finally {
    db.close();
  }
}

/** Save a reviewed result set without changing the source workspace document. */
export async function saveRecognitionResultSetForSource(
  resultSet: RecognitionResultSet,
  source: InputWorkspaceDocumentAny,
): Promise<void> {
  assertRecognitionResultSetCurrent(resultSet, source);
  const serialized = JSON.stringify(resultSet);
  if (new TextEncoder().encode(serialized).byteLength > MAX_RECOGNITION_RESULT_JSON_BYTES) {
    throw new Error("نتایج تشخیص از سقف ۱۰ مگابایت بیشتر است و ذخیره نشد.");
  }

  const db = await openDatabase();
  try {
    const transaction = db.transaction(STORE, "readwrite");
    const done = transactionDone(transaction);
    const record: StoredRecognitionSession = {
      workspaceId: source.metadata.id,
      inputRevisionId: source.revision.id,
      resultSet,
      updatedAt: new Date().toISOString(),
    };
    transaction.objectStore(STORE).put(record);
    await done;
  } finally {
    db.close();
  }
}
