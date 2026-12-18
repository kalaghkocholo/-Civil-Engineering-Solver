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

  it("uses the rendered center pivot when finding bounds of rotated attachments", () => {
    const rotated = { position: { x: 300, y: 80 }, size: { width: 310, height: 390 }, rotationDeg: 90 };
    const next = findNextAssetPlacement([rotated], { width: 430, height: 300 });
    // The rendered 90-degree attachment occupies x=260..650, so a 24-unit
    // gap requires the next 430-unit attachment to start at or beyond x=674.
    expect(next).toEqual({ x: 710, y: 80 });
  });

  it("searches free space left and above the viewport center", () => {
    const centerOccupied = {
      position: { x: 350, y: 200 },
      size: { width: 300, height: 300 },
      rotationDeg: 0,
    };
    expect(findNextAssetPlacement(
      [centerOccupied],
      { width: 200, height: 150 },
      { left: 0, top: 0, right: 1000, bottom: 700 },
    )).toEqual({ x: 70, y: 80 });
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
