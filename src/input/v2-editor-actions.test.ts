import { describe, expect, it, vi } from "vitest";
import {
  createInputWorkspaceEditorStateV2,
  type InputWorkspaceEditorState,
} from "./editor-state";
import { migrateInputWorkspaceV1ToV2, type InputWorkspaceDocumentV1, type InputWorkspaceDocumentV2 } from "./schema-v2";
import { applyInputWorkspaceV2Operation } from "./operations-v2";
import { runInputWorkspaceV2EditorAction } from "./v2-editor-actions";

const v1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "v2-action-workspace",
    title: "V2 actions",
    createdAt: "2026-12-16T08:00:00.000Z",
    updatedAt: "2026-12-16T08:00:00.000Z",
  },
  revision: { id: "v2-action-v1-r1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [
    { id: "item-a", kind: "text", sequence: 1, createdAt: "2026-12-16T08:00:00.000Z", position: { x: 10, y: 20 }, text: "A", fontSize: 24, color: "#ffffff" },
    { id: "item-b", kind: "text", sequence: 2, createdAt: "2026-12-16T08:00:00.000Z", position: { x: 30, y: 40 }, text: "B", fontSize: 24, color: "#ffffff" },
  ],
  assets: [],
});

const base = (): InputWorkspaceDocumentV2 => migrateInputWorkspaceV1ToV2(v1(), {
  revisionId: "v2-action-migrated",
  updatedAt: "2026-12-16T08:01:00.000Z",
});

const operation = { type: "set-z-order" as const, itemIds: ["item-b", "item-a"] };
const operationOptions = { revisionId: "v2-action-edit-r3", updatedAt: "2026-12-16T08:02:00.000Z" };

function harness(overrides: {
  flush?: () => Promise<void>;
  runOperation?: (input: { workspaceId: string; operation: typeof operation; operationOptions: typeof operationOptions; flushPendingSave: () => Promise<void> }) => Promise<InputWorkspaceDocumentV2>;
  runRestore?: (input: { workspaceId: string; targetDocument: InputWorkspaceDocumentV2; flushPendingSave: () => Promise<void> }) => Promise<InputWorkspaceDocumentV2>;
  acquire?: () => (() => void) | null;
} = {}) {
  let state: InputWorkspaceEditorState = createInputWorkspaceEditorStateV2(base());
  let locked = false;
  const flush = overrides.flush ?? vi.fn(async () => undefined);
  const commitEditorState = vi.fn((next: InputWorkspaceEditorState) => { state = next; });
  const runOperation = vi.fn(overrides.runOperation ?? (async input =>
    applyInputWorkspaceV2Operation(state.mode === "v2" ? state.history.present : base(), input.operation, input.operationOptions)));
  const runRestore = vi.fn(overrides.runRestore ?? (async input => input.targetDocument));
  const acquireTransitionLock = vi.fn(overrides.acquire ?? (() => {
    if (locked) return null;
    locked = true;
    return () => { locked = false; };
  }));
  return {
    dependencies: {
      acquireTransitionLock,
      flushPendingSave: flush,
      getEditorState: () => state,
      persistence: { runV2Operation: runOperation, runV2HistoryRestore: runRestore },
      commitEditorState,
    },
    state: () => state,
    locked: () => locked,
    flush,
    runOperation,
    runRestore,
    commitEditorState,
  };
}

describe("live V2 editor action orchestration", () => {
  it("persists an operation before committing it to editor history", async () => {
    const h = harness();
    const result = await runInputWorkspaceV2EditorAction({
      type: "operation", operation, operationOptions,
    }, h.dependencies);

    expect(h.flush).toHaveBeenCalledTimes(2);
    expect(h.runOperation).toHaveBeenCalledOnce();
    expect(result.zOrder).toEqual(["item-b", "item-a"]);
    expect(h.state().mode).toBe("v2");
    if (h.state().mode !== "v2") throw new Error("Expected V2 state.");
    expect(h.state().history.past).toHaveLength(1);
    expect(h.state().history.present).toEqual(result);
    expect(h.commitEditorState).toHaveBeenCalledOnce();
    expect(h.locked()).toBe(false);
  });

  it("persists Undo and Redo as successive revisions with correct parent lineage", async () => {
    const h = harness();
    const edited = await runInputWorkspaceV2EditorAction({
      type: "operation", operation, operationOptions,
    }, h.dependencies);

    const undone = await runInputWorkspaceV2EditorAction({
      type: "undo", revisionId: "v2-action-undo-r4", updatedAt: "2026-12-16T08:03:00.000Z",
    }, h.dependencies);
    expect(undone.zOrder).toEqual(["item-a", "item-b"]);
    expect(undone.revision).toEqual({
      id: "v2-action-undo-r4", number: edited.revision.number + 1, parentRevisionId: edited.revision.id,
    });
    expect(h.runRestore).toHaveBeenCalledOnce();

    const redone = await runInputWorkspaceV2EditorAction({
      type: "redo", revisionId: "v2-action-redo-r5", updatedAt: "2026-12-16T08:04:00.000Z",
    }, h.dependencies);
    expect(redone.zOrder).toEqual(["item-b", "item-a"]);
    expect(redone.revision).toEqual({
      id: "v2-action-redo-r5", number: undone.revision.number + 1, parentRevisionId: undone.revision.id,
    });
    expect(h.runRestore).toHaveBeenCalledTimes(2);
    expect(h.state().mode).toBe("v2");
    if (h.state().mode !== "v2") throw new Error("Expected V2 state.");
    expect(h.state().history.present).toEqual(redone);
    expect(h.state().history.future).toHaveLength(0);
    expect(h.locked()).toBe(false);
  });

  it("does not commit editor state when the persisted operation fails", async () => {
    const h = harness({
      runOperation: async () => { throw new Error("cross-tab revision conflict"); },
    });

    await expect(runInputWorkspaceV2EditorAction({
      type: "operation", operation, operationOptions,
    }, h.dependencies)).rejects.toThrow("cross-tab revision conflict");

    expect(h.commitEditorState).not.toHaveBeenCalled();
    expect(h.state().mode).toBe("v2");
    expect(h.locked()).toBe(false);
  });

  it("does not start storage work when pending-save flush fails", async () => {
    const h = harness({ flush: async () => { throw new Error("save conflict"); } });

    await expect(runInputWorkspaceV2EditorAction({
      type: "operation", operation, operationOptions,
    }, h.dependencies)).rejects.toThrow("save conflict");

    expect(h.runOperation).not.toHaveBeenCalled();
    expect(h.commitEditorState).not.toHaveBeenCalled();
    expect(h.locked()).toBe(false);
  });

  it("rejects Undo when there is no persisted V2 history", async () => {
    const h = harness();

    await expect(runInputWorkspaceV2EditorAction({
      type: "undo", revisionId: "v2-action-empty-undo", updatedAt: "2026-12-16T08:05:00.000Z",
    }, h.dependencies)).rejects.toThrow("There is no V2 operation to undo.");

    expect(h.runRestore).not.toHaveBeenCalled();
    expect(h.commitEditorState).not.toHaveBeenCalled();
    expect(h.locked()).toBe(false);
  });

  it("rejects a second transition when the editor lock is unavailable", async () => {
    const h = harness({ acquire: () => null });

    await expect(runInputWorkspaceV2EditorAction({
      type: "operation", operation, operationOptions,
    }, h.dependencies)).rejects.toThrow("prevents this V2 action");

    expect(h.flush).not.toHaveBeenCalled();
    expect(h.runOperation).not.toHaveBeenCalled();
    expect(h.commitEditorState).not.toHaveBeenCalled();
  });
});
