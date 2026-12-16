/**
 * Live V2 editor action orchestration.
 *
 * The transition lock and pending-save barrier are acquired before any
 * revision-checked storage action. Editor history is committed only after the
 * storage coordinator returns the persisted next revision.
 */
import {
  getInputWorkspaceEditorDocument,
  reduceInputWorkspaceEditorState,
  type InputWorkspaceEditorState,
} from "./editor-state";
import type { InputWorkspaceDocumentV2 } from "./schema-v2";
import type { InputWorkspacePersistence } from "./editor-persistence";
import type { InputWorkspaceV2Operation, InputWorkspaceV2OperationOptions } from "./operations-v2";

export type InputWorkspaceV2EditorAction =
  | {
      type: "operation";
      operation: InputWorkspaceV2Operation;
      operationOptions: InputWorkspaceV2OperationOptions;
    }
  | {
      type: "undo" | "redo";
      revisionId: string;
      updatedAt: string;
    };

export type InputWorkspaceV2EditorActionDependencies = {
  acquireTransitionLock: () => (() => void) | null;
  flushPendingSave: () => Promise<void>;
  getEditorState: () => InputWorkspaceEditorState | null;
  persistence: Pick<InputWorkspacePersistence, "runV2Operation" | "runV2HistoryRestore">;
  commitEditorState: (state: InputWorkspaceEditorState) => void;
};

export async function runInputWorkspaceV2EditorAction(
  action: InputWorkspaceV2EditorAction,
  dependencies: InputWorkspaceV2EditorActionDependencies,
): Promise<InputWorkspaceDocumentV2> {
  const releaseLock = dependencies.acquireTransitionLock();
  if (!releaseLock) {
    throw new Error("A workspace transition or active editor interaction prevents this V2 action.");
  }

  try {
    await dependencies.flushPendingSave();

    const state = dependencies.getEditorState();
    if (!state || state.mode !== "v2") {
      throw new Error("A V2 editor action requires an active schema-version 2 workspace.");
    }

    const currentDocument = getInputWorkspaceEditorDocument(state);
    if (currentDocument.schemaVersion !== 2) {
      throw new Error("The active V2 editor document has an invalid schema version.");
    }

    if (action.type === "operation") {
      const persisted = await dependencies.persistence.runV2Operation({
        workspaceId: currentDocument.metadata.id,
        operation: action.operation,
        operationOptions: action.operationOptions,
        flushPendingSave: dependencies.flushPendingSave,
      });
      const committed = reduceInputWorkspaceEditorState(state, {
        type: "commit-v2",
        document: persisted,
      });
      dependencies.commitEditorState(committed);
      return persisted;
    }

    if (action.type === "undo" && state.history.past.length === 0) {
      throw new Error("There is no V2 operation to undo.");
    }
    if (action.type === "redo" && state.history.future.length === 0) {
      throw new Error("There is no V2 operation to redo.");
    }

    const candidate = reduceInputWorkspaceEditorState(state, {
      type: action.type === "undo" ? "undo-v2" : "redo-v2",
      revisionId: action.revisionId,
      updatedAt: action.updatedAt,
    });
    if (candidate.mode !== "v2") {
      throw new Error("V2 history transition unexpectedly changed editor mode.");
    }

    const persisted = await dependencies.persistence.runV2HistoryRestore({
      workspaceId: currentDocument.metadata.id,
      targetDocument: candidate.history.present,
      flushPendingSave: dependencies.flushPendingSave,
    });

    if (persisted.revision.id !== candidate.history.present.revision.id
      || persisted.revision.parentRevisionId !== currentDocument.revision.id) {
      throw new Error("Persisted V2 history revision does not match the requested editor transition.");
    }

    dependencies.commitEditorState(candidate);
    return persisted;
  } finally {
    releaseLock();
  }
}
