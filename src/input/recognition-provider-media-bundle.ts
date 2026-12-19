/**
 * In-memory, provider-neutral binding of prepared media to one exact
 * recognition request revision. This module never invokes a provider,
 * serializes Blob bytes, performs network I/O, or grants transmission consent.
 */
import type { RecognitionProviderRequestV1 } from "./workspace-evidence-recognition-adapter";
import {
  RECOGNITION_MEDIA_PACKAGE_FORMAT,
  RECOGNITION_MEDIA_PACKAGE_VERSION,
  type RecognitionMediaPackageV1,
} from "./recognition-media-package";

export const RECOGNITION_PROVIDER_MEDIA_BUNDLE_FORMAT =
  "CIVIL_RECOGNITION_PROVIDER_MEDIA_BUNDLE" as const;
export const RECOGNITION_PROVIDER_MEDIA_BUNDLE_VERSION = 1 as const;

export type RecognitionProviderMediaBundleLimitsV1 = {
  /** Caller-selected limits; no ungrounded default is imposed by this contract. */
  readonly maxPayloadBytesPerItem: number;
  readonly maxTotalPayloadBytes: number;
};

export type RecognitionProviderMediaBundleItemV1 = {
  readonly assetId: string;
  readonly originalMimeType: string;
  readonly mediaType: "image" | "pdf";
  readonly pageIndex?: number;
  readonly sourceRegionId?: string;
  readonly sourceFrame?: RecognitionMediaPackageV1["source"]["sourceFrame"];
  readonly mimeType: "image/webp";
  readonly byteSize: number;
  /** Immutable Blob reference; bytes are not copied or transmitted here. */
  readonly payload: Blob;
  readonly transform: RecognitionMediaPackageV1["transform"];
};

export type RecognitionProviderMediaBundleV1 = {
  readonly format: typeof RECOGNITION_PROVIDER_MEDIA_BUNDLE_FORMAT;
  readonly version: typeof RECOGNITION_PROVIDER_MEDIA_BUNDLE_VERSION;
  readonly workspaceId: string;
  readonly inputRevisionId: string;
  readonly items: readonly RecognitionProviderMediaBundleItemV1[];
  readonly totalByteSize: number;
  /** This staging contract never transmits data. */
  readonly transport: "not-sent";
};

const isPositiveSafeInteger = (value: number): boolean =>
  Number.isSafeInteger(value) && value > 0;

function sameSourceFrame(
  left: NonNullable<RecognitionMediaPackageV1["source"]["sourceFrame"]>,
  right: NonNullable<RecognitionMediaPackageV1["source"]["sourceFrame"]>,
): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "image-pixels" && right.kind === "image-pixels") {
    return left.widthPx === right.widthPx
      && left.heightPx === right.heightPx
      && left.origin === right.origin;
  }
  if (left.kind === "pdf-visible-page" && right.kind === "pdf-visible-page") {
    return left.pageIndex === right.pageIndex
      && left.rotationDeg === right.rotationDeg
      && left.userUnit === right.userUnit
      && left.normalizedAgainst === right.normalizedAgainst
      && left.origin === right.origin
      && left.visibleBox.x === right.visibleBox.x
      && left.visibleBox.y === right.visibleBox.y
      && left.visibleBox.width === right.visibleBox.width
      && left.visibleBox.height === right.visibleBox.height;
  }
  return false;
}

/**
 * Bind one or more already-prepared image payloads to the exact request
 * revision. Caller-supplied byte limits are mandatory and checked before
 * constructing the bundle. This is staging only, not provider dispatch.
 */
export function createRecognitionProviderMediaBundle(
  request: RecognitionProviderRequestV1,
  packages: readonly RecognitionMediaPackageV1[],
  limits: RecognitionProviderMediaBundleLimitsV1,
): RecognitionProviderMediaBundleV1 {
  if (request.format !== "CIVIL_RECOGNITION_PROVIDER_REQUEST"
    || request.requestVersion !== 1
    || !request.source.workspaceId.trim()
    || !request.source.inputRevisionId.trim()) {
    throw new Error("Media bundle requires a valid provider request and exact source revision.");
  }
  if (!isPositiveSafeInteger(limits.maxPayloadBytesPerItem)
    || !isPositiveSafeInteger(limits.maxTotalPayloadBytes)) {
    throw new Error("Media bundle requires positive safe-integer payload limits.");
  }
  if (packages.length === 0) {
    throw new Error("Media bundle requires at least one prepared media package.");
  }

  const sourceAssets = new Map(request.sourceAssets.map(asset => [asset.id, asset]));
  const sourceRegions = new Map(
    (request.v2Context?.sourceRegions ?? []).map(region => [region.id, region]),
  );
  const seen = new Set<string>();
  let totalByteSize = 0;

  const items = packages.map(mediaPackage => {
    if (mediaPackage.format !== RECOGNITION_MEDIA_PACKAGE_FORMAT
      || mediaPackage.version !== RECOGNITION_MEDIA_PACKAGE_VERSION
      || mediaPackage.mimeType !== "image/webp"
      || !(mediaPackage.payload instanceof Blob)
      || mediaPackage.payload.size <= 0) {
      throw new Error("Media package format, MIME type or Blob payload is invalid.");
    }

    const source = mediaPackage.source;
    if (source.workspaceId !== request.source.workspaceId
      || source.inputRevisionId !== request.source.inputRevisionId) {
      throw new Error("Media package belongs to a different workspace or input revision.");
    }
    const asset = sourceAssets.get(source.assetId);
    if (!asset || asset.mimeType !== source.originalMimeType) {
      throw new Error("Media package asset identity does not match request source metadata.");
    }
    if (source.mediaType === "pdf") {
      if (!Number.isInteger(source.pageIndex) || (source.pageIndex ?? -1) < 0) {
        throw new Error("PDF media package requires a valid zero-based page index.");
      }
    } else if (source.pageIndex !== undefined) {
      throw new Error("Raster image media package cannot contain a PDF page index.");
    }

    if (source.sourceRegionId !== undefined) {
      const region = sourceRegions.get(source.sourceRegionId);
      if (!region || region.assetId !== source.assetId || !source.sourceFrame
        || !sameSourceFrame(region.sourceFrame, source.sourceFrame)) {
        throw new Error("Media package source region/frame does not match the request revision.");
      }
      if (source.mediaType === "pdf"
        && (source.sourceFrame.kind !== "pdf-visible-page"
          || source.sourceFrame.pageIndex !== source.pageIndex)) {
        throw new Error("PDF media package page does not match its source region.");
      }
      if (source.mediaType === "image" && source.sourceFrame.kind !== "image-pixels") {
        throw new Error("Image media package source region has a non-image coordinate frame.");
      }
    } else if (source.sourceFrame !== undefined) {
      throw new Error("Media package cannot include a source frame without a source region reference.");
    }

    const identity = [source.assetId, source.pageIndex ?? "-", source.sourceRegionId ?? "-"].join(":");
    if (seen.has(identity)) throw new Error("Media bundle contains a duplicate asset/page/source-region payload.");
    seen.add(identity);

    const byteSize = mediaPackage.payload.size;
    if (byteSize > limits.maxPayloadBytesPerItem) {
      throw new Error("Media package exceeds the configured per-item byte limit.");
    }
    totalByteSize += byteSize;
    if (!Number.isSafeInteger(totalByteSize) || totalByteSize > limits.maxTotalPayloadBytes) {
      throw new Error("Media bundle exceeds the configured total byte limit.");
    }

    return {
      assetId: source.assetId,
      originalMimeType: source.originalMimeType,
      mediaType: source.mediaType,
      ...(source.pageIndex !== undefined ? { pageIndex: source.pageIndex } : {}),
      ...(source.sourceRegionId !== undefined ? { sourceRegionId: source.sourceRegionId } : {}),
      ...(source.sourceFrame ? {
        sourceFrame: source.sourceFrame.kind === "image-pixels"
          ? { ...source.sourceFrame }
          : { ...source.sourceFrame, visibleBox: { ...source.sourceFrame.visibleBox } },
      } : {}),
      mimeType: "image/webp" as const,
      byteSize,
      payload: mediaPackage.payload,
      transform: {
        ...mediaPackage.transform,
        sourcePixelBounds: { ...mediaPackage.transform.sourcePixelBounds },
        sourceDimensions: { ...mediaPackage.transform.sourceDimensions },
        outputDimensions: { ...mediaPackage.transform.outputDimensions },
        outputToSourceNormalized: { ...mediaPackage.transform.outputToSourceNormalized },
        ...(mediaPackage.transform.sourcePolygon ? {
          sourcePolygon: mediaPackage.transform.sourcePolygon.map(point => ({ ...point })),
        } : {}),
        ...(mediaPackage.transform.packagePolygon ? {
          packagePolygon: mediaPackage.transform.packagePolygon.map(point => ({ ...point })),
        } : {}),
      },
    };
  });

  return {
    format: RECOGNITION_PROVIDER_MEDIA_BUNDLE_FORMAT,
    version: RECOGNITION_PROVIDER_MEDIA_BUNDLE_VERSION,
    workspaceId: request.source.workspaceId,
    inputRevisionId: request.source.inputRevisionId,
    items,
    totalByteSize,
    transport: "not-sent",
  };
}
