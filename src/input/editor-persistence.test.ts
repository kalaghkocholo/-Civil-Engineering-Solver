import { describe, expect, it, vi } from "vitest";
import { createInputWorkspacePendingSaveFlusher, createInputWorkspacePersistence, type InputWorkspacePersistenceDependencies } from "./editor-persistence";
import type { InputWorkspaceDocumentV1, InputWorkspaceDocumentV2 } from "./schema-v2";

const v1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "persistence-workspace",
    title: "Persistence",
    createdAt: "2026-12-16T08:00:00.000Z",
    updatedAt: "2026-12-16T08:00:00.000Z",
  },
  revision: { id: "persist-v1-r1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [],
  assets: [],
});

const v2 = (revisionId: string, parentRevisionId = "persist-v1-r1"): InputWorkspaceDocumentV2 => ({
  ...v1(),
  schemaVersion: 2,
  revision: { id: revisionId, number: 3, parentRevisionId },
  zOrder: [],
  groups: [],
  groupMemberships: [],
  sourceRegions: [],
  spatialRelationships: [],
  provenance: [],
});

const action = {
  workspaceId: "persistence-workspace",
  operation: { type: "set-z-order" as const, itemIds: [] },
  migrationOptions: { revisionId: "persist-v2-migration", updatedAt: "2026-12-16T08:01:00.000Z" },
  operationOptions: { revisionId: "persist-v2-action", updatedAt: "2026-12-16T08:02:00.000Z" },
};

function dependencies(
  overrides: Partial<InputWorkspacePersistenceDependencies> = {},
): InputWorkspacePersistenceDependencies {
  return {
    load: vi.fn(async () => ({ document: v1(), blobs: new Map<string, Blob>() })),
    save: vi.fn(async () => undefined),
    applyStoredV2Action: vi.fn(async () => v2("persist-v2-action", "persist-v2-migration")),
    applyStoredV2Operation: vi.fn(async (_id, _expected, _operation, options) =>
      ({ ...v2(options.revisionId, "persist-v2-action"), revision: { id: options.revisionId, number: 4, parentRevisionId: "persist-v2-action" } })),
    applyStoredV2HistoryRestore: vi.fn(async (_id, _expected, targetDocument) => targetDocument),
    ...overrides,
  };
}


describe("pending autosave flush barrier", () => {
  it("cancels the debounce, awaits an in-flight save, and does not write the committed revision twice", async () => {
    const events: string[] = [];
    let baseline: string | null | undefined = "persist-v1-r1";
    let resolvePending!: () => void;
    const pending = new Promise<void>(resolve => { resolvePending = resolve; });
    const latest = {
      document: { ...v1(), revision: { id: "persist-v1-r2", number: 2, parentRevisionId: "persist-v1-r1" } },
      blobs: new Map<string, Blob>(),
    };
    const flush = createInputWorkspacePendingSaveFlusher({
      cancelDebounce: () => { events.push("cancel"); },
      getPendingSave: () => pending,
      getLatestSnapshot: () => { events.push("snapshot"); return latest; },
      getExpectedStoredRevisionId: () => baseline,
      save: async document => { events.push("save:" + document.revision.id); baseline = document.revision.id; },
    });

    const running = flush();
    await Promise.resolve();
    expect(events).toEqual(["cancel"]);
    baseline = "persist-v1-r2";
    resolvePending();
    await running;

    expect(events).toEqual(["cancel", "snapshot"]);
    expect(baseline).toBe("persist-v1-r2");
  });

  it("persists the latest snapshot when the debounce had not fired", async () => {
    const events: string[] = [];
    let baseline: string | null | undefined = "persist-v1-r1";
    const latest = {
      document: { ...v1(), revision: { id: "persist-v1-r3", number: 3, parentRevisionId: "persist-v1-r2" } },
      blobs: new Map<string, Blob>(),
    };
    const flush = createInputWorkspacePendingSaveFlusher({
      cancelDebounce: () => { events.push("cancel"); },
      getPendingSave: () => null,
      getLatestSnapshot: () => { events.push("snapshot"); return latest; },
      getExpectedStoredRevisionId: () => baseline,
      save: async document => { events.push("save:" + document.revision.id); baseline = document.revision.id; },
    });

    await flush();

    expect(events).toEqual(["cancel", "snapshot", "save:persist-v1-r3", "cancel", "snapshot"]);
    expect(baseline).toBe("persist-v1-r3");
  });

  it("waits for an older in-flight revision then saves the newer current snapshot", async () => {
    const events: string[] = [];
    let baseline: string | null | undefined = "persist-v1-r1";
    let resolvePending!: () => void;
    const pending = new Promise<void>(resolve => { resolvePending = resolve; });
    const latest = {
      document: { ...v1(), revision: { id: "persist-v1-r3", number: 3, parentRevisionId: "persist-v1-r2" } },
      blobs: new Map<string, Blob>(),
    };
    const flush = createInputWorkspacePendingSaveFlusher({
      cancelDebounce: () => { events.push("cancel"); },
      getPendingSave: () => pending,
      getLatestSnapshot: () => { events.push("snapshot"); return latest; },
      getExpectedStoredRevisionId: () => baseline,
      save: async document => { events.push("save:" + document.revision.id); baseline = document.revision.id; },
    });

    const running = flush();
    baseline = "persist-v1-r2";
    resolvePending();
    await running;

    expect(events).toEqual(["cancel", "snapshot", "save:persist-v1-r3", "cancel", "snapshot"]);
    expect(baseline).toBe("persist-v1-r3");
  });

  it("drains a newer edit that arrives while the pending save is in flight", async () => {
    const events: string[] = [];
    let baseline: string | null | undefined = "persist-v1-r1";
    let latest = {
      document: { ...v1(), revision: { id: "persist-v1-r2", number: 2, parentRevisionId: "persist-v1-r1" } },
      blobs: new Map<string, Blob>(),
    };
    let resolveSave!: () => void;
    const firstSave = new Promise<void>(resolve => { resolveSave = resolve; });
    let saveCount = 0;
    const flush = createInputWorkspacePendingSaveFlusher({
      cancelDebounce: () => { events.push("cancel"); },
      getPendingSave: () => null,
      getLatestSnapshot: () => latest,
      getExpectedStoredRevisionId: () => baseline,
      save: async document => {
        saveCount += 1;
        events.push("save:" + document.revision.id);
        if (saveCount === 1) {
          await firstSave;
        }
        baseline = document.revision.id;
      },
    });

    const running = flush();
    await Promise.resolve();
    latest = {
      document: { ...v1(), revision: { id: "persist-v1-r3", number: 3, parentRevisionId: "persist-v1-r2" } },
      blobs: new Map<string, Blob>(),
    };
    resolveSave();
    await running;

    expect(events).toEqual(["cancel", "save:persist-v1-r2", "cancel", "save:persist-v1-r3", "cancel"]);
    expect(baseline).toBe("persist-v1-r3");
  });

  it("propagates an in-flight save failure and does not start a later save", async () => {
    const save = vi.fn(async () => undefined);
    const flush = createInputWorkspacePendingSaveFlusher({
      cancelDebounce: vi.fn(),
      getPendingSave: () => Promise.reject(new Error("save conflict")),
      getLatestSnapshot: () => ({ document: v1(), blobs: new Map<string, Blob>() }),
      getExpectedStoredRevisionId: () => "persist-v1-r1",
      save,
    });

    await expect(flush()).rejects.toThrow("save conflict");
    expect(save).not.toHaveBeenCalled();
  });

  it("propagates latest-save failure without pretending the revision was committed", async () => {
    const save = vi.fn(async () => { throw new Error("quota failure"); });
    const flush = createInputWorkspacePendingSaveFlusher({
      cancelDebounce: vi.fn(),
      getPendingSave: () => null,
      getLatestSnapshot: () => ({
        document: { ...v1(), revision: { id: "persist-v1-r2", number: 2, parentRevisionId: "persist-v1-r1" } },
        blobs: new Map<string, Blob>(),
      }),
      getExpectedStoredRevisionId: () => "persist-v1-r1",
      save,
    });

    await expect(flush()).rejects.toThrow("quota failure");
    expect(save).toHaveBeenCalledOnce();
  });
});

describe("version-aware editor persistence coordinator", () => {
  it("loads either schema and records its committed revision without migrating", async () => {
    const legacy = v1();
    const deps = dependencies({
      load: vi.fn(async () => ({ document: legacy, blobs: new Map<string, Blob>() })),
    });
    const persistence = createInputWorkspacePersistence(deps);

    const loaded = await persistence.load();

    expect(loaded?.document.schemaVersion).toBe(1);
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v1-r1");
    expect(deps.applyStoredV2Action).not.toHaveBeenCalled();
  });

  it("saves V1 and V2 through one FIFO queue using the latest committed baseline", async () => {
    const deps = dependencies();
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    const first = { ...v1(), revision: { id: "persist-v1-r2", number: 2, parentRevisionId: "persist-v1-r1" } };
    const second = { ...v1(), revision: { id: "persist-v1-r3", number: 3, parentRevisionId: "persist-v1-r2" } };
    await Promise.all([
      persistence.save(first, new Map()),
      persistence.save(second, new Map()),
    ]);

    expect(deps.save).toHaveBeenNthCalledWith(1, first, expect.any(Map), "persist-v1-r1");
    expect(deps.save).toHaveBeenNthCalledWith(2, second, expect.any(Map), "persist-v1-r2");
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v1-r3");
  });

  it("flushes the pending debounced save before running the first V2 action", async () => {
    const events: string[] = [];
    const deps = dependencies({
      save: vi.fn(async document => { events.push("save:" + document.revision.id); }),
      applyStoredV2Action: vi.fn(async (_id, expected) => {
        events.push("migrate:" + expected);
        return v2("persist-v2-action", "persist-v2-migration");
      }),
    });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();
    const pending = {
      ...v1(),
      revision: { id: "persist-v1-pending", number: 2, parentRevisionId: "persist-v1-r1" },
    };

    const result = await persistence.runFirstV2Action({
      ...action,
      flushPendingSave: async () => {
        events.push("flush");
        await persistence.save(pending, new Map());
      },
    });

    expect(events).toEqual([
      "flush",
      "save:persist-v1-pending",
      "migrate:persist-v1-pending",
    ]);
    expect(result.schemaVersion).toBe(2);
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v2-action");
  });

  it("applies a subsequent V2 operation after flushing and advances the committed revision baseline", async () => {
    const events: string[] = [];
    const currentV2 = v2("persist-v2-action", "persist-v2-migration");
    const deps = dependencies({
      load: vi.fn(async () => ({ document: currentV2, blobs: new Map<string, Blob>() })),
      applyStoredV2Operation: vi.fn(async (_id, expected, _operation, options) => {
        events.push("operation:" + expected);
        return {
          ...currentV2,
          revision: { id: options.revisionId, number: 4, parentRevisionId: expected },
          metadata: { ...currentV2.metadata, updatedAt: options.updatedAt },
        };
      }),
    });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    const result = await persistence.runV2Operation({
      workspaceId: currentV2.metadata.id,
      operation: { type: "set-z-order", itemIds: [] },
      operationOptions: { revisionId: "persist-v2-next", updatedAt: "2026-12-16T08:03:00.000Z" },
      flushPendingSave: async () => { events.push("flush"); },
    });

    expect(events).toEqual(["flush", "operation:persist-v2-action"]);
    expect(result.revision.id).toBe("persist-v2-next");
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v2-next");
    expect(deps.applyStoredV2Operation).toHaveBeenCalledOnce();
    expect(deps.applyStoredV2Action).not.toHaveBeenCalled();
  });

  it("flushes before persisted V2 Undo/Redo and advances the revision baseline only after success", async () => {
    const events: string[] = [];
    const current = v2("persist-v2-action", "persist-v2-migration");
    const target: InputWorkspaceDocumentV2 = {
      ...v2("persist-v2-undo", "persist-v2-action"),
      revision: { id: "persist-v2-undo", number: 4, parentRevisionId: "persist-v2-action" },
    };
    const deps = dependencies({
      load: vi.fn(async () => ({ document: current, blobs: new Map<string, Blob>() })),
      applyStoredV2HistoryRestore: vi.fn(async (_id, expected, snapshot) => {
        events.push("restore:" + expected);
        expect(snapshot).toEqual(target);
        return snapshot;
      }),
    });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    const result = await persistence.runV2HistoryRestore({
      workspaceId: current.metadata.id,
      targetDocument: target,
      flushPendingSave: async () => { events.push("flush"); },
    });

    expect(events).toEqual(["flush", "restore:persist-v2-action"]);
    expect(result).toEqual(target);
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v2-undo");
    expect(deps.applyStoredV2HistoryRestore).toHaveBeenCalledOnce();
  });

  it("does not advance the V2 revision baseline when a persisted history restore conflicts", async () => {
    const current = v2("persist-v2-action", "persist-v2-migration");
    const target: InputWorkspaceDocumentV2 = {
      ...v2("persist-v2-undo", "persist-v2-action"),
      revision: { id: "persist-v2-undo", number: 4, parentRevisionId: "persist-v2-action" },
    };
    const deps = dependencies({
      load: vi.fn(async () => ({ document: current, blobs: new Map<string, Blob>() })),
      applyStoredV2HistoryRestore: vi.fn(async () => { throw new Error("cross-tab history conflict"); }),
    });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    await expect(persistence.runV2HistoryRestore({
      workspaceId: current.metadata.id,
      targetDocument: target,
      flushPendingSave: async () => undefined,
    })).rejects.toThrow("cross-tab history conflict");

    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v2-action");
  });

  it("does not run a V2 operation when the pending save flush fails", async () => {
    const deps = dependencies();
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    await expect(persistence.runV2Operation({
      workspaceId: "persistence-workspace",
      operation: { type: "set-z-order", itemIds: [] },
      operationOptions: { revisionId: "persist-v2-failed", updatedAt: "2026-12-16T08:04:00.000Z" },
      flushPendingSave: async () => { throw new Error("pending V2 save conflict"); },
    })).rejects.toThrow("pending V2 save conflict");

    expect(deps.applyStoredV2Operation).not.toHaveBeenCalled();
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v1-r1");
  });

  it("propagates cross-tab V2 revision conflicts without advancing the baseline", async () => {
    const deps = dependencies({
      applyStoredV2Operation: vi.fn(async () => { throw new Error("cross-tab V2 conflict"); }),
    });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    await expect(persistence.runV2Operation({
      workspaceId: "persistence-workspace",
      operation: { type: "set-z-order", itemIds: [] },
      operationOptions: { revisionId: "persist-v2-conflict", updatedAt: "2026-12-16T08:05:00.000Z" },
      flushPendingSave: async () => undefined,
    })).rejects.toThrow("cross-tab V2 conflict");

    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v1-r1");
  });

  it("does not attempt migration if flushing the pending save fails", async () => {
    const deps = dependencies();
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    await expect(persistence.runFirstV2Action({
      ...action,
      flushPendingSave: async () => { throw new Error("pending save conflict"); },
    })).rejects.toThrow("pending save conflict");

    expect(deps.applyStoredV2Action).not.toHaveBeenCalled();
    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v1-r1");
  });

  it("propagates cross-tab migration conflict and does not advance the baseline", async () => {
    const deps = dependencies({
      applyStoredV2Action: vi.fn(async () => { throw new Error("cross-tab revision conflict"); }),
    });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    await expect(persistence.runFirstV2Action({
      ...action,
      flushPendingSave: async () => undefined,
    })).rejects.toThrow("cross-tab revision conflict");

    expect(persistence.getExpectedStoredRevisionId()).toBe("persist-v1-r1");
  });

  it("refuses a first V2 action when the workspace has not been persisted", async () => {
    const deps = dependencies({ load: vi.fn(async () => null) });
    const persistence = createInputWorkspacePersistence(deps);
    await persistence.load();

    await expect(persistence.runFirstV2Action({
      ...action,
      flushPendingSave: async () => undefined,
    })).rejects.toThrow(/successfully saved/);
    expect(deps.applyStoredV2Action).not.toHaveBeenCalled();
  });
});
