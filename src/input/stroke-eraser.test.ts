import { describe, expect, it } from "vitest";
import { eraseStrokeSegments } from "./stroke-eraser";

const line = [{ x: 0, y: 0, t: 0 }, { x: 100, y: 0, t: 100 }];

describe("swept partial-stroke eraser", () => {
  it("splits a stroke at the swept eraser region instead of deleting the whole stroke", () => {
    const segments = eraseStrokeSegments(line, [{ x: 50, y: -20 }, { x: 50, y: 20 }], 5);
    expect(segments).toHaveLength(2);
    expect(segments[0][0].x).toBe(0);
    expect(segments[0][segments[0].length - 1].x).toBeLessThan(50);
    expect(segments[1][0].x).toBeGreaterThan(50);
    expect(segments[1][segments[1].length - 1].x).toBe(100);
  });

  it("updates the visible remainder as the live eraser path advances", () => {
    const firstFrame = eraseStrokeSegments(line, [{ x: 50, y: -20 }], 5);
    const laterFrame = eraseStrokeSegments(line, [{ x: 50, y: -20 }, { x: 50, y: 20 }], 5);
    expect(firstFrame).toHaveLength(1);
    expect(laterFrame).toHaveLength(2);
  });

  it("preserves a stroke when the eraser does not touch it", () => {
    expect(eraseStrokeSegments(line, [{ x: 50, y: 30 }], 5)).toEqual([line]);
  });

  it("does not create one-point fragments when the eraser removes an endpoint", () => {
    const segments = eraseStrokeSegments(line, [{ x: 0, y: 0 }], 8);
    expect(segments.every(segment => segment.length >= 2)).toBe(true);
    expect(segments[0][0].x).toBeGreaterThan(0);
  });
});
