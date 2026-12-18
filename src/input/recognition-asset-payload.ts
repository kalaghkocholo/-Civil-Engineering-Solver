/**
 * Read-only resolver for one selected image/PDF source used by recognition.
 *
 * The caller obtains the Blob through loadInputWorkspaceAssetById. This module
 * checks that the bytes belong to the exact workspace asset and that optional
 * source-region/page references agree with the stored source coordinate frame.
 * It never crops, transforms, uploads, or mutates the original Blob.
 */
import type { InputAssetReference } from "./schema";
import type { InputSourceRegionV2, InputWorkspaceDocumentAny } from "./schema-v2";

export type RecognitionAssetPayloadRequestV1 = {
  readonly assetId: string;
  readonly pageIndex?: number;
  readonly sourceRegionId?: string;
};

export type RecognitionAssetPayloadErrorCodeV1 =
  | "ASSET_NOT_IN_WORKSPACE"
  | "ASSET_BYTES_UNAVAILABLE"
  | "ASSET_SIZE_MISMATCH"
  | "UNSUPPORTED_ASSET_MIME_TYPE"
  | "INVALID_PAGE_INDEX"
  | "PAGE_INDEX_OUT_OF_RANGE"
  | "SOURCE_REGION_UNAVAILABLE"
  | "SOURCE_REGION_ASSET_MISMATCH"
  | "SOURCE_REGION_FRAME_MISMATCH";

export type RecognitionAssetPayloadResolutionV1 =
  | {
      readonly ok: true;
      readonly value: {
        readonly workspaceId: string;
        readonly inputRevisionId: string;
        readonly asset: Readonly<InputAssetReference>;
        readonly mediaType: "image" | "pdf";
        readonly blob: Blob;
        readonly pageIndex?: number;
        readonly sourceRegion?: Readonly<InputSourceRegionV2>;
      };
    }
  | {
      readonly ok: false;
      readonly code: RecognitionAssetPayloadErrorCodeV1;
      readonly message: string;
    };

function failure(
  code: RecognitionAssetPayloadErrorCodeV1,
  message: string,
): RecognitionAssetPayloadResolutionV1 {
  return { ok: false, code, message };
}

/**
 * Resolve a selected asset without loading any other asset or changing source
 * coordinates. For PDF source regions, the region's page index is authoritative.
 */
export function resolveRecognitionAssetPayload(
  document: InputWorkspaceDocumentAny,
  blobs: ReadonlyMap<string, Blob>,
  request: RecognitionAssetPayloadRequestV1,
): RecognitionAssetPayloadResolutionV1 {
  const asset = document.assets.find(candidate => candidate.id === request.assetId);
  if (!asset) {
    return failure("ASSET_NOT_IN_WORKSPACE", "The requested asset is not part of this workspace.");
  }

  const blob = blobs.get(asset.id);
  if (!(blob instanceof Blob)) {
    return failure("ASSET_BYTES_UNAVAILABLE", "The original binary payload for this asset is unavailable.");
  }
  if (blob.size !== asset.sizeBytes) {
    return failure("ASSET_SIZE_MISMATCH", "The original asset byte size does not match its workspace metadata.");
  }

  const normalizedMimeType = asset.mimeType.toLowerCase();
  const mediaType = normalizedMimeType === "application/pdf"
    ? "pdf"
    : normalizedMimeType.startsWith("image/")
      ? "image"
      : null;
  if (!mediaType) {
    return failure("UNSUPPORTED_ASSET_MIME_TYPE", "Recognition asset payloads currently support image/* and application/pdf only.");
  }

  if (request.pageIndex !== undefined
    && (!Number.isInteger(request.pageIndex) || request.pageIndex < 0)) {
    return failure("INVALID_PAGE_INDEX", "PDF page index must be a non-negative integer.");
  }

  if (mediaType === "image" && request.pageIndex !== undefined) {
    return failure("INVALID_PAGE_INDEX", "Raster image assets do not have a PDF page index.");
  }
  if (mediaType === "pdf" && request.pageIndex !== undefined
    && asset.pageCount !== undefined && request.pageIndex >= asset.pageCount) {
    return failure("PAGE_INDEX_OUT_OF_RANGE", "The requested PDF page is outside the asset page count.");
  }

  let sourceRegion: InputSourceRegionV2 | undefined;
  let pageIndex = request.pageIndex;
  if (request.sourceRegionId !== undefined) {
    if (document.schemaVersion !== 2) {
      return failure("SOURCE_REGION_UNAVAILABLE", "Source regions require workspace schema version 2.");
    }
    sourceRegion = document.sourceRegions.find(region => region.id === request.sourceRegionId);
    if (!sourceRegion) {
      return failure("SOURCE_REGION_UNAVAILABLE", "The requested source region does not exist in this workspace revision.");
    }
    if (sourceRegion.assetId !== asset.id) {
      return failure("SOURCE_REGION_ASSET_MISMATCH", "The requested source region belongs to a different asset.");
    }

    if (sourceRegion.sourceFrame.kind === "image-pixels") {
      if (mediaType !== "image" || pageIndex !== undefined) {
        return failure("SOURCE_REGION_FRAME_MISMATCH", "The source region uses image-pixel coordinates, not a PDF page.");
      }
    } else {
      if (mediaType !== "pdf") {
        return failure("SOURCE_REGION_FRAME_MISMATCH", "The source region uses PDF-page coordinates, not image pixels.");
      }
      if (pageIndex !== undefined && pageIndex !== sourceRegion.sourceFrame.pageIndex) {
        return failure("SOURCE_REGION_FRAME_MISMATCH", "The requested page does not match the source region's PDF page.");
      }
      pageIndex = sourceRegion.sourceFrame.pageIndex;
      if (asset.pageCount !== undefined && pageIndex >= asset.pageCount) {
        return failure("PAGE_INDEX_OUT_OF_RANGE", "The source region references a page outside the PDF asset.");
      }
    }
  }

  return {
    ok: true,
    value: {
      workspaceId: document.metadata.id,
      inputRevisionId: document.revision.id,
      asset: { ...asset, ...(asset.pixelSize ? { pixelSize: { ...asset.pixelSize } } : {}) },
      mediaType,
      blob,
      ...(pageIndex !== undefined ? { pageIndex } : {}),
      ...(sourceRegion ? {
        sourceRegion: {
          ...sourceRegion,
          sourceFrame: sourceRegion.sourceFrame.kind === "image-pixels"
            ? { ...sourceRegion.sourceFrame }
            : { ...sourceRegion.sourceFrame, visibleBox: { ...sourceRegion.sourceFrame.visibleBox } },
          polygon: sourceRegion.polygon.map(point => ({ ...point })),
        },
      } : {}),
    },
  };
}
