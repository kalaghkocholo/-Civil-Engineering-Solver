import { describe, expect, it } from "vitest";
import { beginPinch, clampCanvasZoom, updatePinch, zoomAtPoint } from "./viewport";

describe("freeform canvas viewport transforms", () => {
  it("zooms around the selected focal point without moving that point", () => {
    const current = { zoom: 1, pan: { x: 30, y: -20 } };
    const focal = { x: 420, y: 260 };
    const next = zoomAtPoint(current, focal, 2);
    expect(next.zoom).toBe(2);
    expect(next.pan).toEqual({ x: -360, y: -300 });
    const beforeContentPoint = { x: (focal.x - current.pan.x) / current.zoom, y: (focal.y - current.pan.y) / current.zoom };
    expect({ x: next.pan.x + beforeContentPoint.x * next.zoom, y: next.pan.y + beforeContentPoint.y * next.zoom }).toEqual(focal);
  });

  it("clamps zoom to the supported range", () => {
    expect(clampCanvasZoom(0)).toBe(0.1);
    expect(clampCanvasZoom(9)).toBe(8);
    expect(clampCanvasZoom(1)).toBe(1);
  });

  it("pinches in and pans while keeping the original midpoint content anchored", () => {
    const start = beginPinch(
      { zoom: 1, pan: { x: 10, y: 20 } },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    );
    const next = updatePinch(start, { x: 80, y: 110 }, { x: 280, y: 110 });
    expect(next.zoom).toBe(2);
    expect(next.pan).toEqual({ x: -100, y: -50 });
  });

  it("does not mutate the source viewport during zoom calculations", () => {
    const source = { zoom: 1, pan: { x: 0, y: 0 } };
    zoomAtPoint(source, { x: 100, y: 100 }, 1.5);
    expect(source).toEqual({ zoom: 1, pan: { x: 0, y: 0 } });
  });
});
