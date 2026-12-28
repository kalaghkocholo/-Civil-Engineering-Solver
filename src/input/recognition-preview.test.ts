import { describe, expect, it } from "vitest";
import type { RecognitionEvidenceReference } from "./recognition-schema";
import {
  getRecognitionAssetRegionEvidence,
  getRecognitionPolygonSvgPoints,
} from "./recognition-preview";

describe("source-linked OCR preview geometry", () => {
  it("keeps image and page identity attached to normalized evidence", () => {
    const evidence: RecognitionEvidenceReference[] = [
      { kind: "asset", assetId: "image-1" },
      { kind: "asset-region", assetId: "image-1", polygon: [
        { u: 0.1, v: 0.2 }, { u: 0.8, v: 0.2 }, { u: 0.8, v: 0.4 },
      ] },
      { kind: "asset-region", assetId: "pdf-1", pageIndex: 2, polygon: [
        { u: 0.2, v: 0.3 }, { u: 0.4, v: 0.3 }, { u: 0.4, v: 0.5 },
      ] },
    ];
    const regions = getRecognitionAssetRegionEvidence(evidence);
    expect(regions).toHaveLength(2);
    expect(regions[0]).toMatchObject({ assetId: "image-1" });
    expect(regions[1]).toMatchObject({ assetId: "pdf-1", pageIndex: 2 });
  });

  it("converts normalized polygons without changing their source-frame geometry", () => {
    expect(getRecognitionPolygonSvgPoints([
      { u: 0.125, v: 0.25 }, { u: 0.875, v: 0.25 }, { u: 0.875, v: 0.75 },
    ])).toBe("125,250 875,250 875,750");
  });

  it("rejects malformed or out-of-frame polygons before rendering", () => {
    expect(() => getRecognitionPolygonSvgPoints([{ u: 0, v: 0 }, { u: 1, v: 1 }])).toThrow();
    expect(() => getRecognitionPolygonSvgPoints([
      { u: -0.01, v: 0.2 }, { u: 0.5, v: 0.2 }, { u: 0.5, v: 0.8 },
    ])).toThrow();
    expect(getRecognitionAssetRegionEvidence([{
      kind: "asset-region", assetId: "bad", polygon: [
        { u: 0, v: 0 }, { u: 1.1, v: 0 }, { u: 0, v: 1 },
      ],
    }])).toEqual([]);
  });
});
