import {
  applyStoredInputWorkspaceV2Action,
  applyStoredInputWorkspaceV2Operation,
  applyStoredInputWorkspaceV2HistoryRestore,
  createInputWorkspaceSaveQueue,
  loadLatestInputWorkspaceAny,
  loadInputWorkspaceById,
  saveInputWorkspaceAny,
} from "./storage";
import type { InputWorkspaceDocumentAny, InputWorkspaceDocumentV2, InputWorkspaceMigrationOptionsV1ToV2 } from "./schema-v2";
import type { InputWorkspaceV2Operation, InputWorkspaceV2OperationOptions } from "./operations-v2";

export type LoadedInputWorkspaceAny = {
  document: InputWorkspaceDocumentAny;
  blobs: Map<string, Blob>;
};

export type InputWorkspacePersistenceDependencies = {
  load: () => Promise<LoadedInputWorkspaceAny | null>;
  loadById?: (workspaceId: string) => Promise<LoadedInputWorkspaceAny | null>;
  save: (
    document: InputWorkspaceDocumentAny,
    blobs: Map<string, Blob>,
    expectedStoredRevisionId: string | null | undefined,
  ) => Promise<void>;
  applyStoredV2Action: (
    workspaceId: string,
    expectedStoredRevisionId: string,
    operation: InputWorkspaceV2Operation,
    migrationOptions: InputWorkspaceMigrationOptionsV1ToV2,
    operationOptions: InputWorkspaceV2OperationOptions,
  ) => Promise<InputWorkspaceDocumentV2>;
  applyStoredV2Operation: (
    workspaceId: string,
    expectedStoredRevisionId: string,
    operation: InputWorkspaceV2Operation,
    operationOptions: InputWorkspaceV2OperationOptions,
  ) => Promise<InputWorkspaceDocumentV2>;
  applyStoredV2HistoryRestore: (
    workspaceId: string,
    expectedStoredRevisionId: string,
    targetDocument: InputWorkspaceDocumentV2,
  ) => Promise<InputWorkspaceDocumentV2>;
};

export type RunV2HistoryRestoreInput = {
  workspaceId: string;
  targetDocument: InputWorkspaceDocumentV2;
  /** Flush component debounce and in-flight writes before revision-checked Undo/Redo. */
  flushPendingSave: () => Promise<void>;
};

export type RunFirstV2ActionInput = {
  workspaceId: string;
  operation: InputWorkspaceV2Operation;
  migrationOptions: InputWorkspaceMigrationOptionsV1ToV2;
  operationOptions: InputWorkspaceV2OperationOptions;
  /**
   * The editor must cancel its pending debounce and enqueue/await the latest
   * local save through this same coordinator before migration is attempted.
   */
  flushPendingSave: () => Promise<void>;
};

export type RunV2OperationInput = {
  workspaceId: string;
  operation: InputWorkspaceV2Operation;
  operationOptions: InputWorkspaceV2OperationOptions;
  /** Flush component debounce and in-flight writes before applying the revision-checked operation. */
  flushPendingSave: () => Promise<void>;
};

const INPUT_AUTOSAVE_TRACE_PREFIX = "[civil-input-autosave-trace]";
let inputAutosaveTraceSequence = 0;
function isInputAutosaveTraceEnabled(): boolean {
  try {
    return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("inputStorageTrace") === "1";
  } catch { return false; }
}
function traceInputAutosave(stage: string, phase: "start" | "complete" | "error" | "info", details: Record<string, unknown> = {}): void {
  if (!isInputAutosaveTraceEnabled()) return;
  console.info(INPUT_AUTOSAVE_TRACE_PREFIX, JSON.stringify({
    sequence: ++inputAutosaveTraceSequence, timestamp: new Date().toISOString(), stage, phase, ...details,
  }));
}
function autosaveTraceNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

const defaultDependencies: InputWorkspacePersistenceDependencies = {
  load: loadLatestInputWorkspaceAny,
  loadById: loadInputWorkspaceById,
  save: saveInputWorkspaceAny,
  applyStoredV2Action: applyStoredInputWorkspaceV2Action,
  applyStoredV2Operation: applyStoredInputWorkspaceV2Operation,
  applyStoredV2HistoryRestore: applyStoredInputWorkspaceV2HistoryRestore,
};

/**
 * Coordinates version-aware storage access and first-use V2 migration.
 *
 * The coordinator owns one FIFO queue and the last successfully committed
 * revision ID. It deliberately does not own UI state or debounce timers:
 * callers must explicitly flush any pending debounced edit before requesting
 * a V2-only operation.
 */
export function createInputWorkspacePersistence(
  dependencies: InputWorkspacePersistenceDependencies = defaultDependencies,
) {
  const enqueue = createInputWorkspaceSaveQueue();
  let expectedStoredRevisionId: string | null | undefined;

  async function load(): Promise<LoadedInputWorkspaceAny | null> {
    const saved = await dependencies.load();
    expectedStoredRevisionId = saved?.document.revision.id ?? null;
    return saved;
  }



  async function loadById(workspaceId: string): Promise<LoadedInputWorkspaceAny | null> {
    const loadSelected = dependencies.loadById ?? defaultDependencies.loadById;
    if (!loadSelected) throw new Error("Loading a selected workspace is not configured.");
    const saved = await loadSelected(workspaceId);
    expectedStoredRevisionId = saved?.document.revision.id ?? null;
    return saved;
  }

  function save(
    document: InputWorkspaceDocumentAny,
    blobs: Map<string, Blob>,
  ): Promise<void> {
    const queuedAt = autosaveTraceNow();
    const snapshot = {
      revisionId: document.revision.id, parentRevisionId: document.revision.parentRevisionId ?? null,
      schemaVersion: document.schemaVersion, itemCount: document.items.length, assetCount: document.assets.length,
      blobCount: blobs.size, totalBlobBytes: Array.from(blobs.values()).reduce((n, blob) => n + blob.size, 0),
      expectedStoredRevisionId: expectedStoredRevisionId ?? null,
    };
    traceInputAutosave("queue.enqueue", "info", snapshot);
    return enqueue(async () => {
      const startedAt = autosaveTraceNow();
      traceInputAutosave("queue.start", "start", {
        ...snapshot, queueWaitMs: Math.round((startedAt - queuedAt) * 100) / 100,
      });
      traceInputAutosave("persistence.save", "start", snapshot);
      try {
        await dependencies.save(document, blobs, expectedStoredRevisionId);
        expectedStoredRevisionId = document.revision.id;
        traceInputAutosave("persistence.save", "complete", {
          ...snapshot, durationMs: Math.round((autosaveTraceNow() - startedAt) * 100) / 100,
          committedRevisionId: expectedStoredRevisionId,
        });
        traceInputAutosave("queue.finish", "complete", {
          revisionId: document.revision.id, totalDurationMs: Math.round((autosaveTraceNow() - queuedAt) * 100) / 100,
        });
      } catch (cause) {
        traceInputAutosave("persistence.save", "error", {
          ...snapshot, durationMs: Math.round((autosaveTraceNow() - startedAt) * 100) / 100,
          errorName: cause instanceof Error ? cause.name : "UnknownError",
          errorMessage: cause instanceof Error ? cause.message : String(cause),
        });
        traceInputAutosave("queue.finish", "error", {
          revisionId: document.revision.id, totalDurationMs: Math.round((autosaveTraceNow() - queuedAt) * 100) / 100,
        });
        throw cause;
      }
    });
  }

  async function runV2Operation(input: RunV2OperationInput): Promise<InputWorkspaceDocumentV2> {
    await input.flushPendingSave();
    return enqueue(async () => {
      if (typeof expectedStoredRevisionId !== "string" || expectedStoredRevisionId.length === 0) {
        throw new Error("The workspace must be loaded and committed before a V2 operation.");
      }
      const result = await dependencies.applyStoredV2Operation(
        input.workspaceId,
        expectedStoredRevisionId,
        input.operation,
        input.operationOptions,
      );
      expectedStoredRevisionId = result.revision.id;
      return result;
    });
  }

  async function runV2HistoryRestore(input: RunV2HistoryRestoreInput): Promise<InputWorkspaceDocumentV2> {
    await input.flushPendingSave();
    return enqueue(async () => {
      if (typeof expectedStoredRevisionId !== "string" || expectedStoredRevisionId.length === 0) {
        throw new Error("The workspace must be loaded and committed before V2 Undo/Redo.");
      }
      const result = await dependencies.applyStoredV2HistoryRestore(
        input.workspaceId,
        expectedStoredRevisionId,
        input.targetDocument,
      );
      expectedStoredRevisionId = result.revision.id;
      return result;
    });
  }

  async function runFirstV2Action(input: RunFirstV2ActionInput): Promise<InputWorkspaceDocumentV2> {
    await input.flushPendingSave();
    return enqueue(async () => {
      if (typeof expectedStoredRevisionId !== "string" || expectedStoredRevisionId.length === 0) {
        throw new Error("The workspace must be successfully saved before its first V2-only action.");
      }
      const result = await dependencies.applyStoredV2Action(
        input.workspaceId,
        expectedStoredRevisionId,
        input.operation,
        input.migrationOptions,
        input.operationOptions,
      );
      expectedStoredRevisionId = result.revision.id;
      return result;
    });
  }

  return {
    load,
    loadById,
    save,
    runFirstV2Action,
    runV2Operation,
    runV2HistoryRestore,
    getExpectedStoredRevisionId: () => expectedStoredRevisionId,
  };
}

export type PendingInputWorkspaceSaveSnapshot = {
  document: InputWorkspaceDocumentAny;
  blobs: Map<string, Blob>;
};

export type PendingInputWorkspaceSaveFlusherDependencies = {
  cancelDebounce: () => void;
  getLatestSnapshot: () => PendingInputWorkspaceSaveSnapshot;
  getPendingSave: () => Promise<void> | null;
  getExpectedStoredRevisionId: () => string | null | undefined;
  save: (document: InputWorkspaceDocumentAny, blobs: Map<string, Blob>) => Promise<void>;
};

/**
 * Creates an explicit barrier for a component-owned debounce timer.
 * It cancels the timer, waits for the latest already-started save, then reads
 * the newest editor snapshot and persists it if that revision is not committed.
 * Save failures are deliberately propagated so first-use migration cannot run.
 */
export function createInputWorkspacePendingSaveFlusher(
  dependencies: PendingInputWorkspaceSaveFlusherDependencies,
): () => Promise<void> {
  return async () => {
    const flushStartedAt = autosaveTraceNow();
    traceInputAutosave("flush.start", "start");
    try {
      dependencies.cancelDebounce();
      const pending = dependencies.getPendingSave();
      if (pending) {
        traceInputAutosave("flush.wait-pending-save", "start");
        await pending;
        traceInputAutosave("flush.wait-pending-save", "complete", {
          durationMs: Math.round((autosaveTraceNow() - flushStartedAt) * 100) / 100,
        });
      }
      let iteration = 0;
      while (true) {
        iteration += 1;
        const latest = dependencies.getLatestSnapshot();
        const expected = dependencies.getExpectedStoredRevisionId();
        if (expected === latest.document.revision.id) {
          traceInputAutosave("flush.complete", "complete", {
            iterations: iteration, revisionId: latest.document.revision.id,
            durationMs: Math.round((autosaveTraceNow() - flushStartedAt) * 100) / 100,
          });
          return;
        }
        traceInputAutosave("flush.save-latest-snapshot", "start", {
          iteration, revisionId: latest.document.revision.id, expectedStoredRevisionId: expected ?? null,
          blobCount: latest.blobs.size, itemCount: latest.document.items.length, assetCount: latest.document.assets.length,
        });
        await dependencies.save(latest.document, latest.blobs);
        dependencies.cancelDebounce();
        const current = dependencies.getLatestSnapshot();
        if (dependencies.getExpectedStoredRevisionId() === current.document.revision.id) {
          traceInputAutosave("flush.complete", "complete", {
            iterations: iteration, revisionId: current.document.revision.id,
            durationMs: Math.round((autosaveTraceNow() - flushStartedAt) * 100) / 100,
          });
          return;
        }
      }
    } catch (cause) {
      traceInputAutosave("flush.error", "error", {
        durationMs: Math.round((autosaveTraceNow() - flushStartedAt) * 100) / 100,
        errorName: cause instanceof Error ? cause.name : "UnknownError",
        errorMessage: cause instanceof Error ? cause.message : String(cause),
      });
      throw cause;
    }
  };
}

export type InputWorkspacePersistence = ReturnType<typeof createInputWorkspacePersistence>;
