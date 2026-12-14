import { describe, expect, it } from "vitest";
import { getImagePreviewDimensions } from "./image-preview";

describe("image preview dimensions", () => {
  it("limits the longest edge without changing the aspect ratio", () => {
    expect(getImagePreviewDimensions(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(getImagePreviewDimensions(2400, 1200, 1200)).toEqual({ width: 1200, height: 600 });
  });

  it("does not upscale images already within the preview limit", () => {
    expect(getImagePreviewDimensions(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("handles portrait and very narrow images", () => {
    expect(getImagePreviewDimensions(1200, 2400)).toEqual({ width: 800, height: 1600 });
    expect(getImagePreviewDimensions(1, 9000)).toEqual({ width: 1, height: 1600 });
  });

  it("rejects invalid dimensions and limits", () => {
    expect(() => getImagePreviewDimensions(0, 100)).toThrow();
    expect(() => getImagePreviewDimensions(100, Number.NaN)).toThrow();
    expect(() => getImagePreviewDimensions(100, 100, -1)).toThrow();
  });
});
