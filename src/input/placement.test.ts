import { describe, expect, it } from "vitest";
import { findNextAssetPlacement } from "./placement";

describe("freeform attachment placement", () => {
  it("uses a stable starting point when the canvas has no attachments", () => {
    expect(findNextAssetPlacement([], { width: 430, height: 300 })).toEqual({ x: 70, y: 80 });
  });

  it("places a second attachment outside the first attachment's hit area", () => {
    const pdf = { position: { x: 70, y: 80 }, size: { width: 310, height: 390 }, rotationDeg: 0 };
    const image = findNextAssetPlacement([pdf], { width: 430, height: 300 });
    expect(image).toEqual({ x: 430, y: 80 });
    expect(image!.x).toBeGreaterThanOrEqual(pdf.position.x + pdf.size.width + 24);
  });

  it("accounts for the occupied bounds of rotated attachments", () => {
    const rotated = { position: { x: 300, y: 80 }, size: { width: 310, height: 390 }, rotationDeg: 90 };
    const next = findNextAssetPlacement([rotated], { width: 430, height: 300 });
    expect(next).not.toBeNull();
    expect(next!.x).toBeGreaterThanOrEqual(324);
  });

  it("returns null rather than overlapping when no canvas space remains", () => {
    const fullCanvas = { position: { x: 0, y: 0 }, size: { width: 1600, height: 1000 }, rotationDeg: 0 };
    expect(findNextAssetPlacement([fullCanvas], { width: 430, height: 300 })).toBeNull();
  });

  it("rejects invalid placement dimensions", () => {
    expect(findNextAssetPlacement([], { width: 0, height: 300 })).toBeNull();
    expect(findNextAssetPlacement([], { width: Number.NaN, height: 300 })).toBeNull();
  });
});
