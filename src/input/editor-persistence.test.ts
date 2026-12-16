import { describe, expect, it, vi } from "vitest";
import { createInputWorkspacePersistence, type InputWorkspacePersistenceDependencies } from "./editor-persistence";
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
    ...overrides,
  };
}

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
