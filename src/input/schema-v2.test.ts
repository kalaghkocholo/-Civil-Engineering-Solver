import { describe, expect, it } from "vitest";
import {
  inputWorkspaceV2ToJson,
  migrateInputWorkspaceV1ToV2,
  parseInputWorkspaceDocumentJson,
  parseInputWorkspaceV1Json,
  parseInputWorkspaceV2Json,
  validateInputWorkspaceDocumentV2,
  type InputWorkspaceDocumentV1,
  type InputWorkspaceDocumentV2,
} from "./schema-v2";

const v1 = (): InputWorkspaceDocumentV1 => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-1", title: "Input v1",
    createdAt: "2026-12-15T10:00:00.000Z", updatedAt: "2026-12-15T10:01:00.000Z",
  },
  revision: { id: "revision-1", number: 4 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [
    { id: "item-back", kind: "text", sequence: 20, createdAt: "2026-12-15T10:00:01.000Z", position: { x: 10, y: 20 }, text: "behind" },
    { id: "item-front", kind: "text", sequence: 2, createdAt: "2026-12-15T10:00:02.000Z", position: { x: 30, y: 40 }, text: "front" },
  ],
  assets: [
    { id: "photo-1", fileName: "photo.png", mimeType: "image/png", sizeBytes: 1200, acquisition: "file-picker", createdAt: "2026-12-15T10:00:03.000Z", pixelSize: { width: 100, height: 80 } },
    { id: "pdf-1", fileName: "source.pdf", mimeType: "application/pdf", sizeBytes: 2400, acquisition: "file-picker", createdAt: "2026-12-15T10:00:04.000Z", pageCount: 2 },
  ],
});

const migrated = (): InputWorkspaceDocumentV2 => migrateInputWorkspaceV1ToV2(v1(), {
  revisionId: "revision-5", updatedAt: "2026-12-15T10:02:00.000Z",
});

describe("input workspace schema v2", () => {
  it("migrates v1 deterministically and preserves item-array order rather than sequence", () => {
    const source = v1();
    const result = migrateInputWorkspaceV1ToV2(source, { revisionId: "revision-5", updatedAt: "2026-12-15T10:02:00.000Z" });
    expect(result.zOrder).toEqual(["item-back", "item-front"]);
    expect(result.items.map(item => item.sequence)).toEqual([20, 2]);
    expect(result.items).toEqual(source.items);
    expect(result.assets).toEqual(source.assets);
    expect(result.metadata.updatedAt).toBe("2026-12-15T10:02:00.000Z");
    expect(result.revision).toEqual({ id: "revision-5", number: 5, parentRevisionId: "revision-1" });
    expect(result.groups).toEqual([]);
    expect(result.groupMemberships).toEqual([]);
    expect(result.sourceRegions).toEqual([]);
    expect(result.spatialRelationships).toEqual([]);
    expect(result.provenance).toEqual([]);
    expect(validateInputWorkspaceDocumentV2(result)).toEqual([]);
    expect(source.schemaVersion).toBe(1);
    expect(source.revision.id).toBe("revision-1");
  });

  it("keeps the legacy v1 parser available and dispatches both versions", () => {
    const sourceV1 = JSON.stringify(v1());
    const sourceV2 = JSON.stringify(migrated());
    expect(parseInputWorkspaceV1Json(sourceV1).schemaVersion).toBe(1);
    expect(parseInputWorkspaceDocumentJson(sourceV1).schemaVersion).toBe(1);
    expect(parseInputWorkspaceDocumentJson(sourceV2).schemaVersion).toBe(2);
    expect(parseInputWorkspaceV2Json(sourceV2).schemaVersion).toBe(2);
  });

  it("round-trips v2 JSON without embedding binary assets", () => {
    const document = migrated();
    const json = inputWorkspaceV2ToJson(document);
    expect(parseInputWorkspaceV2Json(json)).toEqual(document);
    expect(json).not.toContain("data:image/");
  });

  it("rejects incomplete, duplicated or unknown z-order IDs", () => {
    const document = migrated();
    document.zOrder = ["item-back", "item-back"];
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("INVALID_Z_ORDER");
    document.zOrder = ["item-back", "missing"];
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("INVALID_Z_ORDER");
  });

  it("validates independent group membership and rejects dangling or undersized groups", () => {
    const document = migrated();
    document.groups = [{ id: "group-a", label: "A", createdAt: "2026-12-15T10:03:00.000Z" }];
    document.groupMemberships = [
      { id: "membership-a", groupId: "group-a", itemId: "item-back", createdAt: "2026-12-15T10:03:00.000Z" },
      { id: "membership-b", groupId: "group-a", itemId: "item-front", createdAt: "2026-12-15T10:03:00.000Z" },
    ];
    expect(validateInputWorkspaceDocumentV2(document)).toEqual([]);
    document.groupMemberships.pop();
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("GROUP_TOO_SMALL");
    document.groupMemberships = [
      { id: "membership-c", groupId: "missing", itemId: "item-back", createdAt: "2026-12-15T10:03:00.000Z" },
    ];
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("MISSING_MEMBERSHIP_GROUP");
  });

  it("allows an item to have memberships in multiple independent groups", () => {
    const document = migrated();
    document.groups = [
      { id: "group-a", createdAt: "2026-12-15T10:03:00.000Z" },
      { id: "group-b", createdAt: "2026-12-15T10:03:00.000Z" },
    ];
    document.groupMemberships = [
      { id: "membership-a1", groupId: "group-a", itemId: "item-back", createdAt: "2026-12-15T10:03:00.000Z" },
      { id: "membership-a2", groupId: "group-a", itemId: "item-front", createdAt: "2026-12-15T10:03:00.000Z" },
      { id: "membership-b1", groupId: "group-b", itemId: "item-back", createdAt: "2026-12-15T10:03:00.000Z" },
      { id: "membership-b2", groupId: "group-b", itemId: "item-front", createdAt: "2026-12-15T10:03:00.000Z" },
    ];
    expect(validateInputWorkspaceDocumentV2(document)).toEqual([]);
  });

  it("validates normalized image regions against original pixel dimensions", () => {
    const document = migrated();
    document.sourceRegions = [{
      id: "region-image", assetId: "photo-1",
      sourceFrame: { kind: "image-pixels", widthPx: 100, heightPx: 80, origin: "top-left" },
      polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.7 }, { u: 0.1, v: 0.7 }],
      createdAt: "2026-12-15T10:03:00.000Z",
    }];
    expect(validateInputWorkspaceDocumentV2(document)).toEqual([]);
    document.sourceRegions[0].polygon[2] = { u: 1.2, v: 0.7 };
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("INVALID_SOURCE_POLYGON");
  });

  it("validates PDF source frames against visible page bounds, rotation and UserUnit", () => {
    const document = migrated();
    document.sourceRegions = [{
      id: "region-pdf", assetId: "pdf-1",
      sourceFrame: {
        kind: "pdf-visible-page", pageIndex: 1,
        visibleBox: { x: 18, y: 20, width: 576, height: 752 },
        rotationDeg: 90, userUnit: 1,
        normalizedAgainst: "visible-box-after-rotation", origin: "top-left",
      },
      polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.7 }],
      createdAt: "2026-12-15T10:03:00.000Z",
    }];
    expect(validateInputWorkspaceDocumentV2(document)).toEqual([]);
    const frame = document.sourceRegions[0].sourceFrame;
    if (frame.kind !== "pdf-visible-page") throw new Error("Expected PDF source frame.");
    frame.visibleBox = { x: 18, y: 20, width: 0, height: 752 };
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("INVALID_PDF_SOURCE_FRAME");
    frame.visibleBox = { x: 18, y: 20, width: 576, height: 752 };
    frame.rotationDeg = 45 as 0;
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("INVALID_PDF_SOURCE_FRAME");
  });

  it("keeps spatial relationships separate from provenance and rejects symmetric duplicates", () => {
    const document = migrated();
    document.spatialRelationships = [
      { id: "rel-1", type: "overlaps", from: { kind: "item", id: "item-back" }, to: { kind: "item", id: "item-front" }, createdAt: "2026-12-15T10:03:00.000Z" },
      { id: "rel-2", type: "overlaps", from: { kind: "item", id: "item-front" }, to: { kind: "item", id: "item-back" }, createdAt: "2026-12-15T10:03:00.000Z" },
    ];
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("DUPLICATE_SPATIAL_RELATIONSHIP");
    document.spatialRelationships = [{
      id: "rel-3", type: "points-to",
      from: { kind: "item", id: "item-back" }, to: { kind: "source-region", id: "missing" },
      createdAt: "2026-12-15T10:03:00.000Z",
    }];
    expect(validateInputWorkspaceDocumentV2(document).map(entry => entry.code)).toContain("INVALID_SPATIAL_RELATIONSHIP");
  });

  it("stores derivation as provenance, not as a spatial relationship", () => {
    const document = migrated();
    document.provenance = [{
      id: "prov-1", entity: { kind: "item", id: "item-front" },
      source: { kind: "asset", id: "photo-1" }, activity: "transcribed",
      createdAt: "2026-12-15T10:03:00.000Z",
    }];
    expect(validateInputWorkspaceDocumentV2(document)).toEqual([]);
  });

  it("rejects invalid migration options and unsupported schema versions", () => {
    expect(() => migrateInputWorkspaceV1ToV2(v1(), { revisionId: "revision-1", updatedAt: "2026-12-15T10:02:00.000Z" })).toThrow(/new, non-empty revision ID/);
    expect(() => migrateInputWorkspaceV1ToV2(v1(), { revisionId: "revision-5", updatedAt: "not-a-date" })).toThrow(/valid updatedAt/);
    expect(() => parseInputWorkspaceDocumentJson('{"schemaVersion":99}')).toThrow(/Unsupported/);
  });
});
