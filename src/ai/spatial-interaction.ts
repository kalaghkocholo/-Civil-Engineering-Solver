/**
 * Stable, revision-aware spatial interaction primitives for Civil AI.
 *
 * Targets refer to persisted canvas item/group IDs, never transient screen
 * pixels. Their normalized anchor is resolved against current geometry on
 * every use, so pan, zoom and item movement do not detach the target.
 * This module emits declarative focus/highlight data; it never edits a drawing.
 */
import type { InputCanvasItem } from "../input/schema";
import type { InputWorkspaceDocumentAny } from "../input/schema-v2";
import {
  canvasToViewportPoint,
  centerViewportOnCanvasPoint,
  type ViewportPoint,
  type ViewportTransform,
} from "../input/viewport";

export type CanvasBounds = {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
};

export type SpatialAnchor = {
  /** Horizontal position inside target bounds, from 0 (left) to 1 (right). */
  readonly u: number;
  /** Vertical position inside target bounds, from 0 (top) to 1 (bottom). */
  readonly v: number;
};

export type CivilCanvasTarget = {
  readonly workspaceId: string;
  readonly sourceRevisionId: string;
  readonly entity: { readonly kind: "item" | "group"; readonly id: string };
  readonly anchor: SpatialAnchor;
};

export type CivilSpatialTargetResolution =
  | { readonly status: "resolved"; readonly target: CivilCanvasTarget; readonly revisionChanged: boolean;
      readonly itemIds: readonly string[]; readonly bounds: CanvasBounds; readonly canvasPoint: ViewportPoint;
      readonly screenPoint: ViewportPoint; readonly geometryQuality: "exact" | "approximate" }
  | { readonly status: "foreign-workspace" | "missing-item" | "missing-group" | "invalid-anchor" };

const isFinite = (value: number): boolean => Number.isFinite(value);

function boundsFromPoints(points: readonly ViewportPoint[]): CanvasBounds | null {
  if (!points.length || points.some(point => !isFinite(point.x) || !isFinite(point.y))) return null;
  return points.reduce<CanvasBounds>((bounds, point) => ({
    minX: Math.min(bounds.minX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x),
    maxY: Math.max(bounds.maxY, point.y),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}

function rotatedRectangleBounds(
  position: ViewportPoint,
  size: { width: number; height: number },
  rotationDeg: number,
): CanvasBounds | null {
  if (![position.x, position.y, size.width, size.height, rotationDeg].every(isFinite)
    || size.width <= 0 || size.height <= 0) return null;
  const angle = rotationDeg * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = size.width / 2;
  const halfHeight = size.height / 2;
  const corners = [
    { x: -halfWidth, y: -halfHeight }, { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight }, { x: -halfWidth, y: halfHeight },
  ].map(point => ({
    x: position.x + point.x * cos - point.y * sin,
    y: position.y + point.x * sin + point.y * cos,
  }));
  return boundsFromPoints(corners);
}

function itemBounds(item: InputCanvasItem): { bounds: CanvasBounds; quality: "exact" | "approximate" } | null {
  if (item.kind === "stroke") {
    const bounds = boundsFromPoints(item.points);
    return bounds ? { bounds, quality: "exact" } : null;
  }
  if (item.kind === "symbol" || item.kind === "asset-placement") {
    const bounds = rotatedRectangleBounds(item.position, item.size, item.rotationDeg);
    return bounds ? { bounds, quality: "exact" } : null;
  }
  const fontSize = item.fontSize ?? 18;
  const width = Math.max(fontSize * 0.6, item.text.length * fontSize * 0.6);
  const height = fontSize * 1.25;
  const bounds = rotatedRectangleBounds(
    { x: item.position.x + width / 2, y: item.position.y + height / 2 },
    { width, height },
    item.rotationDeg ?? 0,
  );
  return bounds ? { bounds, quality: "approximate" } : null;
}

function unionBounds(bounds: readonly CanvasBounds[]): CanvasBounds | null {
  if (!bounds.length) return null;
  return bounds.reduce<CanvasBounds>((result, current) => ({
    minX: Math.min(result.minX, current.minX),
    minY: Math.min(result.minY, current.minY),
    maxX: Math.max(result.maxX, current.maxX),
    maxY: Math.max(result.maxY, current.maxY),
  }), bounds[0]);
}

function resolveEntityGeometry(
  document: InputWorkspaceDocumentAny,
  entity: CivilCanvasTarget["entity"],
): { itemIds: string[]; bounds: CanvasBounds; quality: "exact" | "approximate" } | null {
  const itemById = new Map(document.items.map(item => [item.id, item]));
  const itemIds = entity.kind === "item"
    ? (itemById.has(entity.id) ? [entity.id] : [])
    : document.schemaVersion === 2
      ? document.groupMemberships.filter(membership => membership.groupId === entity.id)
        .map(membership => membership.itemId).filter(id => itemById.has(id))
      : [];
  if (!itemIds.length) return null;
  const geometries = itemIds.map(id => itemBounds(itemById.get(id)!)).filter(
    (geometry): geometry is { bounds: CanvasBounds; quality: "exact" | "approximate" } => geometry !== null,
  );
  const bounds = unionBounds(geometries.map(geometry => geometry.bounds));
  if (!bounds) return null;
  return {
    itemIds,
    bounds,
    quality: geometries.every(geometry => geometry.quality === "exact") ? "exact" : "approximate",
  };
}

/** Creates a stable target from the current persisted workspace revision. */
export function createCivilCanvasTarget(
  document: InputWorkspaceDocumentAny,
  entity: CivilCanvasTarget["entity"],
  anchor: SpatialAnchor = { u: 0.5, v: 0.5 },
): CivilCanvasTarget | null {
  if (![anchor.u, anchor.v].every(isFinite) || anchor.u < 0 || anchor.u > 1 || anchor.v < 0 || anchor.v > 1) {
    return null;
  }
  if (!resolveEntityGeometry(document, entity)) return null;
  return {
    workspaceId: document.metadata.id,
    sourceRevisionId: document.revision.id,
    entity: { ...entity },
    anchor: { ...anchor },
  };
}

/** Resolves a target against current geometry and current viewport transforms. */
export function resolveCivilCanvasTarget(
  document: InputWorkspaceDocumentAny,
  target: CivilCanvasTarget,
  viewport: ViewportTransform,
): CivilSpatialTargetResolution {
  if (target.workspaceId !== document.metadata.id) return { status: "foreign-workspace" };
  if (![target.anchor.u, target.anchor.v].every(isFinite)
    || target.anchor.u < 0 || target.anchor.u > 1 || target.anchor.v < 0 || target.anchor.v > 1) {
    return { status: "invalid-anchor" };
  }
  const geometry = resolveEntityGeometry(document, target.entity);
  if (!geometry) return { status: target.entity.kind === "item" ? "missing-item" : "missing-group" };
  const canvasPoint = {
    x: geometry.bounds.minX + (geometry.bounds.maxX - geometry.bounds.minX) * target.anchor.u,
    y: geometry.bounds.minY + (geometry.bounds.maxY - geometry.bounds.minY) * target.anchor.v,
  };
  return {
    status: "resolved",
    target,
    revisionChanged: target.sourceRevisionId !== document.revision.id,
    itemIds: geometry.itemIds,
    bounds: geometry.bounds,
    canvasPoint,
    screenPoint: canvasToViewportPoint(canvasPoint, viewport),
    geometryQuality: geometry.quality,
  };
}

/** Pure viewport command for bringing a resolved AI target into view. */
export function focusViewportOnCivilTarget(
  document: InputWorkspaceDocumentAny,
  target: CivilCanvasTarget,
  viewport: ViewportTransform,
  viewportSize: ViewportPoint,
): { resolution: CivilSpatialTargetResolution; viewport: ViewportTransform } {
  const resolution = resolveCivilCanvasTarget(document, target, viewport);
  return {
    resolution,
    viewport: resolution.status === "resolved"
      ? centerViewportOnCanvasPoint(viewport, resolution.canvasPoint, viewportSize)
      : viewport,
  };
}
