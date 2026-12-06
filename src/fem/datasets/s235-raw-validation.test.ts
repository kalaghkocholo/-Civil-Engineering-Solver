import { describe, expect, it } from "vitest";
import { compareS235RawDIC } from "./s235-raw-validation";

describe("S235 raw DIC Q8 field comparison", () => {
  it("evaluates displacement at off-node physical coordinates using Q8 interpolation", () => {
    const nodes = [
      { id: "1", x: 0, y: 0 }, { id: "2", x: 2, y: 0 },
      { id: "3", x: 2, y: 2 }, { id: "4", x: 0, y: 2 },
      { id: "5", x: 1, y: 0 }, { id: "6", x: 2, y: 1 },
      { id: "7", x: 1, y: 2 }, { id: "8", x: 0, y: 1 }
    ];
    const displacement = Object.fromEntries(nodes.map(node => [node.id, { ux: 0.001, uy: -0.002 }]));
    const metrics = compareS235RawDIC({
      nodes,
      elements: [{ id: "e1", nodes: ["1","2","3","4","5","6","7","8"], material: "m" }],
      material: { id: "m", E: 200e9, nu: 0.3, thickness: 0.003 },
      displacement,
      points: [
        { x: 0.75, y: 0.65, ux: 0.001, uy: -0.002 },
        { x: 1.4, y: 1.2, ux: 0.001, uy: -0.002 },
        { x: 1.8, y: 0.3, ux: 0.001, uy: -0.002 },
        { x: 3.0, y: 3.0, ux: 0.001, uy: -0.002 }
      ],
      formulation: "plane-stress"
    });
    expect(metrics.count).toBe(3);
    expect(metrics.skipped).toBe(1);
    expect(metrics.ux.rmseMm).toBeLessThan(1e-8);
    expect(metrics.uy.rmseMm).toBeLessThan(1e-8);
    expect(metrics.spatialBands).toHaveLength(3);
    expect(metrics.spatialBands.reduce((sum, band) => sum + band.count, 0)).toBe(3);
    expect(metrics.spatialBands.every(band => band.uxRmseMm < 1e-8 && band.uyRmseMm < 1e-8)).toBe(true);
    expect(metrics.spatialBands.every(band => Math.abs(band.uxMeanErrorMm) < 1e-8 && Math.abs(band.uyMeanErrorMm) < 1e-8)).toBe(true);
  });
});
