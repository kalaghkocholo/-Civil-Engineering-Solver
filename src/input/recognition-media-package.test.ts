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
    expect(transform.packagePolygon).toEqual([
      { u: 0, v: 0 },
      { u: 1, v: 0 },
      { u: 1, v: 1 },
      { u: 0, v: 1 },
    ]);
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
});
