/**
 * Converts local OCR line detections into revision-bound Civil hypotheses.
 *
 * OCR output remains raw text evidence. A separate conservative parser may add
 * unit-bearing quantity candidates; these are uncalibrated, unconfirmed and
 * never identify load/support/material meaning or become solver input.
 */
import type { InputWorkspaceDocumentAny } from "./schema-v2";
import { extractEngineeringQuantityCandidates } from "./engineering-quantity-candidates";
import { extractEngineeringTermCandidates } from "./engineering-term-candidates";
import {
  RECOGNITION_RESULT_FORMAT,
  RECOGNITION_RESULT_SCHEMA_VERSION,
  validateRecognitionResultSet,
  type RecognitionEngine,
  type RecognitionResultSet,
} from "./recognition-schema";

export type OcrPoint = Readonly<{ x: number; y: number }>;

export type OcrDetectedLineV1 = Readonly<{
  text: string;
  score: number;
  /** Polygon in the exact pixel frame passed to the OCR engine. */
  poly: readonly OcrPoint[];
}>;

export type OcrSourceFrameV1 = Readonly<{
  assetId: string;
  pageIndex?: number;
  sourceRegionId?: string;
  /** Dimensions of the exact raster passed to OCR. */
  outputWidth: number;
  outputHeight: number;
  /** Maps output pixel coordinates into the original source's normalized frame. */
  outputToSourceNormalized: Readonly<{
    uOffset: number;
    vOffset: number;
    uScale: number;
    vScale: number;
  }>;
}>;

const nonEmpty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

function validateSourceFrame(
  source: InputWorkspaceDocumentAny,
  frame: OcrSourceFrameV1,
): void {
  const asset = source.assets.find(item => item.id === frame.assetId);
  if (!asset) throw new Error("OCR source asset does not belong to this workspace revision.");
  if (!Number.isSafeInteger(frame.outputWidth) || frame.outputWidth <= 0
    || !Number.isSafeInteger(frame.outputHeight) || frame.outputHeight <= 0) {
    throw new Error("OCR raster dimensions must be positive safe integers.");
  }
  const map = frame.outputToSourceNormalized;
  if (![map.uOffset, map.vOffset, map.uScale, map.vScale].every(Number.isFinite)
    || map.uScale <= 0 || map.vScale <= 0) {
    throw new Error("OCR source-coordinate transform is invalid.");
  }
  if (frame.pageIndex !== undefined) {
    if (!Number.isSafeInteger(frame.pageIndex) || frame.pageIndex < 0
      || asset.mimeType.toLowerCase() !== "application/pdf"
      || (asset.pageCount !== undefined && frame.pageIndex >= asset.pageCount)) {
      throw new Error("OCR PDF page index does not match the source asset.");
    }
  } else if (asset.mimeType.toLowerCase() === "application/pdf") {
    throw new Error("OCR output for a PDF must identify its exact page.");
  }
  if (frame.sourceRegionId !== undefined) {
    if (source.schemaVersion !== 2) throw new Error("OCR source regions require workspace schema version 2.");
    const region = source.sourceRegions.find(item => item.id === frame.sourceRegionId);
    if (!region || region.assetId !== frame.assetId) {
      throw new Error("OCR source region does not belong to the selected source asset.");
    }
    if (region.sourceFrame.kind === "pdf-visible-page" && region.sourceFrame.pageIndex !== frame.pageIndex) {
      throw new Error("OCR PDF page differs from the selected source region.");
    }
  }
}

function mapPolygon(
  polygon: readonly OcrPoint[],
  frame: OcrSourceFrameV1,
): Array<{ u: number; v: number }> {
  if (polygon.length < 3 || polygon.length > 64) {
    throw new Error("OCR line polygon must contain between 3 and 64 vertices.");
  }
  const mapped = polygon.map(point => {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)
      || point.x < 0 || point.y < 0
      || point.x > frame.outputWidth || point.y > frame.outputHeight) {
      throw new Error("OCR line polygon contains coordinates outside the processed raster.");
    }
    const u = frame.outputToSourceNormalized.uOffset
      + point.x * frame.outputToSourceNormalized.uScale;
    const v = frame.outputToSourceNormalized.vOffset
      + point.y * frame.outputToSourceNormalized.vScale;
    if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) {
      throw new Error("OCR line polygon maps outside the original source frame.");
    }
    return { u, v };
  });
  const area = mapped.reduce((sum, point, index) => {
    const next = mapped[(index + 1) % mapped.length];
    return sum + point.u * next.v - next.u * point.v;
  }, 0) / 2;
  if (Math.abs(area) <= 1e-12) throw new Error("OCR line polygon has zero area.");
  return mapped;
}

/**
 * Builds only proposed text observations. It preserves OCR text exactly and
 * maps every detected polygon back to the original image/PDF source frame.
 */
export function createRecognitionResultSetFromOcrLines(options: {
  id: string;
  createdAt: string;
  source: InputWorkspaceDocumentAny;
  sourceFrame: OcrSourceFrameV1;
  engine: RecognitionEngine;
  lines: readonly OcrDetectedLineV1[];
}): RecognitionResultSet {
  if (!nonEmpty(options.id) || !Number.isFinite(Date.parse(options.createdAt))) {
    throw new Error("OCR result set requires a stable ID and valid timestamp.");
  }
  if (options.engine.method !== "ocr" || !nonEmpty(options.engine.provider)
    || !nonEmpty(options.engine.model) || !nonEmpty(options.engine.version)) {
    throw new Error("OCR engine metadata is incomplete or has an invalid method.");
  }
  validateSourceFrame(options.source, options.sourceFrame);
  if (options.lines.length > 20_000) throw new Error("OCR output exceeds the maximum line count.");
  let quantityCandidateCount = 0;
  let engineeringTermCandidateCount = 0;
  const hypotheses = options.lines.flatMap((line, index) => {
    if (!nonEmpty(line.text) || !Number.isFinite(line.score) || line.score < 0 || line.score > 1) {
      throw new Error(`OCR line ${index} has invalid text or confidence.`);
    }
    const polygon = mapPolygon(line.poly, options.sourceFrame);
    const evidence = [{
      kind: "asset-region" as const,
      assetId: options.sourceFrame.assetId,
      ...(options.sourceFrame.pageIndex !== undefined ? { pageIndex: options.sourceFrame.pageIndex } : {}),
      ...(options.sourceFrame.sourceRegionId !== undefined ? { sourceRegionId: options.sourceFrame.sourceRegionId } : {}),
      polygon,
    }];
    const textHypothesis = {
      id: `ocr:${options.id}:${index + 1}`,
      kind: "text" as const,
      value: { kind: "text" as const, text: line.text },
      confidence: line.score,
      confidenceCalibration: "uncalibrated" as const,
      reviewState: "proposed" as const,
      evidence,
      createdAt: options.createdAt,
    };
    const remainingQuantitySlots = Math.max(0, 2_000 - quantityCandidateCount);
    const quantityCandidates = remainingQuantitySlots > 0
      ? extractEngineeringQuantityCandidates(line.text).slice(0, remainingQuantitySlots)
      : [];
    quantityCandidateCount += quantityCandidates.length;
    const quantityHypotheses = quantityCandidates.map((candidate, quantityIndex) => ({
      id: `ocrq:${options.id}:${index + 1}:${quantityIndex + 1}`,
      kind: "number" as const,
      value: { kind: "number" as const, value: candidate.value, unit: candidate.unit },
      confidence: line.score,
      confidenceCalibration: "uncalibrated" as const,
      reviewState: "proposed" as const,
      semanticAssessment: {
        state: "candidate" as const,
        meaning: `مقدار عددی دارای واحد صریح ${candidate.unit}؛ نیازمند بازبینی متن و زمینهٔ نقشه.`,
        engineeringFactKind: "quantity-observation",
        engineeringFactValue: candidate.normalized,
        relatedEntityIds: [],
        rationale: `استخراج واژه‌نامه‌ای از متن OCR؛ عبارت دیده‌شده: «${candidate.raw}». این قاعده نوع کمیت یا نقش آن در سازه را تعیین نمی‌کند.`,
      },
      evidence,
      createdAt: options.createdAt,
    }));
    const remainingTermSlots = Math.max(0, 2_000 - engineeringTermCandidateCount);
    const termCandidates = remainingTermSlots > 0
      ? extractEngineeringTermCandidates(line.text).slice(0, remainingTermSlots)
      : [];
    engineeringTermCandidateCount += termCandidates.length;
    const termHypotheses = termCandidates.map((candidate, termIndex) => ({
      id: `ocrt:${options.id}:${index + 1}:${termIndex + 1}`,
      kind: "text" as const,
      value: { kind: "text" as const, text: candidate.raw },
      confidence: line.score,
      confidenceCalibration: "uncalibrated" as const,
      reviewState: "proposed" as const,
      semanticAssessment: {
        state: "candidate" as const,
        meaning: `ذکر واژهٔ مهندسی «${candidate.raw}» در متن؛ وجود عضو یا شرط مرزی در مدل از آن نتیجه نمی‌شود.`,
        engineeringFactKind: "engineering-term-mention",
        engineeringFactValue: candidate.concept,
        relatedEntityIds: [],
        rationale: "تشخیص واژه‌نامه‌ای و مستقل از OCR؛ فقط ذکر متنی را ثبت می‌کند و معنای فیزیکی را تعیین نمی‌کند.",
      },
      evidence,
      createdAt: options.createdAt,
    }));
    return [textHypothesis, ...quantityHypotheses, ...termHypotheses];
  });

  const result: RecognitionResultSet = {
    format: RECOGNITION_RESULT_FORMAT,
    schemaVersion: RECOGNITION_RESULT_SCHEMA_VERSION,
    id: options.id,
    workspaceId: options.source.metadata.id,
    inputRevisionId: options.source.revision.id,
    createdAt: options.createdAt,
    engine: { ...options.engine },
    hypotheses,
  };
  const issues = validateRecognitionResultSet(result, options.source);
  const errors = issues.filter(issue => issue.severity === "error");
  if (errors.length) {
    throw new Error("OCR result does not match the source workspace: "
      + errors.map(issue => issue.code).join(", "));
  }
  return result;
}
