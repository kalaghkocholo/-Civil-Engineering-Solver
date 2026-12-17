import { describe, expect, it } from "vitest";
import { canvasCssPixelsToLogical, canvasLogicalPixelsToCss, readableCanvasFontSize, readableCanvasStrokeWidth } from "./canvas-sizing";

describe("responsive canvas sizing", () => {
  it("maps the same CSS size to logical units across phone and desktop widths", () => {
    const phone = canvasCssPixelsToLogical(18, 360);
    const desktop = canvasCssPixelsToLogical(18, 1440);
    expect(phone).toBe(80);
    expect(desktop).toBe(20);
    expect(canvasLogicalPixelsToCss(phone, 360)).toBe(18);
    expect(canvasLogicalPixelsToCss(desktop, 1440)).toBe(18);
  });
  it("keeps text and strokes above their minimum screen size when zoomed out", () => {
    expect(canvasLogicalPixelsToCss(readableCanvasFontSize(20, 360, 0.25), 360, 0.25)).toBeCloseTo(14);
    expect(canvasLogicalPixelsToCss(readableCanvasStrokeWidth(1, 360, 0.25), 360, 0.25)).toBeCloseTo(1.25);
  });
  it("scales controls consistently with zoom", () => {
    const logical = canvasCssPixelsToLogical(24, 720, 2);
    expect(logical).toBeCloseTo(26.6666667);
    expect(canvasLogicalPixelsToCss(logical, 720, 2)).toBeCloseTo(24);
  });
});
