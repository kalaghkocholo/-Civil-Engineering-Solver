/**
 * In-memory, provider-neutral binding of prepared media to one exact
 * recognition request revision. This module never invokes a provider,
 * serializes Blob bytes, performs network I/O, or grants transmission consent.
 */
import type { RecognitionProviderRequestV1 } from "./workspace-evidence-recognition-adapter";
import {
  inspectRecognitionProviderCompatibility,
  type RecognitionProviderCapabilitiesV1,
  type RecognitionProviderCompatibilityIssueV1,
  type RecognitionProviderInputKindV1,
  type RecognitionProviderTaskV1,
} from "./recognition-provider-contract";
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

function isClose(left: number, right: number): boolean {
  return Number.isFinite(left) && Number.isFinite(right)
    && Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right));
}

function isValidMediaTransform(transform: RecognitionMediaPackageV1["transform"]): boolean {
  const bounds = transform.sourcePixelBounds;
  const source = transform.sourceDimensions;
  const output = transform.outputDimensions;
  const mapping = transform.outputToSourceNormalized;
  if (![bounds.x, bounds.y, bounds.width, bounds.height, source.width, source.height,
    output.width, output.height, mapping.uOffset, mapping.vOffset, mapping.uScale, mapping.vScale]
    .every(Number.isFinite)
    || source.width <= 0 || source.height <= 0 || output.width <= 0 || output.height <= 0
    || bounds.x < 0 || bounds.y < 0 || bounds.width <= 0 || bounds.height <= 0
    || bounds.x + bounds.width > source.width + 1e-9
    || bounds.y + bounds.height > source.height + 1e-9) return false;
  if (!isClose(mapping.uOffset, bounds.x / source.width)
    || !isClose(mapping.vOffset, bounds.y / source.height)
    || !isClose(mapping.uScale, bounds.width / source.width / output.width)
    || !isClose(mapping.vScale, bounds.height / source.height / output.height)) return false;
  const sourcePolygon = transform.sourcePolygon;
  const packagePolygon = transform.packagePolygon;
  if ((sourcePolygon === undefined) !== (packagePolygon === undefined)) return false;
  if (sourcePolygon && packagePolygon) {
    if (sourcePolygon.length < 3 || sourcePolygon.length !== packagePolygon.length) return false;
    for (let index = 0; index < sourcePolygon.length; index += 1) {
      const original = sourcePolygon[index];
      const mapped = packagePolygon[index];
      if (![original.u, original.v, mapped.u, mapped.v].every(Number.isFinite)
        || original.u < 0 || original.u > 1 || original.v < 0 || original.v > 1
        || mapped.u < 0 || mapped.u > 1 || mapped.v < 0 || mapped.v > 1
        || !isClose(mapped.u, (original.u * source.width - bounds.x) / bounds.width)
        || !isClose(mapped.v, (original.v * source.height - bounds.y) / bounds.height)) return false;
    }
  }
  return true;
}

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

  const sourceAssets = new Map(request.sourceAssets.map(asset => [asset.id, asset] as const));
  const sourceRegions = new Map(
    (request.v2Context?.sourceRegions ?? []).map(region => [region.id, region] as const),
  );
  const seen = new Set<string>();
  let totalByteSize = 0;

  const items = packages.map(mediaPackage => {
    if (mediaPackage.format !== RECOGNITION_MEDIA_PACKAGE_FORMAT
      || mediaPackage.version !== RECOGNITION_MEDIA_PACKAGE_VERSION
      || mediaPackage.mimeType !== "image/webp"
      || !(mediaPackage.payload instanceof Blob)
      || mediaPackage.payload.type.toLowerCase() !== "image/webp"
      || mediaPackage.payload.size <= 0
      || !isValidMediaTransform(mediaPackage.transform)) {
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
    if (source.mediaType !== "image" && source.mediaType !== "pdf") {
      throw new Error("Media package source modality is invalid.");
    }
    if (source.mediaType === "pdf") {
      if (source.originalMimeType.toLowerCase() !== "application/pdf") {
        throw new Error("PDF media package MIME type does not match the original asset.");
      }
      if (!Number.isInteger(source.pageIndex) || (source.pageIndex ?? -1) < 0) {
        throw new Error("PDF media package requires a valid zero-based page index.");
      }
    } else {
      if (!source.originalMimeType.toLowerCase().startsWith("image/")) {
        throw new Error("Raster media package MIME type does not match the original asset.");
      }
      if (source.pageIndex !== undefined) {
        throw new Error("Raster image media package cannot contain a PDF page index.");
      }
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


/**
 * Preflight the exact image/PDF modalities staged in a bundle. This checks
 * declared capability compatibility only; it does not dispatch or authorize
 * remote processing.
 */
export function inspectRecognitionProviderMediaBundleCompatibility(
  capabilities: RecognitionProviderCapabilitiesV1,
  request: RecognitionProviderRequestV1,
  bundle: RecognitionProviderMediaBundleV1,
  requestedTasks: readonly RecognitionProviderTaskV1[],
  languageHints: readonly string[] = [],
): RecognitionProviderCompatibilityIssueV1[] {
  if (bundle.format !== RECOGNITION_PROVIDER_MEDIA_BUNDLE_FORMAT
    || bundle.version !== RECOGNITION_PROVIDER_MEDIA_BUNDLE_VERSION
    || bundle.transport !== "not-sent"
    || bundle.workspaceId !== request.source.workspaceId
    || bundle.inputRevisionId !== request.source.inputRevisionId) {
    return [{
      code: "INPUT_NOT_AVAILABLE",
      severity: "error",
      message: "Media bundle does not belong to the exact provider request workspace revision.",
    }];
  }

  const mediaInputs = new Set<RecognitionProviderInputKindV1>();
  for (const item of bundle.items) {
    if (item.mediaType === "image") mediaInputs.add("raster-image");
    if (item.mediaType === "pdf") mediaInputs.add("pdf-page");
  }
  return inspectRecognitionProviderCompatibility(
    capabilities,
    request,
    requestedTasks,
    languageHints,
    [...mediaInputs],
  );
}
