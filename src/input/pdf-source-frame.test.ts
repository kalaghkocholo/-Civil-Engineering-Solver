import { describe, expect, it } from "vitest";
import {
  createPdfVisiblePageSourceFrame,
  denormalizePdfViewportPoint,
  normalizePdfViewportPoint,
} from "./pdf-source-frame";

describe("PDF source-frame geometry", () => {
  it("persists PDF.js visible bounds without pretending they are raw MediaBox/CropBox", () => {
    expect(createPdfVisiblePageSourceFrame(1, {
      pageNumber: 2,
      view: [18, 20, 594, 772],
      rotate: 90,
      userUnit: 1.25,
    })).toEqual({
      kind: "pdf-visible-page",
      pageIndex: 1,
      visibleBox: { x: 18, y: 20, width: 576, height: 752 },
      rotationDeg: 90,
      userUnit: 1.25,
      normalizedAgainst: "visible-box-after-rotation",
      origin: "top-left",
    });
  });

  it.each([0, 90, 180, 270, 360, -90])("normalizes valid page rotation %i", rotation => {
    const frame = createPdfVisiblePageSourceFrame(0, {
      pageNumber: 1, view: [0, 0, 612, 792], rotate: rotation, userUnit: 1,
    });
    expect(frame.rotationDeg).toBe(((rotation % 360) + 360) % 360);
  });

  it("rejects invalid page indexes, page numbering, bounds, rotations and UserUnit", () => {
    const valid = { pageNumber: 1, view: [0, 0, 612, 792], rotate: 0, userUnit: 1 };
    expect(() => createPdfVisiblePageSourceFrame(-1, valid)).toThrow(/zero-based/);
    expect(() => createPdfVisiblePageSourceFrame(0, { ...valid, pageNumber: 2 })).toThrow(/pageNumber/);
    expect(() => createPdfVisiblePageSourceFrame(0, { ...valid, view: [0, 0, 0, 792] })).toThrow(/positive width/);
    expect(() => createPdfVisiblePageSourceFrame(0, { ...valid, rotate: 45 })).toThrow(/multiple of 90/);
    expect(() => createPdfVisiblePageSourceFrame(0, { ...valid, userUnit: 0 })).toThrow(/UserUnit/);
  });

  it.each([
    [0, 0, 816, 1056],
    [90, 0, 1056, 816],
    [180, 0, 816, 1056],
    [270, 0, 1056, 816],
  ])("round-trips normalized viewport coordinates for rotated page dimensions %i", (_rotation, _unused, width, height) => {
    const viewport = { width, height };
    const source = { x: width * 0.37, y: height * 0.62 };
    const normalized = normalizePdfViewportPoint(source, viewport);
    const restored = denormalizePdfViewportPoint(normalized, viewport);
    expect(restored.x).toBeCloseTo(source.x, 10);
    expect(restored.y).toBeCloseTo(source.y, 10);
  });

  it("clamps pointer positions to the visible viewport and rejects invalid stored points", () => {
    expect(normalizePdfViewportPoint({ x: -5, y: 1200 }, { width: 100, height: 100 }))
      .toEqual({ u: 0, v: 1 });
    expect(() => denormalizePdfViewportPoint({ u: 1.01, v: 0.5 }, { width: 100, height: 100 }))
      .toThrow(/inside \[0,1\]/);
    expect(() => normalizePdfViewportPoint({ x: 1, y: 1 }, { width: 0, height: 100 }))
      .toThrow(/positive finite dimensions/);
  });
});
