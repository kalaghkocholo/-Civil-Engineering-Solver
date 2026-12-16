import { describe, expect, it, vi } from "vitest";
import {
  createInputWorkspaceEditorStateV1,
  getInputWorkspaceEditorDocument,
  reduceInputWorkspaceEditorState,
} from "./editor-state";
import { migrateInputWorkspaceV1ToV2, type InputWorkspaceDocumentV1, type InputWorkspaceDocumentV2, type InputWorkspaceMigrationOptionsV1ToV2 } from "./schema-v2";
import type { InputWorkspaceEditorState } from "./editor-state";
import type { RunFirstV2ActionInput } from "./editor-persistence";
import type { InputWorkspaceV2Operation, InputWorkspaceV2OperationOptions } from "./operations-v2";
import { applyInputWorkspaceV2Operation } from "./operations-v2";
import { runInputWorkspaceFirstV2Action } from "./first-v2-action";

const v1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "first-action-workspace",
    title: "First action",
    createdAt: "2026-12-16T08:00:00.000Z",
    updatedAt: "2026-12-16T08:00:00.000Z",
  },
  revision: { id: "first-action-v1-r1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [
    {
      id: "text-a", kind: "text", sequence: 1, createdAt: "2026-12-16T08:00:00.000Z",
      position: { x: 10, y: 20 }, text: "A", fontSize: 24, color: "#ffffff",
    },
    {
      id: "text-b", kind: "text", sequence: 2, createdAt: "2026-12-16T08:00:00.000Z",
      position: { x: 30, y: 40 }, text: "B", fontSize: 24, color: "#ffffff",
    },
  ],
  assets: [],
});

const migrationOptions: InputWorkspaceMigrationOptionsV1ToV2 = {
  revisionId: "first-action-v2-migration",
  updatedAt: "2026-12-16T08:01:00.000Z",
};
const operation: InputWorkspaceV2Operation = { type: "set-z-order", itemIds: ["text-b", "text-a"] };
const operationOptions: InputWorkspaceV2OperationOptions = {
  revisionId: "first-action-v2-operation",
  updatedAt: "2026-12-16T08:02:00.000Z",
};

function harness(overrides: {
  flush?: () => Promise<void>;
  run?: (input: RunFirstV2ActionInput) => Promise<InputWorkspaceDocumentV2>;
  acquireTransitionLock?: () => (() => void) | null;
  snapshot?: { document: InputWorkspaceDocumentV1; blobs: Map<string, Blob> };
} = {}) {
  let state: InputWorkspaceEditorState = createInputWorkspaceEditorStateV1(v1());
  let locked = false;
  const blob = new Blob(["original binary bytes"], { type: "application/octet-stream" });
  const snapshot = overrides.snapshot ?? {
    document: v1(),
    blobs: new Map([["asset-original", blob]]),
  };
  const flush = overrides.flush ?? vi.fn(async () => undefined);
  const commitEditorState = vi.fn((next: InputWorkspaceEditorState) => { state = next; });
  const commitBlobs = vi.fn();
  const run = overrides.run ?? (async input => {
    await input.flushPendingSave();
    const migrated = migrateInputWorkspaceV1ToV2(snapshot.document, input.migrationOptions);
    return applyInputWorkspaceV2Operation(migrated, input.operation, input.operationOptions);
  });
  const persistence = { runFirstV2Action: vi.fn(run) };
  const acquireTransitionLock = vi.fn(overrides.acquireTransitionLock ?? (() => {
    if (locked) return null;
    locked = true;
    return () => { locked = false; };
  }));
  const dependencies = {
    acquireTransitionLock,
    flushPendingSave: flush,
    getEditorState: () => state,
    getLatestSnapshot: () => snapshot,
    persistence,
    commitEditorState,
    commitBlobs,
  };
  return {
    dependencies, state: () => state, locked: () => locked, blob, snapshot,
    flush, persistence, commitEditorState, commitBlobs, acquireTransitionLock,
  };
}

describe("first-use V2 action orchestration", () => {
  it("locks, flushes, atomically migrates+operates, and makes the first operation undoable", async () => {
    const h = harness({
      flush: vi.fn(async () => { expect(h.locked()).toBe(true); }),
    });

    const persisted = await runInputWorkspaceFirstV2Action(
      { operation, migrationOptions, operationOptions },
      h.dependencies,
    );

    expect(h.flush).toHaveBeenCalledTimes(2);
    expect(h.persistence.runFirstV2Action).toHaveBeenCalledOnce();
    expect(persisted.zOrder).toEqual(["text-b", "text-a"]);
    const committedState = h.state();
    expect(committedState.mode).toBe("v2");
    if (committedState.mode !== "v2") throw new Error("Expected V2 editor state.");
    expect(committedState.history.past).toHaveLength(1);
    expect(committedState.history.past[0].zOrder).toEqual(["text-a", "text-b"]);
    expect(committedState.history.present).toEqual(persisted);
    expect(h.commitBlobs).toHaveBeenCalledWith(h.snapshot.blobs);
    expect(h.commitEditorState).toHaveBeenCalledOnce();
    expect(h.locked()).toBe(false);

    const undone = reduceInputWorkspaceEditorState(h.state(), {
      type: "undo-v2",
      revisionId: "first-action-v2-undo",
      updatedAt: "2026-12-16T08:03:00.000Z",
    });
    expect(undone.mode).toBe("v2");
    if (undone.mode !== "v2") throw new Error("Expected V2 editor state.");
    expect(undone.history.present.zOrder).toEqual(["text-a", "text-b"]);
    expect(undone.history.present.revision.parentRevisionId).toBe(persisted.revision.id);

    const reloaded = reduceInputWorkspaceEditorState(null, {
      type: "load-v2", document: persisted,
    });
    expect(reloaded.mode).toBe("v2");
    expect(getInputWorkspaceEditorDocument(reloaded)).toEqual(persisted);
    expect(h.snapshot.blobs.get("asset-original")).toBe(h.blob);
    expect(await h.blob.text()).toBe("original binary bytes");
  });

  it("keeps V1 state and skips migration when the pending-save flush fails", async () => {
    const h = harness({ flush: async () => { throw new Error("quota failure"); } });

    await expect(runInputWorkspaceFirstV2Action(
      { operation, migrationOptions, operationOptions }, h.dependencies,
    )).rejects.toThrow("quota failure");

    expect(h.persistence.runFirstV2Action).not.toHaveBeenCalled();
    expect(h.state().mode).toBe("v1");
    expect(h.commitEditorState).not.toHaveBeenCalled();
    expect(h.commitBlobs).not.toHaveBeenCalled();
    expect(h.locked()).toBe(false);
  });

  it("keeps V1 state and releases the lock on a cross-tab migration conflict", async () => {
    const h = harness({
      run: async () => { throw new Error("cross-tab revision conflict"); },
    });

    await expect(runInputWorkspaceFirstV2Action(
      { operation, migrationOptions, operationOptions }, h.dependencies,
    )).rejects.toThrow("cross-tab revision conflict");

    expect(h.state().mode).toBe("v1");
    expect(h.commitEditorState).not.toHaveBeenCalled();
    expect(h.commitBlobs).not.toHaveBeenCalled();
    expect(h.locked()).toBe(false);
  });

  it("rejects a stale snapshot before calling persistent migration", async () => {
    const stale = {
      document: { ...v1(), revision: { id: "stale-v1", number: 2, parentRevisionId: "first-action-v1-r1" } },
      blobs: new Map<string, Blob>(),
    };
    const h = harness({ snapshot: stale });

    await expect(runInputWorkspaceFirstV2Action(
      { operation, migrationOptions, operationOptions }, h.dependencies,
    )).rejects.toThrow("editor changed");

    expect(h.persistence.runFirstV2Action).not.toHaveBeenCalled();
    expect(h.state().mode).toBe("v1");
    expect(h.locked()).toBe(false);
  });

  it("does not enter a second concurrent transition", async () => {
    const h = harness();
    h.acquireTransitionLock.mockImplementation(() => null);

    await expect(runInputWorkspaceFirstV2Action(
      { operation, migrationOptions, operationOptions }, h.dependencies,
    )).rejects.toThrow("already in progress");

    expect(h.flush).not.toHaveBeenCalled();
    expect(h.persistence.runFirstV2Action).not.toHaveBeenCalled();
  });

  it.each(["active pointer gesture", "in-flight file import"])(
    "refuses first V2 action before flushing when blocked by %s",
    async () => {
      const h = harness({ acquireTransitionLock: () => null });

      await expect(runInputWorkspaceFirstV2Action(
        { operation, migrationOptions, operationOptions }, h.dependencies,
      )).rejects.toThrow("already in progress");

      expect(h.flush).not.toHaveBeenCalled();
      expect(h.persistence.runFirstV2Action).not.toHaveBeenCalled();
      expect(h.state().mode).toBe("v1");
      expect(h.commitEditorState).not.toHaveBeenCalled();
    },
  );
});
