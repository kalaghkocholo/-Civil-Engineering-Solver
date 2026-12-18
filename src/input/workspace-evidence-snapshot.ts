/**
 * Deterministic, solver-neutral snapshot of the supported input workspace
 * evidence. This module copies source data; it does not read Blobs, persist
 * records, perform recognition, infer engineering semantics, or mutate input.
 */
import {
  validateInputWorkspaceDocument,
  type InputAssetReference,
  type InputCanvasCoordinateSpace,
  type InputStrokeItem,
  type InputTextItem,
  type InputWorkspaceDocument,
  type InputWorkspaceValidationIssue,
} from "./schema";
import {
  validateInputWorkspaceDocumentV2,
  type InputWorkspaceDocumentAny,
  type InputWorkspaceDocumentV2,
} from "./schema-v2";

export const WORKSPACE_EVIDENCE_SNAPSHOT_FORMAT = "CIVIL_WORKSPACE_EVIDENCE_SNAPSHOT" as const;
export const WORKSPACE_EVIDENCE_SNAPSHOT_VERSION = 1 as const;

type DeepReadonly<T> = T extends readonly (infer Item)[]
  ? readonly DeepReadonly<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
    : T;

export type WorkspaceEvidenceItemV1 =
  | {
      readonly kind: "text";
      readonly sourceOrder: number;
      readonly paintOrder: number;
      readonly sourceItem: DeepReadonly<InputTextItem>;
    }
  | {
      readonly kind: "stroke";
      readonly sourceOrder: number;
      readonly paintOrder: number;
      readonly sourceItem: DeepReadonly<InputStrokeItem>;
    };

export type WorkspaceEvidenceOmittedItemV1 = {
  readonly id: string;
  readonly kind: "symbol" | "asset-placement";
  readonly sourceOrder: number;
  readonly paintOrder: number;
  readonly reason: "symbol-not-in-first-evidence-slice" | "asset-placement-not-in-first-evidence-slice";
};

export type WorkspaceEvidenceV2ContextV1 = {
  readonly zOrder: readonly string[];
  readonly groups: DeepReadonly<InputWorkspaceDocumentV2["groups"]>;
  readonly groupMemberships: DeepReadonly<InputWorkspaceDocumentV2["groupMemberships"]>;
  readonly sourceRegions: DeepReadonly<InputWorkspaceDocumentV2["sourceRegions"]>;
  readonly spatialRelationships: DeepReadonly<InputWorkspaceDocumentV2["spatialRelationships"]>;
  readonly provenance: DeepReadonly<InputWorkspaceDocumentV2["provenance"]>;
};

export type WorkspaceEvidenceSnapshotV1 = {
  readonly format: typeof WORKSPACE_EVIDENCE_SNAPSHOT_FORMAT;
  readonly snapshotVersion: typeof WORKSPACE_EVIDENCE_SNAPSHOT_VERSION;
  readonly workspaceId: string;
  readonly inputRevisionId: string;
  readonly workspaceSchemaVersion: 1 | 2;
  readonly metadata: DeepReadonly<InputWorkspaceDocument["metadata"]>;
  readonly coordinateSpace: DeepReadonly<InputCanvasCoordinateSpace>;
  /** Metadata only. Asset bytes remain in the workspace asset store. */
  readonly sourceAssets: readonly DeepReadonly<InputAssetReference>[];
  /** Supported text and stroke items in original document-array order. */
  readonly items: readonly WorkspaceEvidenceItemV1[];
  /** Items intentionally outside this first evidence slice; none are silently lost. */
  readonly omittedItems: readonly WorkspaceEvidenceOmittedItemV1[];
  /** Present only for workspace schema v2. */
  readonly v2Context?: DeepReadonly<WorkspaceEvidenceV2ContextV1>;
};

export type WorkspaceEvidenceSnapshotResult = WorkspaceEvidenceSnapshotV1;

function cloneTextItem(item: InputTextItem): InputTextItem {
  return {
    id: item.id,
    kind: "text",
    sequence: item.sequence,
    createdAt: item.createdAt,
    position: { x: item.position.x, y: item.position.y },
    text: item.text,
    ...(item.mathMode !== undefined ? { mathMode: item.mathMode } : {}),
    ...(item.fontSize !== undefined ? { fontSize: item.fontSize } : {}),
    ...(item.color !== undefined ? { color: item.color } : {}),
    ...(item.rotationDeg !== undefined ? { rotationDeg: item.rotationDeg } : {}),
  };
}

function cloneStrokeItem(item: InputStrokeItem): InputStrokeItem {
  return {
    id: item.id,
    kind: "stroke",
    sequence: item.sequence,
    createdAt: item.createdAt,
    pointer: item.pointer,
    color: item.color,
    width: item.width,
    ...(item.erased !== undefined ? { erased: item.erased } : {}),
    points: item.points.map(point => ({
      x: point.x,
      y: point.y,
      ...(point.t !== undefined ? { t: point.t } : {}),
      ...(point.pressure !== undefined ? { pressure: point.pressure } : {}),
      ...(point.tiltX !== undefined ? { tiltX: point.tiltX } : {}),
      ...(point.tiltY !== undefined ? { tiltY: point.tiltY } : {}),
    })),
  };
}

function cloneAsset(asset: InputAssetReference): InputAssetReference {
  return {
    id: asset.id,
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    acquisition: asset.acquisition,
    createdAt: asset.createdAt,
    ...(asset.sha256 !== undefined ? { sha256: asset.sha256 } : {}),
    ...(asset.pixelSize !== undefined
      ? { pixelSize: { width: asset.pixelSize.width, height: asset.pixelSize.height } }
      : {}),
    ...(asset.pageCount !== undefined ? { pageCount: asset.pageCount } : {}),
  };
}

function cloneV2Context(document: InputWorkspaceDocumentV2): WorkspaceEvidenceV2ContextV1 {
  return {
    zOrder: [...document.zOrder],
    groups: document.groups.map(group => ({
      id: group.id,
      ...(group.label !== undefined ? { label: group.label } : {}),
      createdAt: group.createdAt,
    })),
    groupMemberships: document.groupMemberships.map(membership => ({ ...membership })),
    sourceRegions: document.sourceRegions.map(region => ({
      id: region.id,
      assetId: region.assetId,
      sourceFrame: region.sourceFrame.kind === "image-pixels"
        ? { ...region.sourceFrame }
        : { ...region.sourceFrame, visibleBox: { ...region.sourceFrame.visibleBox } },
      polygon: region.polygon.map(point => ({ u: point.u, v: point.v })),
      createdAt: region.createdAt,
    })),
    spatialRelationships: document.spatialRelationships.map(relationship => ({
      id: relationship.id,
      type: relationship.type,
      from: { ...relationship.from },
      to: { ...relationship.to },
      createdAt: relationship.createdAt,
    })),
    provenance: document.provenance.map(record => ({
      id: record.id,
      entity: { ...record.entity },
      source: { ...record.source },
      activity: record.activity,
      createdAt: record.createdAt,
      ...(record.agent !== undefined ? { agent: record.agent } : {}),
    })),
  };
}

/**
 * Validate the exact source document version without attempting migration.
 * The returned issue objects use the established workspace validation shape.
 */
export function validateWorkspaceEvidenceSnapshotSource(
  value: unknown,
): InputWorkspaceValidationIssue[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [{
      code: "INVALID_DOCUMENT",
      severity: "error",
      message: "Input workspace must be an object.",
    }];
  }

  const candidate = value as { schemaVersion?: unknown };
  if (candidate.schemaVersion === 1) {
    return validateInputWorkspaceDocument(value);
  }
  if (candidate.schemaVersion === 2) {
    return validateInputWorkspaceDocumentV2(value);
  }
  return [{
    code: "UNSUPPORTED_SCHEMA_VERSION",
    severity: "error",
    message: "Workspace evidence snapshot supports input workspace schema versions 1 and 2 only.",
  }];
}

/**
 * Create a detached snapshot from a valid v1 or v2 workspace.
 * Invalid or unsupported source documents fail closed; no partial snapshot
 * is returned. Canvas logical coordinates are copied without calibration.
 */
export function createWorkspaceEvidenceSnapshot(
  source: unknown,
): WorkspaceEvidenceSnapshotV1 {
  const issues = validateWorkspaceEvidenceSnapshotSource(source);
  const errors = issues.filter(entry => entry.severity === "error");
  if (errors.length > 0) {
    throw new Error(
      "Cannot create workspace evidence snapshot: "
      + errors.map(entry => entry.code).join(", ")
      + ".",
    );
  }

  const document = source as InputWorkspaceDocumentAny;
  const isV2 = document.schemaVersion === 2;
  const paintOrderById = new Map<string, number>();
  const paintOrder = isV2
    ? (document as InputWorkspaceDocumentV2).zOrder
    : document.items.map(item => item.id);
  paintOrder.forEach((id, index) => paintOrderById.set(id, index));

  const items: WorkspaceEvidenceItemV1[] = [];
  const omittedItems: WorkspaceEvidenceOmittedItemV1[] = [];

  document.items.forEach((item, sourceOrder) => {
    const paintOrderIndex = paintOrderById.get(item.id);
    // Source validation guarantees every item has exactly one paint-order entry.
    if (paintOrderIndex === undefined) {
      throw new Error("Cannot create workspace evidence snapshot: INVALID_PAINT_ORDER.");
    }

    if (item.kind === "text") {
      items.push({
        kind: "text",
        sourceOrder,
        paintOrder: paintOrderIndex,
        sourceItem: cloneTextItem(item),
      });
    } else if (item.kind === "stroke") {
      items.push({
        kind: "stroke",
        sourceOrder,
        paintOrder: paintOrderIndex,
        sourceItem: cloneStrokeItem(item),
      });
    } else {
      omittedItems.push({
        id: item.id,
        kind: item.kind,
        sourceOrder,
        paintOrder: paintOrderIndex,
        reason: item.kind === "symbol"
          ? "symbol-not-in-first-evidence-slice"
          : "asset-placement-not-in-first-evidence-slice",
      });
    }
  });

  const base = {
    format: WORKSPACE_EVIDENCE_SNAPSHOT_FORMAT,
    snapshotVersion: WORKSPACE_EVIDENCE_SNAPSHOT_VERSION,
    workspaceId: document.metadata.id,
    inputRevisionId: document.revision.id,
    workspaceSchemaVersion: document.schemaVersion,
    metadata: { ...document.metadata },
    coordinateSpace: { ...document.coordinateSpace },
    sourceAssets: document.assets.map(cloneAsset),
    items,
    omittedItems,
  } as const;

  return isV2
    ? { ...base, v2Context: cloneV2Context(document as InputWorkspaceDocumentV2) }
    : base;
}
