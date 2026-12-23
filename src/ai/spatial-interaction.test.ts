import { describe, expect, it } from "vitest";
import { migrateInputWorkspaceV1ToV2 } from "../input/schema-v2";
import { createCivilCanvasTarget, focusViewportOnCivilTarget, resolveCivilCanvasTarget } from "./spatial-interaction";
import type { InputWorkspaceDocument } from "../input/schema";

const createdAt = "2026-12-23T00:00:00.000Z";
function workspace(): InputWorkspaceDocument {
  return {
    format: "CIVIL_INPUT_WORKSPACE",
    schemaVersion: 1,
    metadata: { id: "workspace-1", title: "Test", createdAt, updatedAt: createdAt },
    revision: { id: "revision-1", number: 1 },
    coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
    items: [
      { id: "beam-1", sequence: 0, createdAt, kind: "stroke", points: [{ x: 10, y: 20 }, { x: 110, y: 20 }], pointer: "pen", color: "#000", width: 2 },
      { id: "label-1", sequence: 1, createdAt, kind: "text", position: { x: 40, y: 40 }, text: "تیر AB", fontSize: 20 },
      { id: "support-1", sequence: 2, createdAt, kind: "symbol", symbolType: "support-pinned", position: { x: 10, y: 30 }, size: { width: 12, height: 12 }, rotationDeg: 0 },
    ],
    assets: [],
  };
}

describe("Civil AI spatial interaction", () => {
  it("creates item targets using stable IDs and resolves them through pan and zoom", () => {
    const document = workspace();
    const target = createCivilCanvasTarget(document, { kind: "item", id: "beam-1" }, { u: 0.75, v: 0.5 });
    expect(target).not.toBeNull();
    const result = resolveCivilCanvasTarget(document, target!, { zoom: 2, pan: { x: 30, y: -10 } });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.canvasPoint).toEqual({ x: 85, y: 20 });
    expect(result.screenPoint).toEqual({ x: 200, y: 30 });
    expect(result.itemIds).toEqual(["beam-1"]);
  });

  it("re-resolves an item after it moves in a later revision", () => {
    const first = workspace();
    const target = createCivilCanvasTarget(first, { kind: "item", id: "beam-1" })!;
    const moved = { ...first, revision: { id: "revision-2", number: 2, parentRevisionId: "revision-1" },
      items: first.items.map(item => item.id === "beam-1" && item.kind === "stroke"
        ? { ...item, points: item.points.map(point => ({ ...point, x: point.x + 50 })) }
        : item) };
    const result = resolveCivilCanvasTarget(moved, target, { zoom: 1, pan: { x: 0, y: 0 } });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.revisionChanged).toBe(true);
    expect(result.canvasPoint).toEqual({ x: 110, y: 20 });
  });

  it("rejects foreign workspaces and missing items rather than pointing to stale pixels", () => {
    const document = workspace();
    const target = createCivilCanvasTarget(document, { kind: "item", id: "beam-1" })!;
    expect(resolveCivilCanvasTarget({ ...document, metadata: { ...document.metadata, id: "other" } }, target,
      { zoom: 1, pan: { x: 0, y: 0 } }).status).toBe("foreign-workspace");
    const deleted = { ...document, items: document.items.filter(item => item.id !== "beam-1") };
    expect(resolveCivilCanvasTarget(deleted, target, { zoom: 1, pan: { x: 0, y: 0 } }).status).toBe("missing-item");
  });

  it("resolves group targets to their current member geometry", () => {
    const v1 = workspace();
    const v2 = migrateInputWorkspaceV1ToV2(v1, { revisionId: "revision-2", updatedAt: createdAt });
    const grouped = { ...v2, groups: [{ id: "group-1", createdAt }],
      groupMemberships: [
        { id: "membership-1", groupId: "group-1", itemId: "beam-1", createdAt },
        { id: "membership-2", groupId: "group-1", itemId: "support-1", createdAt },
      ] };
    const target = createCivilCanvasTarget(grouped, { kind: "group", id: "group-1" });
    expect(target).not.toBeNull();
    const result = resolveCivilCanvasTarget(grouped, target!, { zoom: 1, pan: { x: 0, y: 0 } });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.itemIds).toEqual(["beam-1", "support-1"]);
    expect(result.bounds).toEqual({ minX: 10, minY: 20, maxX: 110, maxY: 42 });
  });

  it("uses top-left item positions and rotated centers for symbols and assets", () => {
    const document = workspace();
    const symbolTarget = createCivilCanvasTarget(document, { kind: "item", id: "support-1" }, { u: 0, v: 0 })!;
    const symbol = resolveCivilCanvasTarget(document, symbolTarget, { zoom: 1, pan: { x: 0, y: 0 } });
    expect(symbol.status).toBe("resolved");
    if (symbol.status === "resolved") expect(symbol.canvasPoint).toEqual({ x: 10, y: 30 });

    const withAsset = {
      ...document,
      items: [...document.items, {
        id: "asset-1", sequence: 3, createdAt, kind: "asset-placement" as const,
        assetId: "image-1", position: { x: 100, y: 200 }, size: { width: 20, height: 10 }, rotationDeg: 90,
      }],
    };
    const assetTarget = createCivilCanvasTarget(withAsset, { kind: "item", id: "asset-1" })!;
    const asset = resolveCivilCanvasTarget(withAsset, assetTarget, { zoom: 1, pan: { x: 0, y: 0 } });
    expect(asset.status).toBe("resolved");
    if (asset.status === "resolved") {
      expect(asset.bounds).toEqual({ minX: 105, minY: 195, maxX: 115, maxY: 215 });
      expect(asset.canvasPoint).toEqual({ x: 110, y: 205 });
    }
  });

  it("fails closed when a group is missing, incomplete, or contains invalid geometry", () => {
    const v2 = migrateInputWorkspaceV1ToV2(workspace(), { revisionId: "revision-2", updatedAt: createdAt });
    const base = { ...v2, groups: [{ id: "group-1", createdAt }],
      groupMemberships: [{ id: "membership-1", groupId: "group-1", itemId: "beam-1", createdAt }] };
    expect(createCivilCanvasTarget(base, { kind: "group", id: "missing-group" })).toBeNull();

    const incomplete = { ...base, groupMemberships: [
      ...base.groupMemberships,
      { id: "membership-2", groupId: "group-1", itemId: "deleted-item", createdAt },
    ] };
    expect(createCivilCanvasTarget(incomplete, { kind: "group", id: "group-1" })).toBeNull();

    const invalid = { ...base, items: base.items.map(item => item.id === "beam-1" && item.kind === "stroke"
      ? { ...item, points: [] } : item) };
    expect(createCivilCanvasTarget(invalid, { kind: "group", id: "group-1" })).toBeNull();
  });

  it("distinguishes invalid geometry from a deleted item", () => {
    const document = workspace();
    const invalid = { ...document, items: document.items.map(item => item.id === "support-1" && item.kind === "symbol"
      ? { ...item, size: { width: 0, height: 12 } } : item) };
    const target = createCivilCanvasTarget(document, { kind: "item", id: "support-1" })!;
    expect(resolveCivilCanvasTarget(invalid, target, { zoom: 1, pan: { x: 0, y: 0 } }).status).toBe("invalid-geometry");
  });

  it("marks text bounds as approximate and does not mutate document data", () => {
    const document = workspace();
    const target = createCivilCanvasTarget(document, { kind: "item", id: "label-1" })!;
    const result = resolveCivilCanvasTarget(document, target, { zoom: 1, pan: { x: 0, y: 0 } });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.geometryQuality).toBe("approximate");
    expect(document.items[1]).toMatchObject({ id: "label-1", text: "تیر AB" });
  });

  it("returns the unchanged viewport if the target is no longer resolvable", () => {
    const document = workspace();
    const target = createCivilCanvasTarget(document, { kind: "item", id: "beam-1" })!;
    const viewport = { zoom: 1.5, pan: { x: 4, y: 9 } };
    const result = focusViewportOnCivilTarget({ ...document, items: [] }, target, viewport, { x: 400, y: 800 });
    expect(result.resolution.status).toBe("missing-item");
    expect(result.viewport).toEqual(viewport);
  });
});
