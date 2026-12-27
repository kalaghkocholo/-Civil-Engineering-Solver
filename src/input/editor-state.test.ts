import { describe, expect, it } from "vitest";
import {
  createInputWorkspaceEditorStateV1,
  createInputWorkspaceEditorStateV2,
  getInputWorkspaceEditorDocument,
  getInputWorkspaceEditorDocumentForCanvasAI,
  reduceInputWorkspaceEditorState,
} from "./editor-state";
import {
  applyInputWorkspaceV2Operation,
} from "./operations-v2";
import {
  migrateInputWorkspaceV1ToV2,
  type InputWorkspaceDocumentV1,
} from "./schema-v2";

const baseV1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "editor-state-workspace",
    title: "Editor state",
    createdAt: "2026-12-16T08:00:00.000Z",
    updatedAt: "2026-12-16T08:00:00.000Z",
  },
  revision: { id: "editor-v1-r1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [
    { id: "item-a", kind: "text", sequence: 10, createdAt: "2026-12-16T08:00:01.000Z", position: { x: 1, y: 2 }, text: "A" },
    { id: "item-b", kind: "text", sequence: 2, createdAt: "2026-12-16T08:00:02.000Z", position: { x: 3, y: 4 }, text: "B" },
  ],
  assets: [],
});

const baseV2 = () => migrateInputWorkspaceV1ToV2(baseV1(), {
  revisionId: "editor-v2-r2",
  updatedAt: "2026-12-16T08:01:00.000Z",
});

describe("discriminated input workspace editor state", () => {
  it("loads V1 as V1 without migration or content changes", () => {
    const source = baseV1();
    const snapshot = structuredClone(source);
    const state = reduceInputWorkspaceEditorState(null, { type: "load-v1", document: source });

    expect(state.mode).toBe("v1");
    expect(getInputWorkspaceEditorDocument(state)).toEqual(snapshot);
    expect(source).toEqual(snapshot);
    expect(state.mode === "v1" ? state.past : []).toEqual([]);
    expect(state.mode === "v1" ? state.future : []).toEqual([]);
  });

  it("loads V2 into its native history without flattening V2 fields", () => {
    const source = baseV2();
    const state = createInputWorkspaceEditorStateV2(source);

    expect(state.mode).toBe("v2");
    expect(state.history).toEqual({ past: [], present: source, future: [] });
    expect(getInputWorkspaceEditorDocument(state)).toEqual(source);
    expect(state.history.present.zOrder).toEqual(["item-a", "item-b"]);
    expect(state.history.present.groups).toEqual([]);
    expect(state.history.present.provenance).toEqual([]);
  });

  it("exposes only the exact active V1 or V2 document to the read-only Canvas AI bridge", () => {
    const v1 = baseV1();
    const v1State = createInputWorkspaceEditorStateV1(v1);
    expect(getInputWorkspaceEditorDocumentForCanvasAI(v1State, v1)).toBe(v1);

    const v2 = baseV2();
    const v2State = createInputWorkspaceEditorStateV2(v2);
    expect(getInputWorkspaceEditorDocumentForCanvasAI(v2State, v2)).toBe(v2);

    expect(getInputWorkspaceEditorDocumentForCanvasAI(v2State, v1)).toBeNull();
    expect(getInputWorkspaceEditorDocumentForCanvasAI(v2State, { ...v2 })).toBeNull();
    expect(getInputWorkspaceEditorDocumentForCanvasAI(null, v1)).toBeNull();
    expect(getInputWorkspaceEditorDocumentForCanvasAI(v1State, null)).toBeNull();
  });

  it("commits V1 snapshots only in V1 mode and clears redo history", () => {
    const first = baseV1();
    const state = createInputWorkspaceEditorStateV1(first);
    const second: InputWorkspaceDocumentV1 = {
      ...first,
      metadata: { ...first.metadata, title: "Edited" },
      revision: { id: "editor-v1-r2", number: 2, parentRevisionId: first.revision.id },
    };
    const committed = reduceInputWorkspaceEditorState(state, { type: "commit-v1", document: second });

    expect(committed.mode).toBe("v1");
    if (committed.mode !== "v1") throw new Error("Expected V1 state.");
    expect(committed.document).toEqual(second);
    expect(committed.past).toEqual([first]);
    expect(committed.future).toEqual([]);
    expect(first.metadata.title).toBe("Editor state");
  });

  it("commits V2 through the V2 history contract and preserves its full document", () => {
    const first = baseV2();
    const state = createInputWorkspaceEditorStateV2(first);
    const second = applyInputWorkspaceV2Operation(first, {
      type: "set-z-order",
      itemIds: ["item-b", "item-a"],
    }, { revisionId: "editor-v2-r3", updatedAt: "2026-12-16T08:02:00.000Z" });
    const committed = reduceInputWorkspaceEditorState(state, { type: "commit-v2", document: second });

    expect(committed.mode).toBe("v2");
    if (committed.mode !== "v2") throw new Error("Expected V2 state.");
    expect(committed.history.past).toEqual([first]);
    expect(committed.history.present).toEqual(second);
    expect(committed.history.present.zOrder).toEqual(["item-b", "item-a"]);
    expect(committed.history.present.schemaVersion).toBe(2);
  });


  it("undoes and redoes V1 snapshots as new revisions", () => {
    const first = baseV1();
    const second: InputWorkspaceDocumentV1 = {
      ...first,
      metadata: { ...first.metadata, title: "Edited" },
      revision: { id: "editor-v1-r2", number: 2, parentRevisionId: first.revision.id },
    };
    const committed = reduceInputWorkspaceEditorState(
      createInputWorkspaceEditorStateV1(first),
      { type: "commit-v1", document: second },
    );
    const undone = reduceInputWorkspaceEditorState(committed, {
      type: "undo-v1",
      revisionId: "editor-v1-undo-r3",
      updatedAt: "2026-12-16T08:03:00.000Z",
    });
    expect(undone.mode).toBe("v1");
    if (undone.mode !== "v1") throw new Error("Expected V1 state.");
    expect(undone.document.metadata.title).toBe("Editor state");
    expect(undone.document.revision).toEqual({
      id: "editor-v1-undo-r3", number: 3, parentRevisionId: second.revision.id,
    });
    expect(undone.future).toEqual([second]);

    const redone = reduceInputWorkspaceEditorState(undone, {
      type: "redo-v1",
      revisionId: "editor-v1-redo-r4",
      updatedAt: "2026-12-16T08:04:00.000Z",
    });
    expect(redone.mode).toBe("v1");
    if (redone.mode !== "v1") throw new Error("Expected V1 state.");
    expect(redone.document.metadata.title).toBe("Edited");
    expect(redone.document.revision).toEqual({
      id: "editor-v1-redo-r4", number: 4, parentRevisionId: undone.document.revision.id,
    });
    expect(redone.past).toEqual([undone.document]);
    expect(redone.future).toEqual([]);
  });

  it("routes V2 undo and redo through the discriminated editor state as new revisions", () => {
    const first = baseV2();
    const edited = applyInputWorkspaceV2Operation(first, {
      type: "set-z-order", itemIds: ["item-b", "item-a"],
    }, { revisionId: "editor-v2-r3", updatedAt: "2026-12-16T08:02:00.000Z" });
    const committed = reduceInputWorkspaceEditorState(
      createInputWorkspaceEditorStateV2(first),
      { type: "commit-v2", document: edited },
    );
    const undone = reduceInputWorkspaceEditorState(committed, {
      type: "undo-v2", revisionId: "editor-v2-undo-r4", updatedAt: "2026-12-16T08:03:00.000Z",
    });
    expect(undone.mode).toBe("v2");
    if (undone.mode !== "v2") throw new Error("Expected V2 state.");
    expect(undone.history.present.zOrder).toEqual(first.zOrder);
    expect(undone.history.present.revision).toEqual({
      id: "editor-v2-undo-r4", number: 4, parentRevisionId: edited.revision.id,
    });
    expect(undone.history.future).toEqual([edited]);

    const redone = reduceInputWorkspaceEditorState(undone, {
      type: "redo-v2", revisionId: "editor-v2-redo-r5", updatedAt: "2026-12-16T08:04:00.000Z",
    });
    expect(redone.mode).toBe("v2");
    if (redone.mode !== "v2") throw new Error("Expected V2 state.");
    expect(redone.history.present.zOrder).toEqual(edited.zOrder);
    expect(redone.history.present.revision).toEqual({
      id: "editor-v2-redo-r5", number: 5, parentRevisionId: undone.history.present.revision.id,
    });
    expect(redone.history.future).toEqual([]);
  });

  it("rejects V2 undo and redo while the editor is in V1 mode", () => {
    const state = createInputWorkspaceEditorStateV1(baseV1());
    expect(() => reduceInputWorkspaceEditorState(state, {
      type: "undo-v2", revisionId: "wrong-mode-undo", updatedAt: "2026-12-16T08:03:00.000Z",
    })).toThrow(/V2 undo is only available/);
    expect(() => reduceInputWorkspaceEditorState(state, {
      type: "redo-v2", revisionId: "wrong-mode-redo", updatedAt: "2026-12-16T08:03:00.000Z",
    })).toThrow(/V2 redo is only available/);
    expect(state.document.schemaVersion).toBe(1);
  });

  it("rejects a V2 commit in V1 mode and leaves the original state unchanged", () => {
    const state = createInputWorkspaceEditorStateV1(baseV1());
    const v2 = baseV2();

    expect(() => reduceInputWorkspaceEditorState(state, { type: "commit-v2", document: v2 }))
      .toThrow(/not in V2 mode/);
    expect(state.document.schemaVersion).toBe(1);
    expect(state.past).toEqual([]);
  });

  it("rejects a V1 commit in V2 mode and leaves V2 history intact", () => {
    const v2 = baseV2();
    const state = createInputWorkspaceEditorStateV2(v2);

    expect(() => reduceInputWorkspaceEditorState(state, { type: "commit-v1", document: baseV1() }))
      .toThrow(/not in V1 mode/);
    expect(state.history.present).toEqual(v2);
    expect(state.history.past).toEqual([]);
  });

  it("rejects commits before a document has been loaded", () => {
    expect(() => reduceInputWorkspaceEditorState(null, { type: "commit-v1", document: baseV1() }))
      .toThrow(/not in V1 mode/);
  });
});
