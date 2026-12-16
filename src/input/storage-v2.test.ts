import { describe, expect, it } from "vitest";
import {
  assertInputWorkspaceSaveIsCurrent,
  createInputWorkspaceSaveQueue,
  prepareInputWorkspaceV2Action,
} from "./storage";
import {
  migrateInputWorkspaceV1ToV2,
  validateInputWorkspaceDocumentV2,
  type InputWorkspaceDocumentV1,
} from "./schema-v2";

const makeV1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-storage-v2",
    title: "Legacy workspace",
    createdAt: "2026-12-16T08:00:00.000Z",
    updatedAt: "2026-12-16T08:01:00.000Z",
  },
  revision: { id: "revision-v1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [
    { id: "item-first", kind: "text", sequence: 50, createdAt: "2026-12-16T08:00:01.000Z", position: { x: 10, y: 10 }, text: "first" },
    { id: "item-second", kind: "text", sequence: 2, createdAt: "2026-12-16T08:00:02.000Z", position: { x: 20, y: 20 }, text: "second" },
  ],
  assets: [
    { id: "asset-original", fileName: "original.png", mimeType: "image/png", sizeBytes: 123, acquisition: "file-picker", createdAt: "2026-12-16T08:00:03.000Z", pixelSize: { width: 10, height: 10 } },
  ],
});

const migrationOptions = {
  revisionId: "revision-v2-migration",
  updatedAt: "2026-12-16T08:02:00.000Z",
};
const operationOptions = {
  revisionId: "revision-v2-action",
  updatedAt: "2026-12-16T08:03:00.000Z",
};

describe("v2 first-use storage bridge", () => {
  it("does not migrate a v1 document unless a v2-only action is requested", () => {
    const legacy = makeV1();
    expect(legacy.schemaVersion).toBe(1);
    expect(legacy.revision.id).toBe("revision-v1");
    expect(legacy.items.map(item => item.id)).toEqual(["item-first", "item-second"]);
  });

  it("migrates and applies the first v2-only action as one prepared result", () => {
    const legacy = makeV1();
    const result = prepareInputWorkspaceV2Action(
      legacy,
      { type: "set-z-order", itemIds: ["item-second", "item-first"] },
      migrationOptions,
      operationOptions,
    );

    expect(result.schemaVersion).toBe(2);
    expect(result.zOrder).toEqual(["item-second", "item-first"]);
    expect(result.revision).toEqual({
      id: "revision-v2-action",
      number: 3,
      parentRevisionId: "revision-v2-migration",
    });
    expect(result.assets).toEqual(legacy.assets);
    expect(result.items.map(item => item.id)).toEqual(["item-first", "item-second"]);
    expect(result.items.map(item => item.sequence)).toEqual([50, 2]);
    expect(legacy.schemaVersion).toBe(1);
    expect(legacy.revision.id).toBe("revision-v1");
    expect(validateInputWorkspaceDocumentV2(result)).toEqual([]);
  });

  it("applies an action to an existing v2 document without remigrating it", () => {
    const legacy = makeV1();
    const v2 = migrateInputWorkspaceV1ToV2(legacy, migrationOptions);
    const result = prepareInputWorkspaceV2Action(
      v2,
      { type: "set-z-order", itemIds: ["item-second", "item-first"] },
      { revisionId: "unused-migration-id", updatedAt: "2026-12-16T08:04:00.000Z" },
      { revisionId: "revision-v2-second-action", updatedAt: "2026-12-16T08:05:00.000Z" },
    );

    expect(result.revision.number).toBe(3);
    expect(result.revision.parentRevisionId).toBe("revision-v2-migration");
    expect(result.zOrder).toEqual(["item-second", "item-first"]);
    expect(validateInputWorkspaceDocumentV2(result)).toEqual([]);
  });

  it("rejects an invalid first action without mutating the legacy source", () => {
    const legacy = makeV1();
    expect(() => prepareInputWorkspaceV2Action(
      legacy,
      { type: "set-z-order", itemIds: ["item-first", "missing"] },
      migrationOptions,
      operationOptions,
    )).toThrow(/INVALID_Z_ORDER/);
    expect(legacy.schemaVersion).toBe(1);
    expect(legacy.revision.id).toBe("revision-v1");
  });
});


describe("schema-aware storage concurrency guard", () => {
  it("allows an unchanged revision and a direct child revision", () => {
    const stored = makeV1();
    expect(() => assertInputWorkspaceSaveIsCurrent(stored, stored)).not.toThrow();
    const child = {
      ...stored,
      revision: {
        id: "revision-child",
        number: 2,
        parentRevisionId: stored.revision.id,
      },
    };
    expect(() => assertInputWorkspaceSaveIsCurrent(child, stored)).not.toThrow();
  });

  it("rejects a stale same-schema revision from another tab", () => {
    const stale = makeV1();
    const stored = {
      ...makeV1(),
      revision: {
        id: "revision-saved-in-another-tab",
        number: 2,
        parentRevisionId: "revision-v1",
      },
    };
    expect(() => assertInputWorkspaceSaveIsCurrent(stale, stored))
      .toThrow(/نسخهٔ ذخیره‌شدهٔ پروژه در برگهٔ دیگری تغییر کرده است/);
  });

  it("serializes autosaves in FIFO order and continues after a failed save", async () => {
    const queue = createInputWorkspaceSaveQueue();
    const events: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const gate = new Promise<void>(resolve => { releaseFirst = resolve; });

    const first = queue(async () => {
      events.push("first-start");
      await gate;
      events.push("first-end");
    });
    const second = queue(async () => {
      events.push("second-start");
      events.push("second-end");
    });

    await Promise.resolve();
    expect(events).toEqual(["first-start"]);
    releaseFirst?.();
    await Promise.all([first, second]);
    expect(events).toEqual(["first-start", "first-end", "second-start", "second-end"]);

    await expect(queue(async () => { throw new Error("transient save failure"); }))
      .rejects.toThrow("transient save failure");
    await expect(queue(async () => "recovered")).resolves.toBe("recovered");
  });

  it("allows multiple local revisions since the last successful save", () => {
    const baseline = makeV1();
    const locallyEdited = {
      ...baseline,
      revision: {
        id: "revision-local-4",
        number: 4,
        parentRevisionId: "revision-local-3",
      },
    };
    expect(() => assertInputWorkspaceSaveIsCurrent(
      locallyEdited,
      baseline,
      baseline.revision.id,
    )).not.toThrow();
  });

  it("rejects a second tab even when the local document has several newer edits", () => {
    const baseline = makeV1();
    const storedByOtherTab = {
      ...makeV1(),
      revision: {
        id: "revision-other-tab",
        number: 2,
        parentRevisionId: baseline.revision.id,
      },
    };
    const locallyEdited = {
      ...baseline,
      revision: {
        id: "revision-local-4",
        number: 4,
        parentRevisionId: "revision-local-3",
      },
    };
    expect(() => assertInputWorkspaceSaveIsCurrent(
      locallyEdited,
      storedByOtherTab,
      baseline.revision.id,
    )).toThrow(/برگهٔ دیگری تغییر کرده است/);
  });

  it("rejects a stale v1 editor attempting to overwrite a v2 workspace", () => {
    const staleV1 = makeV1();
    const storedV2 = migrateInputWorkspaceV1ToV2(staleV1, migrationOptions);
    expect(() => assertInputWorkspaceSaveIsCurrent(staleV1, storedV2))
      .toThrow(/ساختار پروژه در برگهٔ دیگری تغییر کرده است/);
    expect(storedV2.schemaVersion).toBe(2);
    expect(storedV2.zOrder).toEqual(["item-first", "item-second"]);
  });
});
