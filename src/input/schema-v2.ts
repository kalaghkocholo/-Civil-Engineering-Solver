/**
 * Version 2 of the solver-neutral freeform input workspace contract.
 *
 * Kept separate from schema.ts so existing v1 callers and persisted data
 * remain source- and wire-compatible. This module is deliberately pure:
 * it does not read/write IndexedDB, mutate Blobs, or infer FEM semantics.
 */
import {
  INPUT_WORKSPACE_FORMAT,
  MAX_INPUT_WORKSPACE_JSON_BYTES,
  parseInputWorkspaceJson,
  validateInputWorkspaceDocument,
  type InputAssetReference,
  type InputCanvasItem,
  type InputWorkspaceDocument,
  type InputWorkspaceValidationIssue,
} from "./schema";

export type InputWorkspaceDocumentV1 = InputWorkspaceDocument;
export type InputWorkspaceDocumentAny = InputWorkspaceDocumentV1 | InputWorkspaceDocumentV2;

export type InputCanvasGroupV2 = { id: string; label?: string; createdAt: string };
export type InputGroupMembershipV2 = { id: string; groupId: string; itemId: string; createdAt: string };

export type InputSourceFrameV2 =
  | { kind: "image-pixels"; widthPx: number; heightPx: number; origin: "top-left" }
  | {
      kind: "pdf-visible-page";
      pageIndex: number;
      mediaBox: { x: number; y: number; width: number; height: number };
      /** Effective CropBox in PDF default user space, after applying PDF box fallback rules. */
      cropBox: { x: number; y: number; width: number; height: number };
      rotationDeg: 0 | 90 | 180 | 270;
      userUnit: number;
      normalizedAgainst: "crop-box-after-rotation";
      origin: "top-left";
    };

export type InputSourceRegionV2 = {
  id: string;
  assetId: string;
  sourceFrame: InputSourceFrameV2;
  /** Polygon vertices normalized to [0,1] in sourceFrame, not canvas coordinates. */
  polygon: Array<{ u: number; v: number }>;
  createdAt: string;
};

export type InputSpatialEndpointV2 =
  | { kind: "item"; id: string }
  | { kind: "group"; id: string }
  | { kind: "source-region"; id: string };

export type InputSpatialRelationshipTypeV2 = "contains" | "overlaps" | "adjacent-to" | "points-to";
export type InputSpatialRelationshipV2 = {
  id: string;
  type: InputSpatialRelationshipTypeV2;
  from: InputSpatialEndpointV2;
  to: InputSpatialEndpointV2;
  createdAt: string;
};

export type InputProvenanceEndpointV2 =
  | InputSpatialEndpointV2
  | { kind: "asset"; id: string };
export type InputProvenanceActivityV2 =
  | "captured" | "imported" | "annotated" | "transcribed" | "recognized"
  | "transformed" | "derived" | "unknown";
export type InputProvenanceRecordV2 = {
  id: string;
  entity: InputProvenanceEndpointV2;
  source: InputProvenanceEndpointV2;
  activity: InputProvenanceActivityV2;
  createdAt: string;
  agent?: string;
};

export type InputWorkspaceDocumentV2 = Omit<InputWorkspaceDocumentV1, "schemaVersion"> & {
  schemaVersion: 2;
  /** Bottom-to-top visual paint order; each item ID occurs exactly once. */
  zOrder: string[];
  groups: InputCanvasGroupV2[];
  groupMemberships: InputGroupMembershipV2[];
  sourceRegions: InputSourceRegionV2[];
  spatialRelationships: InputSpatialRelationshipV2[];
  /** Data lineage is intentionally not a spatial relationship. */
  provenance: InputProvenanceRecordV2[];
};

export type InputWorkspaceMigrationOptionsV1ToV2 = { revisionId: string; updatedAt: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isValidDate = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && Number.isFinite(Date.parse(value));
const spatialTypes = new Set<InputSpatialRelationshipTypeV2>(["contains", "overlaps", "adjacent-to", "points-to"]);
const provenanceActivities = new Set<InputProvenanceActivityV2>([
  "captured", "imported", "annotated", "transcribed", "recognized", "transformed", "derived", "unknown",
]);

function issue(
  issues: InputWorkspaceValidationIssue[],
  code: string,
  message: string,
  extra: Pick<InputWorkspaceValidationIssue, "itemId" | "assetId"> = {},
): void {
  issues.push({ code, severity: "error", message, ...extra });
}

function polygonArea(points: Array<{ u: number; v: number }>): number {
  let twiceArea = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    twiceArea += current.u * next.v - next.u * current.v;
  }
  return Math.abs(twiceArea) / 2;
}

function orientation(a: { u: number; v: number }, b: { u: number; v: number }, c: { u: number; v: number }): number {
  return (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
}

function onSegment(a: { u: number; v: number }, b: { u: number; v: number }, point: { u: number; v: number }): boolean {
  const epsilon = 1e-12;
  return Math.abs(orientation(a, b, point)) <= epsilon
    && point.u >= Math.min(a.u, b.u) - epsilon && point.u <= Math.max(a.u, b.u) + epsilon
    && point.v >= Math.min(a.v, b.v) - epsilon && point.v <= Math.max(a.v, b.v) + epsilon;
}

function segmentsIntersect(
  a: { u: number; v: number }, b: { u: number; v: number },
  c: { u: number; v: number }, d: { u: number; v: number },
): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const epsilon = 1e-12;
  if (((o1 > epsilon && o2 < -epsilon) || (o1 < -epsilon && o2 > epsilon))
    && ((o3 > epsilon && o4 < -epsilon) || (o3 < -epsilon && o4 > epsilon))) return true;
  return onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

function polygonHasSelfIntersection(points: Array<{ u: number; v: number }>): boolean {
  const count = points.length;
  for (let first = 0; first < count; first += 1) {
    const firstNext = (first + 1) % count;
    for (let second = first + 1; second < count; second += 1) {
      const secondNext = (second + 1) % count;
      if (firstNext === second || secondNext === first) continue;
      if (segmentsIntersect(points[first], points[firstNext], points[second], points[secondNext])) return true;
    }
  }
  return false;
}

function endpointKey(endpoint: InputProvenanceEndpointV2): string {
  return endpoint.kind + ":" + endpoint.id;
}

function validBox(value: unknown): value is { x: number; y: number; width: number; height: number } {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y)
    && isFiniteNumber(value.width) && value.width > 0
    && isFiniteNumber(value.height) && value.height > 0;
}

function validateBaseV1(value: Record<string, unknown>): InputWorkspaceValidationIssue[] {
  // Reuse every established v1 invariant while leaving the supplied object untouched.
  return validateInputWorkspaceDocument({ ...value, schemaVersion: 1 });
}

/** Deterministic validation; no OCR, recognition, geometry inference or solver mapping. */
export function validateInputWorkspaceDocumentV2(value: unknown): InputWorkspaceValidationIssue[] {
  if (!isRecord(value)) {
    return [{ code: "INVALID_DOCUMENT", severity: "error", message: "Input workspace must be an object." }];
  }
  const issues = validateBaseV1(value);
  if (value.format !== INPUT_WORKSPACE_FORMAT) issue(issues, "INVALID_FORMAT", "Unsupported input workspace format.");
  if (value.schemaVersion !== 2) issue(issues, "UNSUPPORTED_SCHEMA_VERSION", "Expected input workspace schema version 2.");

  const items = Array.isArray(value.items) ? value.items as InputCanvasItem[] : [];
  const assets = Array.isArray(value.assets) ? value.assets as InputAssetReference[] : [];
  const itemIds = new Set(items.map(item => item.id));
  const assetById = new Map(assets.map(asset => [asset.id, asset]));
  const allIds = new Set<string>([...itemIds, ...assetById.keys()]);

  if (!Array.isArray(value.zOrder)) {
    issue(issues, "INVALID_Z_ORDER", "zOrder must be an array of item IDs.");
  } else {
    const zOrder = value.zOrder;
    const seen = new Set<string>();
    for (const id of zOrder) {
      if (!isNonEmptyString(id) || !itemIds.has(id) || seen.has(id)) {
        issue(issues, "INVALID_Z_ORDER", "zOrder must contain each existing item ID exactly once.");
        break;
      }
      seen.add(id);
    }
    if (seen.size !== itemIds.size || zOrder.length !== itemIds.size) {
      issue(issues, "INVALID_Z_ORDER", "zOrder must be a complete permutation of the item IDs.");
    }
  }

  const groups = Array.isArray(value.groups) ? value.groups : null;
  const memberships = Array.isArray(value.groupMemberships) ? value.groupMemberships : null;
  const regions = Array.isArray(value.sourceRegions) ? value.sourceRegions : null;
  const relationships = Array.isArray(value.spatialRelationships) ? value.spatialRelationships : null;
  const provenance = Array.isArray(value.provenance) ? value.provenance : null;
  if (!groups) issue(issues, "INVALID_GROUPS", "groups must be an array.");
  if (!memberships) issue(issues, "INVALID_GROUP_MEMBERSHIPS", "groupMemberships must be an array.");
  if (!regions) issue(issues, "INVALID_SOURCE_REGIONS", "sourceRegions must be an array.");
  if (!relationships) issue(issues, "INVALID_SPATIAL_RELATIONSHIPS", "spatialRelationships must be an array.");
  if (!provenance) issue(issues, "INVALID_PROVENANCE", "provenance must be an array.");

  const groupIds = new Set<string>();
  if (groups) {
    for (const raw of groups) {
      if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isValidDate(raw.createdAt)
        || (raw.label !== undefined && (typeof raw.label !== "string" || raw.label.trim().length === 0 || raw.label.length > 80))) {
        issue(issues, "INVALID_GROUP", "Each group requires a unique ID and valid creation timestamp.");
        continue;
      }
      if (allIds.has(raw.id) || groupIds.has(raw.id)) {
        issue(issues, "DUPLICATE_GROUP_ID", "Group IDs must be unique and distinct from item and asset IDs.");
      }
      groupIds.add(raw.id);
      allIds.add(raw.id);
    }
  }

  const membershipIds = new Set<string>();
  const groupMemberCounts = new Map<string, number>();
  const membershipPairs = new Set<string>();
  if (memberships) {
    for (const raw of memberships) {
      if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.groupId)
        || !isNonEmptyString(raw.itemId) || !isValidDate(raw.createdAt)) {
        issue(issues, "INVALID_GROUP_MEMBERSHIP", "Membership requires IDs for group and item plus a valid timestamp.");
        continue;
      }
      if (membershipIds.has(raw.id)) issue(issues, "DUPLICATE_MEMBERSHIP_ID", "Membership IDs must be unique.");
      membershipIds.add(raw.id);
      if (!groupIds.has(raw.groupId)) issue(issues, "MISSING_MEMBERSHIP_GROUP", "Membership references a missing group.");
      if (!itemIds.has(raw.itemId)) issue(issues, "MISSING_MEMBERSHIP_ITEM", "Membership references a missing item.");
      const pair = raw.groupId + "\u0000" + raw.itemId;
      if (membershipPairs.has(pair)) issue(issues, "DUPLICATE_GROUP_MEMBERSHIP", "The same item cannot be added to one group twice.");
      membershipPairs.add(pair);
      groupMemberCounts.set(raw.groupId, (groupMemberCounts.get(raw.groupId) ?? 0) + 1);
    }
  }
  for (const groupId of groupIds) {
    if ((groupMemberCounts.get(groupId) ?? 0) < 2) {
      issue(issues, "GROUP_TOO_SMALL", "A persisted canvas group must contain at least two items.");
    }
  }

  const regionIds = new Set<string>();
  if (regions) {
    for (const raw of regions) {
      if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isNonEmptyString(raw.assetId)
        || !isValidDate(raw.createdAt) || !Array.isArray(raw.polygon)) {
        issue(issues, "INVALID_SOURCE_REGION", "Source region requires an ID, asset reference, polygon and timestamp.");
        continue;
      }
      if (allIds.has(raw.id) || regionIds.has(raw.id)) issue(issues, "DUPLICATE_SOURCE_REGION_ID", "Source-region IDs must be unique.");
      regionIds.add(raw.id);
      allIds.add(raw.id);
      const asset = assetById.get(raw.assetId);
      if (!asset) issue(issues, "MISSING_SOURCE_REGION_ASSET", "Source region references a missing asset.", { assetId: raw.assetId });
      const frame = raw.sourceFrame;
      if (!isRecord(frame)) {
        issue(issues, "INVALID_SOURCE_FRAME", "Source region must declare its source coordinate frame.");
      } else if (frame.kind === "image-pixels") {
        if (!isFiniteNumber(frame.widthPx) || frame.widthPx <= 0 || !Number.isInteger(frame.widthPx)
          || !isFiniteNumber(frame.heightPx) || frame.heightPx <= 0 || !Number.isInteger(frame.heightPx)
          || frame.origin !== "top-left" || (asset && !asset.mimeType.startsWith("image/"))) {
          issue(issues, "INVALID_IMAGE_SOURCE_FRAME", "Image frame requires positive pixel dimensions, top-left origin and an image asset.");
        }
        if (asset?.pixelSize && (asset.pixelSize.width !== frame.widthPx || asset.pixelSize.height !== frame.heightPx)) {
          issue(issues, "SOURCE_FRAME_DIMENSION_MISMATCH", "Image source-frame dimensions must match the original asset metadata.");
        }
      } else if (frame.kind === "pdf-visible-page") {
        if (!Number.isInteger(frame.pageIndex) || (frame.pageIndex as number) < 0
          || !validBox(frame.mediaBox) || !validBox(frame.cropBox)
          || ![0, 90, 180, 270].includes(frame.rotationDeg as number)
          || !isFiniteNumber(frame.userUnit) || frame.userUnit <= 0
          || frame.normalizedAgainst !== "crop-box-after-rotation" || frame.origin !== "top-left"
          || (asset && asset.mimeType !== "application/pdf")) {
          issue(issues, "INVALID_PDF_SOURCE_FRAME", "PDF frame requires page index, MediaBox, effective CropBox, rotation, positive UserUnit and visible-page coordinate semantics.");
        } else {
          const media = frame.mediaBox as { x: number; y: number; width: number; height: number };
          const crop = frame.cropBox as { x: number; y: number; width: number; height: number };
          const epsilon = 1e-8;
          if (crop.x < media.x - epsilon || crop.y < media.y - epsilon
            || crop.x + crop.width > media.x + media.width + epsilon
            || crop.y + crop.height > media.y + media.height + epsilon) {
            issue(issues, "PDF_CROP_OUTSIDE_MEDIA_BOX", "Effective PDF CropBox must lie within the MediaBox.");
          }
          if (asset?.pageCount !== undefined && (frame.pageIndex as number) >= asset.pageCount) {
            issue(issues, "PDF_SOURCE_PAGE_OUT_OF_RANGE", "PDF source-region page index is outside the asset page count.", { assetId: raw.assetId });
          }
        }
      } else {
        issue(issues, "UNKNOWN_SOURCE_FRAME", "Unsupported source coordinate frame.");
      }

      const points = raw.polygon;
      if (points.length < 3 || points.some(point => !isRecord(point)
        || !isFiniteNumber(point.u) || !isFiniteNumber(point.v)
        || point.u < 0 || point.u > 1 || point.v < 0 || point.v > 1)) {
        issue(issues, "INVALID_SOURCE_POLYGON", "Source polygon requires at least three finite normalized vertices in [0,1].");
      } else if (polygonArea(points as Array<{ u: number; v: number }>) <= 1e-12) {
        issue(issues, "DEGENERATE_SOURCE_POLYGON", "Source polygon must have non-zero area.");
      } else if (polygonHasSelfIntersection(points as Array<{ u: number; v: number }>)) {
        issue(issues, "SELF_INTERSECTING_SOURCE_POLYGON", "Source polygon edges must not cross or touch non-adjacent edges.");
      }
    }
  }

  const endpointExists = (raw: unknown, allowAsset: boolean): raw is InputProvenanceEndpointV2 => {
    if (!isRecord(raw) || !isNonEmptyString(raw.id) || typeof raw.kind !== "string") return false;
    if (raw.kind === "item") return itemIds.has(raw.id);
    if (raw.kind === "group") return groupIds.has(raw.id);
    if (raw.kind === "source-region") return regionIds.has(raw.id);
    return allowAsset && raw.kind === "asset" && assetById.has(raw.id);
  };

  const relationshipIds = new Set<string>();
  const relationshipKeys = new Set<string>();
  if (relationships) {
    for (const raw of relationships) {
      if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isValidDate(raw.createdAt)
        || !spatialTypes.has(raw.type as InputSpatialRelationshipTypeV2)
        || !endpointExists(raw.from, false) || !endpointExists(raw.to, false)) {
        issue(issues, "INVALID_SPATIAL_RELATIONSHIP", "Spatial relationship requires a supported type and existing item/group/source-region endpoints.");
        continue;
      }
      if (relationshipIds.has(raw.id)) issue(issues, "DUPLICATE_RELATIONSHIP_ID", "Relationship IDs must be unique.");
      relationshipIds.add(raw.id);
      const from = raw.from as InputSpatialEndpointV2;
      const to = raw.to as InputSpatialEndpointV2;
      const fromKey = endpointKey(from);
      const toKey = endpointKey(to);
      if (fromKey === toKey) issue(issues, "SELF_REFERENTIAL_RELATIONSHIP", "A relationship cannot point to itself.");
      const symmetric = raw.type === "overlaps" || raw.type === "adjacent-to";
      const ordered = symmetric && fromKey > toKey ? [toKey, fromKey] : [fromKey, toKey];
      const key = String(raw.type) + "\u0000" + ordered.join("\u0000");
      if (relationshipKeys.has(key)) issue(issues, "DUPLICATE_SPATIAL_RELATIONSHIP", "Duplicate relationship or reversed duplicate of a symmetric relationship.");
      relationshipKeys.add(key);
    }
  }

  const provenanceIds = new Set<string>();
  if (provenance) {
    for (const raw of provenance) {
      if (!isRecord(raw) || !isNonEmptyString(raw.id) || !isValidDate(raw.createdAt)
        || !provenanceActivities.has(raw.activity as InputProvenanceActivityV2)
        || !endpointExists(raw.entity, true) || !endpointExists(raw.source, true)
        || (raw.agent !== undefined && !isNonEmptyString(raw.agent))) {
        issue(issues, "INVALID_PROVENANCE_RECORD", "Provenance requires an activity and existing entity/source endpoints.");
        continue;
      }
      if (provenanceIds.has(raw.id)) issue(issues, "DUPLICATE_PROVENANCE_ID", "Provenance record IDs must be unique.");
      provenanceIds.add(raw.id);
      if (endpointKey(raw.entity as InputProvenanceEndpointV2) === endpointKey(raw.source as InputProvenanceEndpointV2)) {
        issue(issues, "SELF_REFERENTIAL_PROVENANCE", "A provenance entity cannot cite itself as its source.");
      }
    }
  }
  return issues;
}

export function parseInputWorkspaceV1Json(source: string): InputWorkspaceDocumentV1 {
  return parseInputWorkspaceJson(source);
}

export function parseInputWorkspaceV2Json(source: string): InputWorkspaceDocumentV2 {
  if (new TextEncoder().encode(source).byteLength > MAX_INPUT_WORKSPACE_JSON_BYTES) {
    throw new Error("Input workspace JSON exceeds the 20 MB limit; store binary assets separately.");
  }
  let value: unknown;
  try { value = JSON.parse(source); } catch { throw new Error("Input workspace is not valid JSON."); }
  const errors = validateInputWorkspaceDocumentV2(value).filter(entry => entry.severity === "error");
  if (errors.length > 0) throw new Error("Invalid input workspace v2: " + errors.map(entry => entry.code).join(", ") + ".");
  return value as InputWorkspaceDocumentV2;
}

/** Version-dispatching parser; existing v1 parser remains unchanged for legacy callers. */
export function parseInputWorkspaceDocumentJson(source: string): InputWorkspaceDocumentAny {
  if (new TextEncoder().encode(source).byteLength > MAX_INPUT_WORKSPACE_JSON_BYTES) {
    throw new Error("Input workspace JSON exceeds the 20 MB limit; store binary assets separately.");
  }
  let value: unknown;
  try { value = JSON.parse(source); } catch { throw new Error("Input workspace is not valid JSON."); }
  if (!isRecord(value)) throw new Error("Invalid input workspace: document must be an object.");
  if (value.schemaVersion === 1) return parseInputWorkspaceV1Json(source);
  if (value.schemaVersion === 2) return parseInputWorkspaceV2Json(source);
  throw new Error("Unsupported input workspace schema version.");
}

export function inputWorkspaceV2ToJson(document: InputWorkspaceDocumentV2): string {
  parseInputWorkspaceV2Json(JSON.stringify(document));
  return JSON.stringify(document, null, 2);
}

/**
 * Pure deterministic migration. The existing items array order is authoritative;
 * sequence is creation metadata and is never sorted or rewritten. Blob bytes are
 * outside this function and are never read, copied, transformed or deleted.
 */
export function migrateInputWorkspaceV1ToV2(
  document: InputWorkspaceDocumentV1,
  options: InputWorkspaceMigrationOptionsV1ToV2,
): InputWorkspaceDocumentV2 {
  const errors = validateInputWorkspaceDocument(document).filter(entry => entry.severity === "error");
  if (errors.length > 0) throw new Error("Cannot migrate invalid v1 workspace: " + errors.map(entry => entry.code).join(", ") + ".");
  if (!isNonEmptyString(options.revisionId) || options.revisionId === document.revision.id) {
    throw new Error("Migration requires a new, non-empty revision ID.");
  }
  if (!isValidDate(options.updatedAt)) throw new Error("Migration requires a valid updatedAt timestamp.");

  const migrated: InputWorkspaceDocumentV2 = {
    ...document,
    schemaVersion: 2,
    metadata: { ...document.metadata, updatedAt: options.updatedAt },
    revision: {
      id: options.revisionId,
      number: document.revision.number + 1,
      parentRevisionId: document.revision.id,
    },
    // Never sort by sequence: v1 render order is document.items array order.
    zOrder: document.items.map(item => item.id),
    groups: [],
    groupMemberships: [],
    sourceRegions: [],
    spatialRelationships: [],
    provenance: [],
  };
  const migratedErrors = validateInputWorkspaceDocumentV2(migrated).filter(entry => entry.severity === "error");
  if (migratedErrors.length > 0) {
    throw new Error("Migrated workspace failed v2 validation: " + migratedErrors.map(entry => entry.code).join(", ") + ".");
  }
  return migrated;
}
