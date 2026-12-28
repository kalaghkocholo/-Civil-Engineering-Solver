/**
 * Bounded, local-only media preparation for INPUT-03 recognition.
 *
 * The original asset is never modified. A selected source region is cropped
 * to its bounding rectangle; its original polygon and an explicit normalized
 * coordinate transform are retained so provider coordinates can be mapped
 * back to the original image/page. No physical or canvas-unit calibration is
 * performed here.
 */
import type { InputSourceRegionV2 } from "./schema-v2";
import {
  decodeImageDimensionsWithHeicFallback,
  getImagePreviewDimensions,
} from "./image-preview";
import {
  destroyPdfDocument,
  openPdfBlob,
  preparePdfPage,
  startPdfPageRender,
} from "./pdfjs-loader";
import type { RecognitionAssetPayloadResolutionV1 } from "./recognition-asset-payload";

export const RECOGNITION_MEDIA_PACKAGE_FORMAT = "CIVIL_RECOGNITION_MEDIA_PACKAGE" as const;
export const RECOGNITION_MEDIA_PACKAGE_VERSION = 1 as const;
export const DEFAULT_RECOGNITION_IMAGE_MAX_EDGE = 1600;
export const DEFAULT_RECOGNITION_PDF_MAX_CANVAS_PIXELS = 8_000_000;

export type RecognitionMediaTransformV1 = {
  /** Pixel bounds selected in the full decoded image or rendered PDF viewport. */
  readonly sourcePixelBounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** Dimensions before and after the bounded resize. */
  readonly sourceDimensions: { readonly width: number; readonly height: number };
  readonly outputDimensions: { readonly width: number; readonly height: number };
  /** Maps output pixel coordinates to normalized coordinates in the original source frame. */
  readonly outputToSourceNormalized: {
    readonly uOffset: number;
    readonly vOffset: number;
    readonly uScale: number;
    readonly vScale: number;
  };
  /** Original normalized polygon, when the user selected a source region. */
  readonly sourcePolygon?: readonly { readonly u: number; readonly v: number }[];
  /** Polygon mapped into the prepared package's normalized [0,1] frame. */
  readonly packagePolygon?: readonly { readonly u: number; readonly v: number }[];
};

export type RecognitionMediaPackageV1 = {
  readonly format: typeof RECOGNITION_MEDIA_PACKAGE_FORMAT;
  readonly version: typeof RECOGNITION_MEDIA_PACKAGE_VERSION;
  readonly source: {
    readonly workspaceId: string;
    readonly inputRevisionId: string;
    readonly assetId: string;
    readonly originalMimeType: string;
    readonly mediaType: "image" | "pdf";
    readonly pageIndex?: number;
    readonly sourceRegionId?: string;
    readonly sourceFrame?: InputSourceRegionV2["sourceFrame"];
  };
  readonly payload: Blob;
  readonly mimeType: "image/webp" | "image/png";
  readonly transform: RecognitionMediaTransformV1;
};

export type RecognitionMediaPreparationOptionsV1 = {
  readonly maxImageEdge?: number;
  readonly maxPdfCanvasPixels?: number;
  readonly requestedPdfScale?: number;
  /** Lossless PNG is preferred for local OCR; WebP remains the default for compact provider payloads. */
  readonly outputMimeType?: "image/webp" | "image/png";
};

function assertPositiveLimit(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive finite number.`);
}

export function getRecognitionMediaCropBounds(
  width: number,
  height: number,
  region?: InputSourceRegionV2,
): { x: number; y: number; width: number; height: number; polygon?: readonly { u: number; v: number }[] } {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Source dimensions must be positive finite numbers.");
  }
  if (!region) return { x: 0, y: 0, width, height };
  const points = region.polygon;
  if (points.length < 3 || points.some(point =>
    !Number.isFinite(point.u) || !Number.isFinite(point.v)
    || point.u < 0 || point.u > 1 || point.v < 0 || point.v > 1)) {
    throw new Error("Source region polygon must contain at least three normalized points.");
  }
  const twiceArea = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length];
    return sum + point.u * next.v - next.u * point.v;
  }, 0);
  if (Math.abs(twiceArea) <= Number.EPSILON) {
    throw new Error("Source region polygon must enclose a non-zero area.");
  }
  const minU = Math.min(...points.map(point => point.u));
  const maxU = Math.max(...points.map(point => point.u));
  const minV = Math.min(...points.map(point => point.v));
  const maxV = Math.max(...points.map(point => point.v));
  // Keep sub-pixel bounds exact. Canvas drawImage accepts fractional source
  // rectangles, and rounding here would distort normalized source coordinates.
  const x = minU * width;
  const y = minV * height;
  const right = maxU * width;
  const bottom = maxV * height;
  if (right <= x || bottom <= y) throw new Error("Source region polygon has an empty crop rectangle.");
  return { x, y, width: right - x, height: bottom - y, polygon: points.map(point => ({ ...point })) };
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document === "undefined") throw new Error("Media preparation requires a browser canvas.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function encodeCanvas(canvas: HTMLCanvasElement, mimeType: "image/webp" | "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) {
        reject(new Error("Could not encode the recognition media package."));
      } else if (blob.type.toLowerCase() !== mimeType) {
        reject(new Error(`This browser cannot encode the recognition media package as ${mimeType}.`));
      } else {
        resolve(blob);
      }
    }, mimeType, mimeType === "image/webp" ? 0.88 : undefined);
  });
}

export function createRecognitionMediaTransform(
  crop: { x: number; y: number; width: number; height: number; polygon?: readonly { u: number; v: number }[] },
  sourceWidth: number,
  sourceHeight: number,
  outputWidth: number,
  outputHeight: number,
): RecognitionMediaTransformV1 {
  if (![sourceWidth, sourceHeight, outputWidth, outputHeight, crop.x, crop.y, crop.width, crop.height]
    .every(Number.isFinite)
    || sourceWidth <= 0 || sourceHeight <= 0 || outputWidth <= 0 || outputHeight <= 0
    || crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0
    || crop.x + crop.width > sourceWidth + 1e-9 || crop.y + crop.height > sourceHeight + 1e-9) {
    throw new Error("Recognition media transform dimensions or crop bounds are invalid.");
  }
  const polygon = crop.polygon;
  return {
    sourcePixelBounds: { x: crop.x, y: crop.y, width: crop.width, height: crop.height },
    sourceDimensions: { width: sourceWidth, height: sourceHeight },
    outputDimensions: { width: outputWidth, height: outputHeight },
    outputToSourceNormalized: {
      uOffset: crop.x / sourceWidth,
      vOffset: crop.y / sourceHeight,
      uScale: crop.width / sourceWidth / outputWidth,
      vScale: crop.height / sourceHeight / outputHeight,
    },
    ...(polygon ? {
      sourcePolygon: polygon,
      packagePolygon: polygon.map(point => ({
        u: (point.u * sourceWidth - crop.x) / crop.width,
        v: (point.v * sourceHeight - crop.y) / crop.height,
      })),
    } : {}),
  };
}

function packageSource(
  resolved: Extract<RecognitionAssetPayloadResolutionV1, { ok: true }>["value"],
) {
  return {
    workspaceId: resolved.workspaceId,
    inputRevisionId: resolved.inputRevisionId,
    assetId: resolved.asset.id,
    originalMimeType: resolved.asset.mimeType,
    mediaType: resolved.mediaType,
    ...(resolved.pageIndex !== undefined ? { pageIndex: resolved.pageIndex } : {}),
    ...(resolved.sourceRegion ? {
      sourceRegionId: resolved.sourceRegion.id,
      sourceFrame: resolved.sourceRegion.sourceFrame,
    } : {}),
  } as const;
}

/** Prepares exactly one already-resolved image or one selected PDF page. */
export async function createRecognitionMediaPackage(
  resolved: Extract<RecognitionAssetPayloadResolutionV1, { ok: true }>["value"],
  options: RecognitionMediaPreparationOptionsV1 = {},
): Promise<RecognitionMediaPackageV1> {
  const maxImageEdge = options.maxImageEdge ?? DEFAULT_RECOGNITION_IMAGE_MAX_EDGE;
  const outputMimeType = options.outputMimeType ?? "image/webp";
  const maxPdfCanvasPixels = options.maxPdfCanvasPixels ?? DEFAULT_RECOGNITION_PDF_MAX_CANVAS_PIXELS;
  assertPositiveLimit(maxImageEdge, "maxImageEdge");
  assertPositiveLimit(maxPdfCanvasPixels, "maxPdfCanvasPixels");

  if (resolved.mediaType === "image") {
    const decoded = await decodeImageDimensionsWithHeicFallback(resolved.blob);
    let canvas: HTMLCanvasElement | null = null;
    try {
      if (resolved.sourceRegion?.sourceFrame.kind === "image-pixels"
        && (resolved.sourceRegion.sourceFrame.widthPx !== decoded.width
          || resolved.sourceRegion.sourceFrame.heightPx !== decoded.height)) {
        throw new Error("Image source-region dimensions do not match the decoded original asset.");
      }
      const crop = getRecognitionMediaCropBounds(decoded.width, decoded.height, resolved.sourceRegion);
      const output = getImagePreviewDimensions(crop.width, crop.height, maxImageEdge);
      canvas = createCanvas(output.width, output.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create an image preparation context.");
      context.drawImage(
        decoded.image,
        crop.x, crop.y, crop.width, crop.height,
        0, 0, output.width, output.height,
      );
      const payload = await encodeCanvas(canvas, outputMimeType);
      return {
        format: RECOGNITION_MEDIA_PACKAGE_FORMAT,
        version: RECOGNITION_MEDIA_PACKAGE_VERSION,
        source: packageSource(resolved),
        payload,
        mimeType: outputMimeType,
        transform: createRecognitionMediaTransform(crop, decoded.width, decoded.height, output.width, output.height),
      };
    } finally {
      decoded.close();
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    }
  }

  if (resolved.pageIndex === undefined) {
    throw new Error("A zero-based pageIndex is required to prepare a PDF recognition payload.");
  }
  const pdf = await openPdfBlob(resolved.blob);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const prepared = await preparePdfPage(pdf, resolved.pageIndex, {
      requestedScale: options.requestedPdfScale ?? 1.5,
      maxCanvasPixels: maxPdfCanvasPixels,
    });
    if (resolved.sourceRegion?.sourceFrame.kind === "pdf-visible-page") {
      const expected = resolved.sourceRegion.sourceFrame;
      const actual = prepared.sourceFrame;
      if (expected.pageIndex !== actual.pageIndex
        || expected.rotationDeg !== actual.rotationDeg
        || expected.userUnit !== actual.userUnit
        || expected.normalizedAgainst !== actual.normalizedAgainst
        || expected.origin !== actual.origin
        || expected.visibleBox.x !== actual.visibleBox.x
        || expected.visibleBox.y !== actual.visibleBox.y
        || expected.visibleBox.width !== actual.visibleBox.width
        || expected.visibleBox.height !== actual.visibleBox.height) {
        throw new Error("PDF source-region frame does not match the selected original PDF page.");
      }
    }
    // Source regions are normalized against the PDF.js viewport, not the
    // integer backing-store dimensions of the canvas. Keep these fractional
    // dimensions in the transform to avoid drift on rotated/non-integral pages.
    const sourceWidth = prepared.viewport.width;
    const sourceHeight = prepared.viewport.height;
    const canvasWidth = Math.max(1, Math.ceil(sourceWidth));
    const canvasHeight = Math.max(1, Math.ceil(sourceHeight));
    const crop = getRecognitionMediaCropBounds(sourceWidth, sourceHeight, resolved.sourceRegion);
    const output = getImagePreviewDimensions(crop.width, crop.height, maxImageEdge);
    const pageCanvas = createCanvas(canvasWidth, canvasHeight);
    canvas = pageCanvas;
    const task = startPdfPageRender(prepared, pageCanvas);
    await task.promise;

    const outputCanvas = createCanvas(output.width, output.height);
    try {
      const context = outputCanvas.getContext("2d");
      if (!context) throw new Error("Could not create a PDF preparation context.");
      context.drawImage(
        pageCanvas,
        crop.x, crop.y, crop.width, crop.height,
        0, 0, output.width, output.height,
      );
      const payload = await encodeCanvas(outputCanvas, outputMimeType);
      return {
        format: RECOGNITION_MEDIA_PACKAGE_FORMAT,
        version: RECOGNITION_MEDIA_PACKAGE_VERSION,
        source: packageSource(resolved),
        payload,
        mimeType: "image/webp",
        transform: createRecognitionMediaTransform(crop, sourceWidth, sourceHeight, output.width, output.height),
      };
    } finally {
      outputCanvas.width = 0;
      outputCanvas.height = 0;
    }
  } finally {
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    await destroyPdfDocument(pdf);
  }
}
