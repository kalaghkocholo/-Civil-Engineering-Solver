import { describe, expect, it } from "vitest";
import {
  applyInputWorkspaceV2Operation,
  commitInputWorkspaceV2History,
  createInputWorkspaceV2History,
  redoInputWorkspaceV2History,
  undoInputWorkspaceV2History,
} from "./operations-v2";
import { migrateInputWorkspaceV1ToV2, validateInputWorkspaceDocumentV2, type InputWorkspaceDocumentV1 } from "./schema-v2";

const baseV1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-ops", title: "Operations",
    createdAt: "2026-12-16T08:00:00.000Z", updatedAt: "2026-12-16T08:00:00.000Z",
  },
  revision: { id: "ops-rev-1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [
    { id: "item-a", kind: "text", sequence: 10, createdAt: "2026-12-16T08:00:01.000Z", position: { x: 10, y: 10 }, text: "A" },
    { id: "item-b", kind: "text", sequence: 2, createdAt: "2026-12-16T08:00:02.000Z", position: { x: 20, y: 20 }, text: "B" },
    { id: "item-c", kind: "text", sequence: 30, createdAt: "2026-12-16T08:00:03.000Z", position: { x: 30, y: 30 }, text: "C" },
  ],
  assets: [
    { id: "ops-photo", fileName: "photo.png", mimeType: "image/png", sizeBytes: 100, acquisition: "file-picker", createdAt: "2026-12-16T08:00:04.000Z", pixelSize: { width: 100, height: 80 } },
  ],
});
const base = () => migrateInputWorkspaceV1ToV2(baseV1(), {
  revisionId: "ops-rev-2", updatedAt: "2026-12-16T08:01:00.000Z",
});
const opts = (revisionId: string) => ({ revisionId, updatedAt: "2026-12-16T08:02:00.000Z" });

describe("schema-v2 immutable document operations", () => {
  it("reorders paint order independently of sequence and increments revision", () => {
    const source = base();
    const next = applyInputWorkspaceV2Operation(source, {
      type: "set-z-order", itemIds: ["item-c", "item-a", "item-b"],
    }, opts("ops-rev-3"));
    expect(next.zOrder).toEqual(["item-c", "item-a", "item-b"]);
    expect(next.items.map(item => item.sequence)).toEqual([10, 2, 30]);
    expect(source.zOrder).toEqual(["item-a", "item-b", "item-c"]);
    expect(next.revision).toEqual({ id: "ops-rev-3", number: 3, parentRevisionId: "ops-rev-2" });
  });

  it("rejects incomplete z-order without mutating the source", () => {
    const source = base();
    expect(() => applyInputWorkspaceV2Operation(source, {
      type: "set-z-order", itemIds: ["item-a", "item-a", "missing"],
    }, opts("ops-rev-3"))).toThrow(/INVALID_Z_ORDER/);
    expect(source.zOrder).toEqual(["item-a", "item-b", "item-c"]);
  });

  it("creates and deletes groups without storing membership on canvas items", () => {
    const source = base();
    const grouped = applyInputWorkspaceV2Operation(source, {
      type: "create-group",
      group: { id: "group-1", label: "  Group  ", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "gm-1", groupId: "group-1", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "gm-2", groupId: "group-1", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"));
    expect(grouped.groupMemberships.map(item => item.itemId)).toEqual(["item-a", "item-b"]);
    expect(grouped.groups[0].label).toBe("Group");
    expect(grouped.items).toEqual(source.items);
    const deleted = applyInputWorkspaceV2Operation(grouped, { type: "delete-group", groupId: "group-1" }, opts("ops-rev-4"));
    expect(deleted.groups).toEqual([]);
    expect(deleted.groupMemberships).toEqual([]);
  });

  it("renames groups with trimmed non-empty labels and preserves revision lineage", () => {
    const source = applyInputWorkspaceV2Operation(base(), {
      type: "create-group",
      group: { id: "group-rename", label: "Initial", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "gm-r1", groupId: "group-rename", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "gm-r2", groupId: "group-rename", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"));
    const renamed = applyInputWorkspaceV2Operation(source, {
      type: "rename-group", groupId: "group-rename", label: "  Main members  ",
    }, opts("ops-rev-4"));
    expect(renamed.groups[0].label).toBe("Main members");
    expect(renamed.revision).toEqual({ id: "ops-rev-4", number: 4, parentRevisionId: "ops-rev-3" });
    expect(source.groups[0].label).toBe("Initial");
    expect(() => applyInputWorkspaceV2Operation(renamed, {
      type: "rename-group", groupId: "group-rename", label: "   ",
    }, opts("ops-rev-5"))).toThrow(/1 to 80/);
    expect(() => applyInputWorkspaceV2Operation(renamed, {
      type: "rename-group", groupId: "missing", label: "Valid",
    }, opts("ops-rev-5"))).toThrow(/does not exist/);
  });

  it("adds multiple selected items to an existing group atomically", () => {
    const source = applyInputWorkspaceV2Operation(base(), {
      type: "create-group",
      group: { id: "group-batch", label: "Batch", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "gm-b1", groupId: "group-batch", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "gm-b2", groupId: "group-batch", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"));
    const added = applyInputWorkspaceV2Operation(source, {
      type: "add-group-memberships", groupId: "group-batch", memberships: [
        { id: "gm-b3", groupId: "group-batch", itemId: "item-c", createdAt: "2026-12-16T08:04:00.000Z" },
      ],
    }, opts("ops-rev-4"));
    expect(added.groupMemberships).toHaveLength(3);
    expect(source.groupMemberships).toHaveLength(2);
    expect(added.revision.parentRevisionId).toBe(source.revision.id);
  });

  it("blocks group deletion when spatial or provenance records reference it without discarding dependencies", () => {
    const grouped = applyInputWorkspaceV2Operation(base(), {
      type: "create-group",
      group: { id: "group-protected", label: "Protected", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "gm-p1", groupId: "group-protected", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "gm-p2", groupId: "group-protected", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"));
    const related = applyInputWorkspaceV2Operation(grouped, {
      type: "add-spatial-relationship",
      relationship: {
        id: "rel-group", type: "contains", from: { kind: "group", id: "group-protected" },
        to: { kind: "item", id: "item-c" }, createdAt: "2026-12-16T08:04:00.000Z",
      },
    }, opts("ops-rev-4"));
    expect(() => applyInputWorkspaceV2Operation(related, {
      type: "delete-group", groupId: "group-protected",
    }, opts("ops-rev-5"))).toThrow(/spatial relationships refer/);
    expect(related.groups).toHaveLength(1);
    expect(related.spatialRelationships).toHaveLength(1);
    const withProvenance = applyInputWorkspaceV2Operation(grouped, {
      type: "add-provenance",
      record: {
        id: "prov-group", entity: { kind: "item", id: "item-c" },
        source: { kind: "group", id: "group-protected" }, activity: "derived",
        createdAt: "2026-12-16T08:04:00.000Z",
      },
    }, opts("ops-rev-4"));
    expect(() => applyInputWorkspaceV2Operation(withProvenance, {
      type: "delete-group", groupId: "group-protected",
    }, opts("ops-rev-5"))).toThrow(/provenance records refer/);
  });

  it("rejects empty or overlong new group labels while accepting legacy unnamed groups", () => {
    const source = base();
    const legacy = { ...source, groups: [{ id: "legacy-group", createdAt: "2026-12-16T08:03:00.000Z" }],
      groupMemberships: [
        { id: "legacy-m1", groupId: "legacy-group", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "legacy-m2", groupId: "legacy-group", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ] };
    expect(() => applyInputWorkspaceV2Operation(source, {
      type: "create-group", group: { id: "blank", label: "   ", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "blank-m1", groupId: "blank", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "blank-m2", groupId: "blank", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"))).toThrow(/non-empty label/);
    expect(() => applyInputWorkspaceV2Operation(source, {
      type: "create-group", group: { id: "long", label: "x".repeat(81), createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "long-m1", groupId: "long", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "long-m2", groupId: "long", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"))).toThrow(/non-empty label/);
    expect(validateInputWorkspaceDocumentV2(legacy).filter(issue => issue.severity === "error")).toEqual([]);
  });

  it("allows overlapping group membership and rejects removal that would make a group invalid", () => {
    const source = base();
    const grouped = applyInputWorkspaceV2Operation(source, {
      type: "create-group",
      group: { id: "group-1", label: "Group 1", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "gm-1", groupId: "group-1", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "gm-2", groupId: "group-1", itemId: "item-b", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-3"));
    const secondGroup = applyInputWorkspaceV2Operation(grouped, {
      type: "create-group",
      group: { id: "group-2", label: "Group 2", createdAt: "2026-12-16T08:03:00.000Z" },
      memberships: [
        { id: "gm-3", groupId: "group-2", itemId: "item-a", createdAt: "2026-12-16T08:03:00.000Z" },
        { id: "gm-4", groupId: "group-2", itemId: "item-c", createdAt: "2026-12-16T08:03:00.000Z" },
      ],
    }, opts("ops-rev-4"));
    expect(secondGroup.groupMemberships.filter(item => item.itemId === "item-a")).toHaveLength(2);
    expect(() => applyInputWorkspaceV2Operation(secondGroup, {
      type: "remove-group-membership", membershipId: "gm-1",
    }, opts("ops-rev-5"))).toThrow(/fewer than two/);
  });

  it("adds and updates source regions, and blocks deletion while spatial relationships refer to them", () => {
    const source = base();
    const region = {
      id: "region-1", assetId: "ops-photo",
      sourceFrame: { kind: "image-pixels" as const, widthPx: 100, heightPx: 80, origin: "top-left" as const },
      polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.8 }],
      createdAt: "2026-12-16T08:03:00.000Z",
    };
    const added = applyInputWorkspaceV2Operation(source, { type: "add-source-region", region }, opts("ops-rev-3"));
    const updated = applyInputWorkspaceV2Operation(added, {
      type: "update-source-region", region: { ...region, polygon: [...region.polygon, { u: 0.1, v: 0.8 }] },
    }, opts("ops-rev-4"));
    expect(updated.sourceRegions[0].polygon).toHaveLength(4);
    const linked = applyInputWorkspaceV2Operation(updated, {
      type: "add-spatial-relationship",
      relationship: {
        id: "rel-1", type: "points-to", from: { kind: "item", id: "item-a" },
        to: { kind: "source-region", id: "region-1" }, createdAt: "2026-12-16T08:04:00.000Z",
      },
    }, opts("ops-rev-5"));
    expect(() => applyInputWorkspaceV2Operation(linked, {
      type: "remove-source-region", regionId: "region-1",
    }, opts("ops-rev-6"))).toThrow(/spatial relationships refer/);
    const unlinked = applyInputWorkspaceV2Operation(linked, {
      type: "remove-spatial-relationship", relationshipId: "rel-1",
    }, opts("ops-rev-6"));
    const removed = applyInputWorkspaceV2Operation(unlinked, {
      type: "remove-source-region", regionId: "region-1",
    }, opts("ops-rev-7"));
    expect(removed.sourceRegions).toEqual([]);
    expect(removed.spatialRelationships).toEqual([]);
  });

  it("rejects self-intersecting source-region polygons", () => {
    const source = base();
    const region = {
      id: "region-crossing", assetId: "ops-photo",
      sourceFrame: { kind: "image-pixels" as const, widthPx: 100, heightPx: 80, origin: "top-left" as const },
      polygon: [
        { u: 0.1, v: 0.1 }, { u: 0.9, v: 0.9 },
        { u: 0.1, v: 0.9 }, { u: 0.8, v: 0.1 },
      ],
      createdAt: "2026-12-16T08:03:00.000Z",
    };
    expect(validateInputWorkspaceDocumentV2({ ...source, sourceRegions: [region] })
      .map(issue => issue.code)).toContain("SELF_INTERSECTING_SOURCE_POLYGON");
  });

  it("protects source-region and group lineage from accidental deletion", () => {
    const source = base();
    const region = {
      id: "region-1", assetId: "ops-photo",
      sourceFrame: { kind: "image-pixels" as const, widthPx: 100, heightPx: 80, origin: "top-left" as const },
      polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.8 }],
      createdAt: "2026-12-16T08:03:00.000Z",
    };
    const added = applyInputWorkspaceV2Operation(source, { type: "add-source-region", region }, opts("ops-rev-3"));
    const withProvenance = applyInputWorkspaceV2Operation(added, {
      type: "add-provenance",
      record: {
        id: "prov-1", entity: { kind: "item", id: "item-a" },
        source: { kind: "source-region", id: "region-1" }, activity: "derived",
        createdAt: "2026-12-16T08:04:00.000Z",
      },
    }, opts("ops-rev-4"));
    expect(() => applyInputWorkspaceV2Operation(withProvenance, {
      type: "remove-source-region", regionId: "region-1",
    }, opts("ops-rev-5"))).toThrow(/provenance records refer/);
  });

  it("adds and removes provenance and typed spatial relationships as distinct collections", () => {
    const source = base();
    const withRelation = applyInputWorkspaceV2Operation(source, {
      type: "add-spatial-relationship",
      relationship: {
        id: "rel-1", type: "overlaps", from: { kind: "item", id: "item-a" },
        to: { kind: "item", id: "item-b" }, createdAt: "2026-12-16T08:03:00.000Z",
      },
    }, opts("ops-rev-3"));
    const withProvenance = applyInputWorkspaceV2Operation(withRelation, {
      type: "add-provenance",
      record: {
        id: "prov-1", entity: { kind: "item", id: "item-b" },
        source: { kind: "asset", id: "ops-photo" }, activity: "transcribed",
        createdAt: "2026-12-16T08:04:00.000Z",
      },
    }, opts("ops-rev-4"));
    expect(withProvenance.spatialRelationships).toHaveLength(1);
    expect(withProvenance.provenance).toHaveLength(1);
    const withoutRelation = applyInputWorkspaceV2Operation(withProvenance, {
      type: "remove-spatial-relationship", relationshipId: "rel-1",
    }, opts("ops-rev-5"));
    expect(withoutRelation.spatialRelationships).toEqual([]);
    expect(withoutRelation.provenance).toHaveLength(1);
  });

  it("supports bounded undo/redo as new revisions and clears redo after a new edit", () => {
    const initial = base();
    const history = createInputWorkspaceV2History(initial);
    const edited = applyInputWorkspaceV2Operation(initial, {
      type: "set-z-order", itemIds: ["item-c", "item-b", "item-a"],
    }, opts("ops-rev-3"));
    const afterEdit = commitInputWorkspaceV2History(history, edited);
    const undone = undoInputWorkspaceV2History(afterEdit, opts("ops-rev-4"));
    expect(undone.present.zOrder).toEqual(initial.zOrder);
    expect(undone.present.revision).toEqual({ id: "ops-rev-4", number: 4, parentRevisionId: "ops-rev-3" });
    const redone = redoInputWorkspaceV2History(undone, opts("ops-rev-5"));
    expect(redone.present.zOrder).toEqual(edited.zOrder);
    expect(redone.present.revision.number).toBe(5);
    const freshEdit = applyInputWorkspaceV2Operation(redone.present, {
      type: "set-z-order", itemIds: ["item-a", "item-c", "item-b"],
    }, opts("ops-rev-6"));
    const afterFreshEdit = commitInputWorkspaceV2History(redone, freshEdit);
    expect(afterFreshEdit.future).toEqual([]);
    expect(undoInputWorkspaceV2History(createInputWorkspaceV2History(initial), opts("ops-rev-x"))).toEqual(
      createInputWorkspaceV2History(initial),
    );
  });

  it("caps undo snapshots at forty and does not mutate prior history objects", () => {
    let history = createInputWorkspaceV2History(base());
    for (let index = 0; index < 45; index += 1) {
      const current = history.present;
      const next = applyInputWorkspaceV2Operation(current, {
        type: "set-z-order",
        itemIds: index % 2 === 0 ? ["item-b", "item-a", "item-c"] : ["item-a", "item-b", "item-c"],
      }, opts("history-rev-" + index));
      history = commitInputWorkspaceV2History(history, next);
    }
    expect(history.past).toHaveLength(40);
    expect(history.future).toEqual([]);
  });
});
