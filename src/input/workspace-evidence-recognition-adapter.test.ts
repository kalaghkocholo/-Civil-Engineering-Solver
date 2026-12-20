import { describe, expect, it } from "vitest";
import {
  createWorkspaceEvidenceSnapshot,
  type WorkspaceEvidenceSnapshotV1,
} from "./workspace-evidence-snapshot";
import type { InputWorkspaceDocument } from "./schema";
import { migrateInputWorkspaceV1ToV2 } from "./schema-v2";
import {
  createRecognitionProviderRequest,
  RECOGNITION_PROVIDER_REQUEST_FORMAT,
} from "./workspace-evidence-recognition-adapter";

const workspace = (): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-adapter-1",
    title: "Recognition adapter source",
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-19T10:01:00.000Z",
  },
  revision: { id: "revision-adapter-1", number: 1 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  assets: [{
    id: "asset-adapter-1",
    fileName: "diagram.png",
    mimeType: "image/png",
    sizeBytes: 2048,
    acquisition: "photo-library",
    createdAt: "2026-12-19T10:00:05.000Z",
    pixelSize: { width: 640, height: 480 },
  }],
  items: [
    {
      id: "stroke-erased",
      kind: "stroke",
      sequence: 0,
      createdAt: "2026-12-19T10:00:10.000Z",
      pointer: "pen",
      color: "#111111",
      width: 2,
      erased: true,
      points: [{ x: 1, y: 2, t: 0, pressure: 0.4 }, { x: 3, y: 4, t: 10, pressure: 0.8 }],
    },
    {
      id: "text-source",
      kind: "text",
      sequence: 1,
      createdAt: "2026-12-19T10:00:11.000Z",
      position: { x: 20, y: 30 },
      text: "بار 20 kN",
      mathMode: "latex",
      fontSize: 16,
      rotationDeg: 5,
    },
    {
      id: "stroke-active",
      kind: "stroke",
      sequence: 2,
      createdAt: "2026-12-19T10:00:12.000Z",
      pointer: "touch",
      color: "#222222",
      width: 3,
      points: [{ x: 10, y: 12, t: 1 }, { x: 30, y: 42, t: 2, pressure: 0.7 }],
    },
    {
      id: "symbol-outside-slice",
      kind: "symbol",
      sequence: 3,
      createdAt: "2026-12-19T10:00:13.000Z",
      symbolType: "support-pinned",
      position: { x: 40, y: 50 },
      size: { width: 20, height: 20 },
      rotationDeg: 0,
    },
    {
      id: "placement-outside-slice",
      kind: "asset-placement",
      sequence: 4,
      createdAt: "2026-12-19T10:00:14.000Z",
      assetId: "asset-adapter-1",
      position: { x: 60, y: 70 },
      size: { width: 100, height: 80 },
      rotationDeg: 0,
    },
  ],
});

function snapshotV1(): WorkspaceEvidenceSnapshotV1 {
  return createWorkspaceEvidenceSnapshot(workspace());
}

describe("workspace evidence recognition adapter", () => {
  it("creates a provider-neutral request bound to the exact workspace revision", () => {
    const snapshot = snapshotV1();
    const request = createRecognitionProviderRequest(snapshot);

    expect(request.format).toBe(RECOGNITION_PROVIDER_REQUEST_FORMAT);
    expect(request.requestVersion).toBe(1);
    expect(request.source).toEqual({
      workspaceId: "workspace-adapter-1",
      inputRevisionId: "revision-adapter-1",
      workspaceSchemaVersion: 1,
    });
    expect(request.coordinateSpace).toEqual({
      kind: "logical-canvas",
      unit: "logical-unit",
      origin: "top-left",
    });
  });

  it("includes active text and strokes with original item references and ordering", () => {
    const request = createRecognitionProviderRequest(snapshotV1());

    expect(request.items.map(item => [item.kind, item.sourceRef.itemId, item.sourceOrder, item.paintOrder]))
      .toEqual([
        ["text", "text-source", 1, 1],
        ["stroke", "stroke-active", 2, 2],
      ]);
    expect(request.items[0].sourceItem.kind === "text" && request.items[0].sourceItem.text)
      .toBe("بار 20 kN");
    expect(request.items[0].sourceItem.kind === "text" && request.items[0].sourceItem.mathMode)
      .toBe("latex");
    expect(request.items[1].sourceItem.kind === "stroke" && request.items[1].sourceItem.points[1])
      .toEqual({ x: 30, y: 42, t: 2, pressure: 0.7 });
  });

  it("excludes erased strokes from active input but records their original identity", () => {
    const snapshot = snapshotV1();
    const request = createRecognitionProviderRequest(snapshot);

    expect(request.items.some(item => item.sourceRef.itemId === "stroke-erased")).toBe(false);
    expect(request.excludedItems).toEqual([{
      kind: "stroke",
      itemId: "stroke-erased",
      sourceOrder: 0,
      paintOrder: 0,
      reason: "erased-source-stroke",
    }]);
    const erased = snapshot.items.find(item => item.kind === "stroke" && item.sourceItem.id === "stroke-erased");
    expect(erased?.kind === "stroke" && erased.sourceItem.erased).toBe(true);
  });

  it("keeps unsupported items and asset-byte limitations explicit", () => {
    const request = createRecognitionProviderRequest(snapshotV1());

    expect(request.omittedItems.map(item => [item.id, item.reason])).toEqual([
      ["symbol-outside-slice", "symbol-not-in-first-evidence-slice"],
      ["placement-outside-slice", "asset-placement-not-in-first-evidence-slice"],
    ]);
    expect(request.sourceAssets).toHaveLength(1);
    expect(request.sourceAssets[0].id).toBe("asset-adapter-1");
    expect(request.assetPayloadsIncluded).toBe(false);
    expect(JSON.stringify(request)).not.toContain("data:image/");
  });

  it("detaches request item geometry and asset metadata from the snapshot", () => {
    const snapshot = snapshotV1();
    const request = createRecognitionProviderRequest(snapshot);
    const mutableRequest = request as unknown as {
      items: Array<{ sourceItem: { position?: { x: number }; points?: Array<{ x: number }> } }>;
      sourceAssets: Array<{ pixelSize?: { width: number } }>;
    };

    mutableRequest.items[0].sourceItem.position!.x = 999;
    mutableRequest.items[1].sourceItem.points![0].x = 888;
    mutableRequest.sourceAssets[0].pixelSize!.width = 777;

    const text = snapshot.items.find(item => item.kind === "text");
    const stroke = snapshot.items.find(item => item.kind === "stroke" && item.sourceItem.id === "stroke-active");
    expect(text?.kind === "text" && text.sourceItem.position.x).toBe(20);
    expect(stroke?.kind === "stroke" && stroke.sourceItem.points[0].x).toBe(10);
    expect(snapshot.sourceAssets[0].pixelSize?.width).toBe(640);
  });

  it("preserves v2 context without reinterpreting spatial relations", () => {
    const migrated = migrateInputWorkspaceV1ToV2(workspace(), {
      revisionId: "revision-adapter-v2",
      updatedAt: "2026-12-19T10:02:00.000Z",
    });
    migrated.groups = [{
      id: "group-adapter",
      label: "Load annotation",
      createdAt: "2026-12-19T10:02:01.000Z",
    }];
    // A persisted canvas group must contain at least two items (schema-v2 GROUP_TOO_SMALL).
    migrated.groupMemberships = [
      {
        id: "membership-adapter",
        groupId: "group-adapter",
        itemId: "text-source",
        createdAt: "2026-12-19T10:02:02.000Z",
      },
      {
        id: "membership-adapter-2",
        groupId: "group-adapter",
        itemId: "stroke-active",
        createdAt: "2026-12-19T10:02:02.500Z",
      },
    ];
    migrated.sourceRegions = [{
      id: "region-adapter",
      assetId: "asset-adapter-1",
      sourceFrame: { kind: "image-pixels", widthPx: 640, heightPx: 480, origin: "top-left" },
      polygon: [{ u: 0.1, v: 0.1 }, { u: 0.8, v: 0.1 }, { u: 0.8, v: 0.8 }],
      createdAt: "2026-12-19T10:02:03.000Z",
    }];
    migrated.spatialRelationships = [{
      id: "relation-adapter",
      type: "points-to",
      from: { kind: "item", id: "text-source" },
      to: { kind: "source-region", id: "region-adapter" },
      createdAt: "2026-12-19T10:02:04.000Z",
    }];
    migrated.provenance = [{
      id: "provenance-adapter",
      entity: { kind: "item", id: "text-source" },
      source: { kind: "asset", id: "asset-adapter-1" },
      activity: "transcribed",
      createdAt: "2026-12-19T10:02:05.000Z",
      agent: "user",
    }];

    const request = createRecognitionProviderRequest(createWorkspaceEvidenceSnapshot(migrated));
    expect(request.source.workspaceSchemaVersion).toBe(2);
    expect(request.v2Context?.groups).toEqual(migrated.groups);
    expect(request.v2Context?.sourceRegions).toEqual(migrated.sourceRegions);
    expect(request.v2Context?.spatialRelationships).toEqual(migrated.spatialRelationships);
    expect(request.v2Context?.provenance).toEqual(migrated.provenance);
  });

  it("rejects an unsupported snapshot envelope", () => {
    expect(() => createRecognitionProviderRequest({
      ...snapshotV1(),
      snapshotVersion: 99,
    } as unknown as WorkspaceEvidenceSnapshotV1)).toThrow(/unsupported or invalid evidence snapshot/i);
  });
});
