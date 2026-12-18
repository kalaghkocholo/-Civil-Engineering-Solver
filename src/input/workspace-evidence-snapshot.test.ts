import { describe, expect, it } from "vitest";
import {
  createWorkspaceEvidenceSnapshot,
  validateWorkspaceEvidenceSnapshotSource,
  type WorkspaceEvidenceSnapshotV1,
} from "./workspace-evidence-snapshot";
import type { InputWorkspaceDocument } from "./schema";
import {
  migrateInputWorkspaceV1ToV2,
  type InputWorkspaceDocumentV2,
} from "./schema-v2";

const workspaceV1 = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-snapshot-1",
    title: "Snapshot source",
    createdAt: "2026-12-18T10:00:00.000Z",
    updatedAt: "2026-12-18T10:01:00.000Z",
  },
  revision: { id: "revision-snapshot-1", number: 3 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  assets: [{
    id: "asset-photo-1",
    fileName: "source.png",
    mimeType: "image/png",
    sizeBytes: 1200,
    acquisition: "photo-library",
    createdAt: "2026-12-18T10:00:10.000Z",
    pixelSize: { width: 120, height: 80 },
  }],
  items: [
    {
      id: "stroke-1",
      kind: "stroke",
      sequence: 0,
      createdAt: "2026-12-18T10:00:01.000Z",
      pointer: "pen",
      color: "#111111",
      width: 2,
      erased: true,
      points: [
        { x: 10, y: 20, t: 0, pressure: 0.4, tiltX: 2 },
        { x: 30, y: 40, t: 12, pressure: 0.8, tiltY: 3 },
      ],
    },
    {
      id: "text-1",
      kind: "text",
      sequence: 1,
      createdAt: "2026-12-18T10:00:02.000Z",
      position: { x: 50, y: 60 },
      text: "P = 20 kN",
      mathMode: "plain",
      fontSize: 18,
      color: "#222222",
      rotationDeg: 5,
    },
    {
      id: "symbol-1",
      kind: "symbol",
      sequence: 2,
      createdAt: "2026-12-18T10:00:03.000Z",
      symbolType: "support-pinned",
      position: { x: 70, y: 80 },
      size: { width: 20, height: 20 },
      rotationDeg: 0,
    },
    {
      id: "placement-1",
      kind: "asset-placement",
      sequence: 3,
      createdAt: "2026-12-18T10:00:04.000Z",
      assetId: "asset-photo-1",
      position: { x: 100, y: 110 },
      size: { width: 200, height: 100 },
      rotationDeg: 0,
    },
  ],
});

const workspaceV2 = (): InputWorkspaceDocumentV2 => {
  const migrated = migrateInputWorkspaceV1ToV2(workspaceV1(), {
    revisionId: "revision-snapshot-2",
    updatedAt: "2026-12-18T10:02:00.000Z",
  });
  migrated.zOrder = ["placement-1", "symbol-1", "text-1", "stroke-1"];
  migrated.groups = [{
    id: "group-1",
    label: "Load annotation",
    createdAt: "2026-12-18T10:02:10.000Z",
  }];
  migrated.groupMemberships = [
    { id: "membership-1", groupId: "group-1", itemId: "text-1", createdAt: "2026-12-18T10:02:11.000Z" },
    { id: "membership-2", groupId: "group-1", itemId: "stroke-1", createdAt: "2026-12-18T10:02:12.000Z" },
  ];
  migrated.sourceRegions = [{
    id: "region-1",
    assetId: "asset-photo-1",
    sourceFrame: { kind: "image-pixels", widthPx: 120, heightPx: 80, origin: "top-left" },
    polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.7 }],
    createdAt: "2026-12-18T10:02:13.000Z",
  }];
  migrated.spatialRelationships = [{
    id: "relationship-1",
    type: "points-to",
    from: { kind: "item", id: "text-1" },
    to: { kind: "source-region", id: "region-1" },
    createdAt: "2026-12-18T10:02:14.000Z",
  }];
  migrated.provenance = [{
    id: "provenance-1",
    entity: { kind: "item", id: "text-1" },
    source: { kind: "asset", id: "asset-photo-1" },
    activity: "transcribed",
    createdAt: "2026-12-18T10:02:15.000Z",
    agent: "user",
  }];
  return migrated;
};

describe("workspace evidence snapshot", () => {
  it("creates a v1 snapshot with supported items and explicit omissions", () => {
    const source = workspaceV1();
    const snapshot = createWorkspaceEvidenceSnapshot(source);

    expect(snapshot.workspaceId).toBe(source.metadata.id);
    expect(snapshot.inputRevisionId).toBe(source.revision.id);
    expect(snapshot.workspaceSchemaVersion).toBe(1);
    expect(snapshot.items.map(item => item.sourceItem.id)).toEqual(["stroke-1", "text-1"]);
    expect(snapshot.items.map(item => item.sourceOrder)).toEqual([0, 1]);
    expect(snapshot.items.map(item => item.paintOrder)).toEqual([0, 1]);
    expect(snapshot.omittedItems.map(item => item.id)).toEqual(["symbol-1", "placement-1"]);
    expect(snapshot.sourceAssets).toHaveLength(1);
    expect(snapshot.sourceAssets[0].id).toBe("asset-photo-1");
    expect(JSON.stringify(snapshot)).not.toContain("data:image/");
  });

  it("preserves v2 paint order separately from original source-array order", () => {
    const source = workspaceV2();
    const snapshot = createWorkspaceEvidenceSnapshot(source);

    expect(snapshot.workspaceSchemaVersion).toBe(2);
    expect(snapshot.items.map(item => [item.sourceItem.id, item.sourceOrder, item.paintOrder])).toEqual([
      ["stroke-1", 0, 3],
      ["text-1", 1, 2],
    ]);
    expect(snapshot.omittedItems.map(item => [item.id, item.sourceOrder, item.paintOrder])).toEqual([
      ["symbol-1", 2, 1],
      ["placement-1", 3, 0],
    ]);
    expect(snapshot.v2Context?.zOrder).toEqual(source.zOrder);
    expect(snapshot.v2Context?.groups).toEqual(source.groups);
    expect(snapshot.v2Context?.sourceRegions).toEqual(source.sourceRegions);
    expect(snapshot.v2Context?.spatialRelationships).toEqual(source.spatialRelationships);
    expect(snapshot.v2Context?.provenance).toEqual(source.provenance);
  });

  it("deep-copies supported geometry, asset metadata and v2 context", () => {
    const source = workspaceV2();
    const snapshot = createWorkspaceEvidenceSnapshot(source);
    const stroke = source.items[0];
    if (stroke.kind !== "stroke") throw new Error("Expected source stroke.");
    const text = source.items[1];
    if (text.kind !== "text") throw new Error("Expected source text.");

    stroke.points[0].x = 999;
    text.position.x = 888;
    source.assets[0].pixelSize!.width = 777;
    source.zOrder[0] = "changed";
    source.groups[0].label = "changed";
    source.sourceRegions[0].polygon[0].u = 0.99;
    source.provenance[0].agent = "changed";

    const snapshotStroke = snapshot.items.find(item => item.kind === "stroke");
    const snapshotText = snapshot.items.find(item => item.kind === "text");
    expect(snapshotStroke?.sourceItem.kind === "stroke" && snapshotStroke.sourceItem.points[0].x).toBe(10);
    expect(snapshotText?.sourceItem.kind === "text" && snapshotText.sourceItem.position.x).toBe(50);
    expect(snapshot.sourceAssets[0].pixelSize?.width).toBe(120);
    expect(snapshot.v2Context?.zOrder[0]).toBe("placement-1");
    expect(snapshot.v2Context?.groups[0].label).toBe("Load annotation");
    expect(snapshot.v2Context?.sourceRegions[0].polygon[0].u).toBe(0.1);
    expect(snapshot.v2Context?.provenance[0].agent).toBe("user");
  });

  it("retains erased strokes and all optional stroke point data", () => {
    const snapshot = createWorkspaceEvidenceSnapshot(workspaceV1());
    const stroke = snapshot.items.find(item => item.kind === "stroke");
    expect(stroke?.sourceItem.kind === "stroke" && stroke.sourceItem.erased).toBe(true);
    expect(stroke?.sourceItem.kind === "stroke" && stroke.sourceItem.points[0]).toEqual({
      x: 10, y: 20, t: 0, pressure: 0.4, tiltX: 2,
    });
    expect(stroke?.sourceItem.kind === "stroke" && stroke.sourceItem.points[1]).toEqual({
      x: 30, y: 40, t: 12, pressure: 0.8, tiltY: 3,
    });
  });

  it("rejects malformed, unsupported and invalid source documents without partial output", () => {
    expect(validateWorkspaceEvidenceSnapshotSource(null).map(issue => issue.code)).toContain("INVALID_DOCUMENT");
    expect(validateWorkspaceEvidenceSnapshotSource({ schemaVersion: 99 }).map(issue => issue.code))
      .toContain("UNSUPPORTED_SCHEMA_VERSION");
    expect(() => createWorkspaceEvidenceSnapshot({ schemaVersion: 99 })).toThrow(/UNSUPPORTED_SCHEMA_VERSION/);

    const invalid = workspaceV1();
    invalid.revision.number = 0;
    expect(validateWorkspaceEvidenceSnapshotSource(invalid).map(issue => issue.code)).toContain("INVALID_REVISION");
    expect(() => createWorkspaceEvidenceSnapshot(invalid)).toThrow(/INVALID_REVISION/);
  });

  it("does not mutate the source workspace while creating the snapshot", () => {
    const source = workspaceV2();
    const before = JSON.stringify(source);
    createWorkspaceEvidenceSnapshot(source);
    expect(JSON.stringify(source)).toBe(before);
  });

  it("keeps the snapshot format version independent of the workspace schema version", () => {
    const v1: WorkspaceEvidenceSnapshotV1 = createWorkspaceEvidenceSnapshot(workspaceV1());
    const v2: WorkspaceEvidenceSnapshotV1 = createWorkspaceEvidenceSnapshot(workspaceV2());
    expect(v1.snapshotVersion).toBe(1);
    expect(v2.snapshotVersion).toBe(1);
    expect(v1.workspaceSchemaVersion).toBe(1);
    expect(v2.workspaceSchemaVersion).toBe(2);
  });
});
