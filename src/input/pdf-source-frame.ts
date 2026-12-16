import type { InputSourceFrameV2 } from "./schema-v2";

export type PdfVisiblePageSourceFrame = Extract<InputSourceFrameV2, { kind: "pdf-visible-page" }>;

export type PdfPageGeometry = {
  /** PDF.js PDFPageProxy.view: [x1, y1, x2, y2] in PDF user-space units. */
  view: readonly number[];
  /** Effective clockwise page rotation reported by PDF.js. */
  rotate: number;
  /** PDF default user-space unit multiplier reported by PDF.js. */
  userUnit: number;
  /** PDF.js pageNumber is one-based. */
  pageNumber?: number;
};

export type PdfPageViewportSize = {
  width: number;
  height: number;
};

export type NormalizedPdfPoint = {
  u: number;
  v: number;
};

export type PdfViewportPoint = {
  x: number;
  y: number;
};

function assertViewport(viewport: PdfPageViewportSize): void {
  if (!Number.isFinite(viewport.width) || viewport.width <= 0
    || !Number.isFinite(viewport.height) || viewport.height <= 0) {
    throw new Error("PDF page viewport must have positive finite dimensions.");
  }
}

/**
 * Converts PDF.js visible page metadata into the persisted, zero-based
 * source-frame contract. The visible bounds are not mislabeled as raw
 * MediaBox/CropBox values.
 */
export function createPdfVisiblePageSourceFrame(
  pageIndex: number,
  page: PdfPageGeometry,
): PdfVisiblePageSourceFrame {
  if (!Number.isInteger(pageIndex) || pageIndex < 0) {
    throw new Error("PDF source page index must be a non-negative zero-based integer.");
  }
  if (page.pageNumber !== undefined && page.pageNumber !== pageIndex + 1) {
    throw new Error("PDF.js pageNumber must equal the zero-based source index plus one.");
  }
  if (page.view.length !== 4 || page.view.some(value => !Number.isFinite(value))) {
    throw new Error("PDF.js visible page bounds must contain four finite coordinates.");
  }
  const [x1, y1, x2, y2] = page.view;
  if (x2 <= x1 || y2 <= y1) {
    throw new Error("PDF.js visible page bounds must have positive width and height.");
  }
  if (!Number.isFinite(page.rotate) || page.rotate % 90 !== 0) {
    throw new Error("PDF page rotation must be a finite multiple of 90 degrees.");
  }
  if (!Number.isFinite(page.userUnit) || page.userUnit <= 0) {
    throw new Error("PDF page UserUnit must be positive and finite.");
  }
  const rotationDeg = ((page.rotate % 360) + 360) % 360;
  if (![0, 90, 180, 270].includes(rotationDeg)) {
    throw new Error("PDF page rotation must resolve to 0, 90, 180 or 270 degrees.");
  }

  return {
    kind: "pdf-visible-page",
    pageIndex,
    visibleBox: { x: x1, y: y1, width: x2 - x1, height: y2 - y1 },
    rotationDeg: rotationDeg as 0 | 90 | 180 | 270,
    userUnit: page.userUnit,
    normalizedAgainst: "visible-box-after-rotation",
    origin: "top-left",
  };
}

/** Converts an SVG point in the PDF.js rotated viewport into [0,1] coordinates. */
export function normalizePdfViewportPoint(
  point: PdfViewportPoint,
  viewport: PdfPageViewportSize,
): NormalizedPdfPoint {
  assertViewport(viewport);
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error("PDF viewport point must contain finite coordinates.");
  }
  return {
    u: Math.min(1, Math.max(0, point.x / viewport.width)),
    v: Math.min(1, Math.max(0, point.y / viewport.height)),
  };
}

/** Maps a persisted normalized point back into the same rotated PDF.js viewport. */
export function denormalizePdfViewportPoint(
  point: NormalizedPdfPoint,
  viewport: PdfPageViewportSize,
): PdfViewportPoint {
  assertViewport(viewport);
  if (!Number.isFinite(point.u) || !Number.isFinite(point.v)
    || point.u < 0 || point.u > 1 || point.v < 0 || point.v > 1) {
    throw new Error("Normalized PDF point must be finite and inside [0,1].");
  }
  return { x: point.u * viewport.width, y: point.v * viewport.height };
}
