/**
 * Discriminated editor state for the V1/V2 input workspace.
 *
 * This module only coordinates in-memory editor state. It does not load or
 * save storage, trigger migration, persist selection, or infer FEM semantics.
 */
import type { InputWorkspaceDocumentV1, InputWorkspaceDocumentV2 } from "./schema-v2";
import {
  commitInputWorkspaceV2History,
  createInputWorkspaceV2History,
  redoInputWorkspaceV2History,
  undoInputWorkspaceV2History,
  type InputWorkspaceV2History,
} from "./operations-v2";

export const INPUT_WORKSPACE_EDITOR_HISTORY_LIMIT = 40;

export type InputWorkspaceEditorStateV1 = {
  mode: "v1";
  document: InputWorkspaceDocumentV1;
  past: InputWorkspaceDocumentV1[];
  future: InputWorkspaceDocumentV1[];
};

export type InputWorkspaceEditorStateV2 = {
  mode: "v2";
  history: InputWorkspaceV2History;
};

export type InputWorkspaceEditorState =
  | InputWorkspaceEditorStateV1
  | InputWorkspaceEditorStateV2;

export type InputWorkspaceEditorAction =
  | { type: "load-v1"; document: InputWorkspaceDocumentV1 }
  | { type: "load-v2"; document: InputWorkspaceDocumentV2 }
  | { type: "commit-v1"; document: InputWorkspaceDocumentV1 }
  | { type: "commit-v2"; document: InputWorkspaceDocumentV2 }
  | { type: "undo-v1"; revisionId: string; updatedAt: string }
  | { type: "redo-v1"; revisionId: string; updatedAt: string }
  | { type: "undo-v2"; revisionId: string; updatedAt: string }
  | { type: "redo-v2"; revisionId: string; updatedAt: string };

function assertV1Document(document: InputWorkspaceDocumentV1): void {
  if (document.schemaVersion !== 1) {
    throw new Error("V1 editor state only accepts schema-version 1 documents.");
  }
}

function assertV2Document(document: InputWorkspaceDocumentV2): void {
  if (document.schemaVersion !== 2) {
    throw new Error("V2 editor state only accepts schema-version 2 documents.");
  }
}

export function createInputWorkspaceEditorStateV1(
  document: InputWorkspaceDocumentV1,
): InputWorkspaceEditorStateV1 {
  assertV1Document(document);
  return { mode: "v1", document, past: [], future: [] };
}

export function createInputWorkspaceEditorStateV2(
  document: InputWorkspaceDocumentV2,
): InputWorkspaceEditorStateV2 {
  assertV2Document(document);
  return { mode: "v2", history: createInputWorkspaceV2History(document) };
}

export function getInputWorkspaceEditorDocument(
  state: InputWorkspaceEditorState,
): InputWorkspaceDocumentV1 | InputWorkspaceDocumentV2 {
  return state.mode === "v1" ? state.document : state.history.present;
}

/**
 * Returns the exact active editor document for read-only Civil AI context.
 * Identity and schema checks prevent a stale or mismatched document from
 * being exposed when the editor mode changes or a revision is being replaced.
 */
export function getInputWorkspaceEditorDocumentForCanvasAI(
  state: InputWorkspaceEditorState | null,
  latestDocument: InputWorkspaceDocumentV1 | InputWorkspaceDocumentV2 | null,
): InputWorkspaceDocumentV1 | InputWorkspaceDocumentV2 | null {
  if (!state || !latestDocument) return null;
  const activeDocument = getInputWorkspaceEditorDocument(state);
  if (activeDocument !== latestDocument) return null;
  const expectedSchemaVersion = state.mode === "v1" ? 1 : 2;
  return latestDocument.schemaVersion === expectedSchemaVersion ? latestDocument : null;
}

/**
 * Loads a document into the matching versioned editor mode, or commits a new
 * document only when its schema matches the active mode. A load never migrates.
 */
export function reduceInputWorkspaceEditorState(
  state: InputWorkspaceEditorState | null,
  action: InputWorkspaceEditorAction,
): InputWorkspaceEditorState {
  switch (action.type) {
    case "load-v1":
      return createInputWorkspaceEditorStateV1(action.document);

    case "load-v2":
      return createInputWorkspaceEditorStateV2(action.document);

    case "commit-v1": {
      assertV1Document(action.document);
      if (!state || state.mode !== "v1") {
        throw new Error("A V1 document cannot be committed while the editor is not in V1 mode.");
      }
      return {
        mode: "v1",
        document: action.document,
        past: [...state.past, state.document].slice(-INPUT_WORKSPACE_EDITOR_HISTORY_LIMIT),
        future: [],
      };
    }

    case "commit-v2": {
      assertV2Document(action.document);
      if (!state || state.mode !== "v2") {
        throw new Error("A V2 document cannot be committed while the editor is not in V2 mode.");
      }
      return {
        mode: "v2",
        history: commitInputWorkspaceV2History(state.history, action.document),
      };
    }

    case "undo-v1": {
      if (!state || state.mode !== "v1") {
        throw new Error("V1 undo is only available while the editor is in V1 mode.");
      }
      if (!state.past.length) return state;
      if (!action.revisionId.trim() || !Number.isFinite(Date.parse(action.updatedAt))) {
        throw new Error("V1 undo requires a new revision ID and valid timestamp.");
      }
      const target = state.past[state.past.length - 1];
      return {
        mode: "v1",
        document: {
          ...target,
          metadata: { ...target.metadata, updatedAt: action.updatedAt },
          revision: {
            id: action.revisionId,
            number: state.document.revision.number + 1,
            parentRevisionId: state.document.revision.id,
          },
        },
        past: state.past.slice(0, -1),
        future: [state.document, ...state.future],
      };
    }

    case "redo-v1": {
      if (!state || state.mode !== "v1") {
        throw new Error("V1 redo is only available while the editor is in V1 mode.");
      }
      if (!state.future.length) return state;
      if (!action.revisionId.trim() || !Number.isFinite(Date.parse(action.updatedAt))) {
        throw new Error("V1 redo requires a new revision ID and valid timestamp.");
      }
      const target = state.future[0];
      return {
        mode: "v1",
        document: {
          ...target,
          metadata: { ...target.metadata, updatedAt: action.updatedAt },
          revision: {
            id: action.revisionId,
            number: state.document.revision.number + 1,
            parentRevisionId: state.document.revision.id,
          },
        },
        past: [...state.past, state.document].slice(-INPUT_WORKSPACE_EDITOR_HISTORY_LIMIT),
        future: state.future.slice(1),
      };
    }

    case "undo-v2": {
      if (!state || state.mode !== "v2") {
        throw new Error("V2 undo is only available while the editor is in V2 mode.");
      }
      return {
        mode: "v2",
        history: undoInputWorkspaceV2History(state.history, {
          revisionId: action.revisionId,
          updatedAt: action.updatedAt,
        }),
      };
    }

    case "redo-v2": {
      if (!state || state.mode !== "v2") {
        throw new Error("V2 redo is only available while the editor is in V2 mode.");
      }
      return {
        mode: "v2",
        history: redoInputWorkspaceV2History(state.history, {
          revisionId: action.revisionId,
          updatedAt: action.updatedAt,
        }),
      };
    }
  }
}
