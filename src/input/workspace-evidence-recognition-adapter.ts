/**
 * Provider-neutral request adapter for the first recognition input slice.
 *
 * It consumes a detached workspace evidence snapshot and prepares a
 * read-only request envelope. It does not call a provider, read asset bytes,
 * create recognition hypotheses, infer engineering semantics, or mutate the
 * source workspace.
 */
import type {
  WorkspaceEvidenceItemV1,
  WorkspaceEvidenceOmittedItemV1,
  WorkspaceEvidenceSnapshotV1,
  WorkspaceEvidenceV2ContextV1,
} from "./workspace-evidence-snapshot";

export const RECOGNITION_PROVIDER_REQUEST_FORMAT =
  "CIVIL_RECOGNITION_PROVIDER_REQUEST" as const;
export const RECOGNITION_PROVIDER_REQUEST_VERSION = 1 as const;

type DeepReadonly<T> = T extends readonly (infer Item)[]
  ? readonly DeepReadonly<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
    : T;

type RecognitionProviderRequestItemBaseV1 = {
  readonly sourceRef: {
    readonly kind: "canvas-item";
    readonly itemId: string;
  };
  readonly sourceOrder: number;
  readonly paintOrder: number;
};

export type RecognitionProviderRequestItemV1 =
  | (RecognitionProviderRequestItemBaseV1 & {
      readonly kind: "text";
      readonly sourceItem: Extract<WorkspaceEvidenceItemV1, { kind: "text" }>["sourceItem"];
    })
  | (RecognitionProviderRequestItemBaseV1 & {
      readonly kind: "stroke";
      readonly sourceItem: Extract<WorkspaceEvidenceItemV1, { kind: "stroke" }>["sourceItem"];
    });

export type RecognitionProviderExcludedItemV1 = {
  readonly kind: "stroke";
  readonly itemId: string;
  readonly sourceOrder: number;
  readonly paintOrder: number;
  readonly reason: "erased-source-stroke";
};

export type RecognitionProviderRequestV1 = {
  readonly format: typeof RECOGNITION_PROVIDER_REQUEST_FORMAT;
  readonly requestVersion: typeof RECOGNITION_PROVIDER_REQUEST_VERSION;
  readonly source: {
    readonly workspaceId: string;
    readonly inputRevisionId: string;
    readonly workspaceSchemaVersion: 1 | 2;
  };
  readonly coordinateSpace: WorkspaceEvidenceSnapshotV1["coordinateSpace"];
  /** Text and non-erased strokes only, in original source-array order. */
  readonly items: readonly RecognitionProviderRequestItemV1[];
  /** Erased strokes remain accounted for but are not active provider input. */
  readonly excludedItems: readonly RecognitionProviderExcludedItemV1[];
  /** Symbols and asset placements are explicitly outside this adapter slice. */
  readonly omittedItems: readonly WorkspaceEvidenceOmittedItemV1[];
  /** Metadata only; no image, PDF, Blob or File bytes are included. */
  readonly sourceAssets: WorkspaceEvidenceSnapshotV1["sourceAssets"];
  readonly assetPayloadsIncluded: false;
  readonly v2Context?: DeepReadonly<WorkspaceEvidenceV2ContextV1>;
};

function cloneTextSourceItem(
  item: Extract<WorkspaceEvidenceItemV1, { kind: "text" }>,
): Extract<WorkspaceEvidenceItemV1, { kind: "text" }>["sourceItem"] {
  const source = item.sourceItem;
  return {
    id: source.id,
    kind: "text",
    sequence: source.sequence,
    createdAt: source.createdAt,
    position: { ...source.position },
    text: source.text,
    ...(source.mathMode !== undefined ? { mathMode: source.mathMode } : {}),
    ...(source.fontSize !== undefined ? { fontSize: source.fontSize } : {}),
    ...(source.color !== undefined ? { color: source.color } : {}),
    ...(source.rotationDeg !== undefined ? { rotationDeg: source.rotationDeg } : {}),
  };
}

function cloneStrokeSourceItem(
  item: Extract<WorkspaceEvidenceItemV1, { kind: "stroke" }>,
): Extract<WorkspaceEvidenceItemV1, { kind: "stroke" }>["sourceItem"] {
  const source = item.sourceItem;
  return {
    id: source.id,
    kind: "stroke",
    sequence: source.sequence,
    createdAt: source.createdAt,
    pointer: source.pointer,
    color: source.color,
    width: source.width,
    ...(source.erased !== undefined ? { erased: source.erased } : {}),
    points: source.points.map(point => ({ ...point })),
  };
}

/**
 * Adapt a validated, detached snapshot into a provider-neutral request.
 *
 * Evidence references deliberately retain original Workspace item IDs so a
 * provider's later RecognitionResultSet can be validated against the original
 * document. This function does not produce that result set.
 */
export function createRecognitionProviderRequest(
  snapshot: WorkspaceEvidenceSnapshotV1,
): RecognitionProviderRequestV1 {
  if (snapshot.format !== "CIVIL_WORKSPACE_EVIDENCE_SNAPSHOT"
    || snapshot.snapshotVersion !== 1
    || (snapshot.workspaceSchemaVersion !== 1 && snapshot.workspaceSchemaVersion !== 2)
    || snapshot.workspaceId.trim().length === 0
    || snapshot.inputRevisionId.trim().length === 0) {
    throw new Error("Cannot create recognition provider request from an unsupported or invalid evidence snapshot.");
  }

  const items: RecognitionProviderRequestItemV1[] = [];
  const excludedItems: RecognitionProviderExcludedItemV1[] = [];

  for (const item of snapshot.items) {
    if (item.kind === "text") {
      items.push({
        kind: "text",
        sourceRef: { kind: "canvas-item", itemId: item.sourceItem.id },
        sourceOrder: item.sourceOrder,
        paintOrder: item.paintOrder,
        sourceItem: cloneTextSourceItem(item),
      });
      continue;
    }

    if (item.sourceItem.erased === true) {
      excludedItems.push({
        kind: "stroke",
        itemId: item.sourceItem.id,
        sourceOrder: item.sourceOrder,
        paintOrder: item.paintOrder,
        reason: "erased-source-stroke",
      });
      continue;
    }

    items.push({
      kind: "stroke",
      sourceRef: { kind: "canvas-item", itemId: item.sourceItem.id },
      sourceOrder: item.sourceOrder,
      paintOrder: item.paintOrder,
      sourceItem: cloneStrokeSourceItem(item),
    });
  }

  return {
    format: RECOGNITION_PROVIDER_REQUEST_FORMAT,
    requestVersion: RECOGNITION_PROVIDER_REQUEST_VERSION,
    source: {
      workspaceId: snapshot.workspaceId,
      inputRevisionId: snapshot.inputRevisionId,
      workspaceSchemaVersion: snapshot.workspaceSchemaVersion,
    },
    coordinateSpace: { ...snapshot.coordinateSpace },
    items,
    excludedItems,
    omittedItems: snapshot.omittedItems.map(item => ({ ...item })),
    sourceAssets: snapshot.sourceAssets.map(asset => ({
      ...asset,
      ...(asset.pixelSize ? { pixelSize: { ...asset.pixelSize } } : {}),
    })),
    assetPayloadsIncluded: false,
    ...(snapshot.v2Context ? {
      v2Context: {
        zOrder: [...snapshot.v2Context.zOrder],
        groups: snapshot.v2Context.groups.map(group => ({ ...group })),
        groupMemberships: snapshot.v2Context.groupMemberships.map(membership => ({ ...membership })),
        sourceRegions: snapshot.v2Context.sourceRegions.map(region => ({
          ...region,
          sourceFrame: region.sourceFrame.kind === "image-pixels"
            ? { ...region.sourceFrame }
            : { ...region.sourceFrame, visibleBox: { ...region.sourceFrame.visibleBox } },
          polygon: region.polygon.map(point => ({ ...point })),
        })),
        spatialRelationships: snapshot.v2Context.spatialRelationships.map(relationship => ({
          ...relationship,
          from: { ...relationship.from },
          to: { ...relationship.to },
        })),
        provenance: snapshot.v2Context.provenance.map(record => ({
          ...record,
          entity: { ...record.entity },
          source: { ...record.source },
        })),
      },
    } : {}),
  };
}
