import { describe, expect, it } from "vitest";
import { splitS235RawDICSpatially } from "./s235-calibration";

describe("S235 pre-registered spatial split", () => {
  it("keeps training, embargo and hold-out mutually exclusive", () => {
    const points = [
      { x: 55.999 / 1000, y: 1, ux: 0, uy: 0 },
      { x: 56 / 1000, y: 1, ux: 0, uy: 0 },
      { x: 60 / 1000, y: 1, ux: 0, uy: 0 },
      { x: 63.999 / 1000, y: 1, ux: 0, uy: 0 },
      { x: 64 / 1000, y: 1, ux: 0, uy: 0 },
      { x: 80 / 1000, y: 1, ux: 0, uy: 0 }
    ];
    const split = splitS235RawDICSpatially(points);
    expect(split.training).toHaveLength(1);
    expect(split.embargo).toHaveLength(3);
    expect(split.holdout).toHaveLength(2);
    expect([...split.training, ...split.embargo, ...split.holdout]).toHaveLength(points.length);
    expect(split.training.every(point => point.x * 1000 < 56)).toBe(true);
    expect(split.holdout.every(point => point.x * 1000 >= 64)).toBe(true);
  });

  it("rejects overlapping or reversed split boundaries", () => {
    expect(() => splitS235RawDICSpatially([], {
      trainingXMaxMm: 64, holdoutXMinMm: 64, bufferWidthMm: 0
    })).toThrow(/positive embargo gap/);
  });
});
