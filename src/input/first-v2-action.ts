/**
 * Orchestrates the first V1 -> V2 action without exposing partially migrated
 * editor state. The caller supplies a synchronous transition lock so UI input
 * is blocked from the initial flush through the final in-memory commit.
 */
import {
  createInputWorkspaceEditorStateV2,
  getInputWorkspaceEditorDocument,
  reduceInputWorkspaceEditorState,
  type InputWorkspaceEditorState,
} from "./editor-state";
import type { InputWorkspacePersistence } from "./editor-persistence";
import {
  migrateInputWorkspaceV1ToV2,
  type InputWorkspaceDocumentV1,
  type InputWorkspaceDocumentV2,
  type InputWorkspaceMigrationOptionsV1ToV2,
} from "./schema-v2";
import {
  applyInputWorkspaceV2Operation,
  type InputWorkspaceV2Operation,
  type InputWorkspaceV2OperationOptions,
} from "./operations-v2";

export type FirstV2ActionSnapshot = {
  document: InputWorkspaceDocumentV1;
  blobs: Map<string, Blob>;
};

export type RunFirstV2ActionOptions = {
  operation: InputWorkspaceV2Operation;
  migrationOptions: InputWorkspaceMigrationOptionsV1ToV2;
  operationOptions: InputWorkspaceV2OperationOptions;
};

export type FirstV2ActionDependencies = {
  acquireTransitionLock: () => (() => void) | null;
  flushPendingSave: () => Promise<void>;
  getEditorState: () => InputWorkspaceEditorState | null;
  getLatestSnapshot: () => FirstV2ActionSnapshot;
  persistence: Pick<InputWorkspacePersistence, "runFirstV2Action">;
  commitEditorState: (state: InputWorkspaceEditorState) => void;
  commitBlobs: (blobs: Map<string, Blob>) => void;
};

/**
 * The V1 snapshot is captured only after the first flush while the transition
 * lock is held. Persistence performs its own second flush inside the same FIFO
 * coordinator; with editing locked, that flush cannot observe a newer V1 edit.
 *
 * The migrated pre-operation document becomes the initial V2 history state,
 * making the very first V2 operation undoable. In-memory state changes only
 * after the atomic storage migration+operation succeeds.
 */
export async function runInputWorkspaceFirstV2Action(
  options: RunFirstV2ActionOptions,
  dependencies: FirstV2ActionDependencies,
): Promise<InputWorkspaceDocumentV2> {
  const releaseLock = dependencies.acquireTransitionLock();
  if (!releaseLock) {
    throw new Error("A workspace transition is already in progress.");
  }

  try {
    await dependencies.flushPendingSave();

    const state = dependencies.getEditorState();
    if (!state || state.mode !== "v1") {
      throw new Error("The first V2-only action requires an active V1 editor.");
    }

    const snapshot = dependencies.getLatestSnapshot();
    const currentDocument = getInputWorkspaceEditorDocument(state);
    if (currentDocument.schemaVersion !== 1
      || currentDocument.revision.id !== snapshot.document.revision.id) {
      throw new Error("The editor changed while preparing the first V2 action; no migration was attempted.");
    }

    const migrated = migrateInputWorkspaceV1ToV2(snapshot.document, options.migrationOptions);
    // Validate the requested operation locally before any persistent mutation.
    applyInputWorkspaceV2Operation(migrated, options.operation, options.operationOptions);

    const persisted = await dependencies.persistence.runFirstV2Action({
      workspaceId: snapshot.document.metadata.id,
      operation: options.operation,
      migrationOptions: options.migrationOptions,
      operationOptions: options.operationOptions,
      flushPendingSave: dependencies.flushPendingSave,
    });

    // The returned persisted revision is committed on top of the exact
    // migrated snapshot, preserving undo of this first operation.
    const initialV2 = createInputWorkspaceEditorStateV2(migrated);
    const committedV2 = reduceInputWorkspaceEditorState(initialV2, {
      type: "commit-v2",
      document: persisted,
    });
    dependencies.commitBlobs(snapshot.blobs);
    dependencies.commitEditorState(committedV2);
    return persisted;
  } finally {
    releaseLock();
  }
}
