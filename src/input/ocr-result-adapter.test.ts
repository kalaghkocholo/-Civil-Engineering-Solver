import { describe, expect, it } from "vitest";
import type { InputWorkspaceDocument } from "./schema";
import { migrateInputWorkspaceV1ToV2 } from "./schema-v2";
import { createRecognitionResultSetFromOcrLines } from "./ocr-result-adapter";

const baseWorkspace = (mimeType = "image/png"): InputWorkspaceDocument => ({
  format: "CIVIL_INPUT_WORKSPACE",
  schemaVersion: 1,
  metadata: {
    id: "workspace-ocr",
    title: "OCR source",
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:01:00.000Z",
  },
  revision: { id: "revision-ocr", number: 2 },
  coordinateSpace: { kind: "logical-canvas", unit: "logical-unit", origin: "top-left" },
  items: [],
  assets: [{
    id: "asset-ocr",
    fileName: mimeType === "application/pdf" ? "drawing.pdf" : "drawing.png",
    mimeType,
    sizeBytes: 1200,
    acquisition: "file-picker",
    createdAt: "2026-12-28T10:00:10.000Z",
    ...(mimeType === "application/pdf" ? { pageCount: 3 } : { pixelSize: { width: 1000, height: 500 } }),
  }],
});

const engine = {
  provider: "paddleocr.js",
  model: "PP-OCRv5 Arabic-script recognizer",
  version: "0.4.2",
  method: "ocr" as const,
};

const createdAt = "2026-12-28T10:05:00.000Z";

describe("OCR result adapter", () => {
  it("maps detected text polygons to the original image and keeps every observation proposed", () => {
    const source = migrateInputWorkspaceV1ToV2(baseWorkspace(), {
      revisionId: "revision-ocr-v2",
      updatedAt: "2026-12-28T10:02:00.000Z",
    });
    const result = createRecognitionResultSetFromOcrLines({
      id: "ocr-run-1",
      createdAt,
      source,
      engine,
      sourceFrame: {
        assetId: "asset-ocr",
        outputWidth: 1000,
        outputHeight: 500,
        outputToSourceNormalized: { uOffset: 0, vOffset: 0, uScale: 0.001, vScale: 0.002 },
      },
      lines: [{
        text: "بار 20 kN",
        score: 0.91,
        poly: [{ x: 100, y: 50 }, { x: 400, y: 50 }, { x: 400, y: 100 }, { x: 100, y: 100 }],
      }],
    });

    expect(result.workspaceId).toBe(source.metadata.id);
    expect(result.inputRevisionId).toBe(source.revision.id);
    // Raw OCR and its explicit unit-bearing quantity are independent review
    // hypotheses. Neither is solver input.
    expect(result.hypotheses).toHaveLength(2);
    expect(result.hypotheses[0]).toMatchObject({
      kind: "text",
      value: { kind: "text", text: "بار 20 kN" },
      confidence: 0.91,
      confidenceCalibration: "uncalibrated",
      reviewState: "proposed",
    });
    expect(result.hypotheses[0].semanticAssessment).toBeUndefined();
    expect(result.hypotheses[1]).toMatchObject({
      kind: "number",
      value: { kind: "number", value: 20, unit: "kN" },
      confidence: 0.91,
      confidenceCalibration: "uncalibrated",
      reviewState: "proposed",
      semanticAssessment: {
        state: "candidate",
        engineeringFactKind: "quantity-observation",
        engineeringFactValue: "20 kN",
      },
    });
    expect(result.hypotheses[1].evidence).toEqual(result.hypotheses[0].evidence);
    expect(result.hypotheses[0].evidence[0]).toMatchObject({
      kind: "asset-region",
      assetId: "asset-ocr",
      polygon: [
        { u: 0.1, v: 0.1 },
        { u: 0.4, v: 0.1 },
        { u: 0.4, v: 0.2 },
        { u: 0.1, v: 0.2 },
      ],
    });
  });

  it("maps cropped OCR coordinates back into the original image frame", () => {
    const source = migrateInputWorkspaceV1ToV2(baseWorkspace(), {
      revisionId: "revision-ocr-crop",
      updatedAt: "2026-12-28T10:02:00.000Z",
    });
    const result = createRecognitionResultSetFromOcrLines({
      id: "ocr-crop",
      createdAt,
      source,
      engine,
      sourceFrame: {
        assetId: "asset-ocr",
        outputWidth: 250,
        outputHeight: 125,
        outputToSourceNormalized: {
          uOffset: 0.1, vOffset: 0.2, uScale: 0.002, vScale: 0.004,
        },
      },
      lines: [{
        text: "E = 200 GPa",
        score: 0.88,
        poly: [{ x: 0, y: 0 }, { x: 250, y: 0 }, { x: 250, y: 125 }, { x: 0, y: 125 }],
      }],
    });
    expect(result.hypotheses[0].evidence[0]).toMatchObject({
      polygon: [
        { u: 0.1, v: 0.2 },
        { u: 0.6, v: 0.2 },
        { u: 0.6, v: 0.7 },
        { u: 0.1, v: 0.7 },
      ],
    });
  });

  it("binds PDF observations to the exact page", () => {
    const source = migrateInputWorkspaceV1ToV2(baseWorkspace("application/pdf"), {
      revisionId: "revision-ocr-pdf",
      updatedAt: "2026-12-28T10:02:00.000Z",
    });
    const result = createRecognitionResultSetFromOcrLines({
      id: "ocr-pdf",
      createdAt,
      source,
      engine,
      sourceFrame: {
        assetId: "asset-ocr",
        pageIndex: 2,
        outputWidth: 600,
        outputHeight: 800,
        outputToSourceNormalized: { uOffset: 0, vOffset: 0, uScale: 1 / 600, vScale: 1 / 800 },
      },
      lines: [{
        text: "صفحه ۳",
        score: 0.75,
        poly: [{ x: 10, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 30 }, { x: 10, y: 30 }],
      }],
    });
    expect(result.hypotheses[0].evidence[0]).toMatchObject({
      kind: "asset-region",
      pageIndex: 2,
    });
  });

  it("rejects malformed, out-of-frame and ungrounded OCR output", () => {
    const source = migrateInputWorkspaceV1ToV2(baseWorkspace(), {
      revisionId: "revision-ocr-invalid",
      updatedAt: "2026-12-28T10:02:00.000Z",
    });
    const options = {
      id: "ocr-invalid",
      createdAt,
      source,
      engine,
      sourceFrame: {
        assetId: "asset-ocr",
        outputWidth: 1000,
        outputHeight: 500,
        outputToSourceNormalized: { uOffset: 0, vOffset: 0, uScale: 0.001, vScale: 0.002 },
      },
    };
    expect(() => createRecognitionResultSetFromOcrLines({
      ...options,
      lines: [{ text: "x", score: 1.1, poly: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }] }],
    })).toThrow(/invalid text or confidence/);
    expect(() => createRecognitionResultSetFromOcrLines({
      ...options,
      lines: [{ text: "x", score: 0.9, poly: [{ x: -1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }] }],
    })).toThrow(/outside the processed raster/);
    expect(() => createRecognitionResultSetFromOcrLines({
      ...options,
      sourceFrame: { ...options.sourceFrame, assetId: "foreign-asset" },
      lines: [],
    })).toThrow(/does not belong/);
    expect(() => createRecognitionResultSetFromOcrLines({
      ...options,
      lines: [{ text: "x", score: 0.9, poly: [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }] }],
    })).toThrow(/zero area/);
  });
});
