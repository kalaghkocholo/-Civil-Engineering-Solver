import { describe, expect, it } from "vitest";
import type { InputSourceRegionV2 } from "./schema-v2";
import {
  createRecognitionMediaTransform,
  getRecognitionMediaCropBounds,
} from "./recognition-media-package";

const imageRegion: InputSourceRegionV2 = {
  id: "region-1",
  assetId: "asset-1",
  sourceFrame: { kind: "image-pixels", widthPx: 1000, heightPx: 500, origin: "top-left" },
  polygon: [
    { u: 0.1, v: 0.2 },
    { u: 0.6, v: 0.2 },
    { u: 0.6, v: 0.7 },
    { u: 0.1, v: 0.7 },
  ],
  createdAt: "2026-12-19T00:00:00.000Z",
};

describe("recognition media crop and coordinate mapping", () => {
  it("uses the full source bounds when no region is selected", () => {
    expect(getRecognitionMediaCropBounds(800, 400)).toEqual({
      x: 0, y: 0, width: 800, height: 400,
    });
  });

  it("crops the polygon bounding rectangle in source pixels", () => {
    expect(getRecognitionMediaCropBounds(1000, 500, imageRegion)).toEqual({
      x: 100, y: 100, width: 500, height: 250,
      polygon: imageRegion.polygon,
    });
  });

  it("retains the original polygon and maps it into package coordinates", () => {
    const crop = getRecognitionMediaCropBounds(1000, 500, imageRegion);
    const transform = createRecognitionMediaTransform(crop, 1000, 500, 250, 125);
    expect(transform.sourcePolygon).toEqual(imageRegion.polygon);
    expect(transform.packagePolygon?.[0].u).toBeCloseTo(0, 10);
    expect(transform.packagePolygon?.[0].v).toBeCloseTo(0.6 / 174, 10);
    expect(transform.packagePolygon?.[1].u).toBeCloseTo(1, 10);
    expect(transform.packagePolygon?.[2].u).toBeCloseTo(1, 10);
    expect(transform.packagePolygon?.[2].v).toBeCloseTo(173.4 / 174, 10);
    expect(transform.packagePolygon?.[3].u).toBeCloseTo(0, 10);
    expect(transform.outputToSourceNormalized).toEqual({
      uOffset: 0.1,
      vOffset: 0.2,
      uScale: 0.002,
      vScale: 0.004,
    });
  });

  it("rejects degenerate and out-of-frame source polygons", () => {
    expect(() => getRecognitionMediaCropBounds(100, 100, {
      ...imageRegion,
      polygon: [{ u: 0.2, v: 0.2 }, { u: 0.2, v: 0.2 }, { u: 0.2, v: 0.2 }],
    })).toThrow();
    expect(() => getRecognitionMediaCropBounds(100, 100, {
      ...imageRegion,
      polygon: [{ u: -0.1, v: 0.2 }, { u: 0.5, v: 0.2 }, { u: 0.5, v: 0.8 }],
    })).toThrow();
  });
  it("preserves fractional PDF viewport dimensions in the source mapping", () => {
    const crop = { x: 61, y: 92, width: 307, height: 184 };
    const transform = createRecognitionMediaTransform(crop, 612.5, 367.25, 800, 480);
    expect(transform.sourceDimensions).toEqual({ width: 612.5, height: 367.25 });
    expect(transform.outputToSourceNormalized).toEqual({
      uOffset: 61 / 612.5,
      vOffset: 92 / 367.25,
      uScale: 307 / 612.5 / 800,
      vScale: 184 / 367.25 / 480,
    });
  });

  it("rejects zero-area polygons even when their bounding box is non-empty", () => {
    expect(() => getRecognitionMediaCropBounds(100, 100, {
      ...imageRegion,
      polygon: [{ u: 0.1, v: 0.1 }, { u: 0.5, v: 0.5 }, { u: 0.9, v: 0.9 }],
    })).toThrow();
  });

  it("rejects invalid source dimensions and transform bounds", () => {
    expect(() => getRecognitionMediaCropBounds(0, 100)).toThrow();
    expect(() => createRecognitionMediaTransform(
      { x: 90, y: 0, width: 20, height: 10 }, 100, 100, 20, 10,
    )).toThrow();
  });

  it("keeps a rotated PDF page's normalized source region in its visible-page frame", () => {
    const pdfRegion: InputSourceRegionV2 = {
      id: "pdf-region",
      assetId: "pdf-asset",
      sourceFrame: {
        kind: "pdf-visible-page",
        pageIndex: 2,
        visibleBox: { x: 18, y: 20, width: 576, height: 752 },
        rotationDeg: 90,
        userUnit: 1.25,
        normalizedAgainst: "visible-box-after-rotation",
        origin: "top-left",
      },
      polygon: [
        { u: 0.25, v: 0.1 },
        { u: 0.75, v: 0.1 },
        { u: 0.75, v: 0.4 },
        { u: 0.25, v: 0.4 },
      ],
      createdAt: "2026-12-19T00:00:00.000Z",
    };
    const rotatedViewport = { width: 752, height: 576 };
    const crop = getRecognitionMediaCropBounds(
      rotatedViewport.width, rotatedViewport.height, pdfRegion,
    );
    expect(crop).toEqual({
      x: 188, y: 57, width: 376, height: 174,
      polygon: pdfRegion.polygon,
    });
    const transform = createRecognitionMediaTransform(crop, 752, 576, 752, 348);
    expect(transform.packagePolygon).toEqual([
      { u: 0, v: 0 },
      { u: 1, v: 0 },
      { u: 1, v: 1 },
      { u: 0, v: 1 },
    ]);
  });

});
