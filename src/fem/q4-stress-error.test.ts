import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { estimateQ4StressError } from "./q4-stress-error";

function singleElement(): PlaneStressQ4Model {
  return {
    nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }, { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }],
    materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 }],
    elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
    loads: [], supports: []
  };
}
function resultWithStress(values: number[]) {
  const g = 1 / Math.sqrt(3);
  const points = [[-g, -g], [-g, g], [g, -g], [g, g]];
  return { elements: { Q1: { area: 2, integrationPoints: points.map(([xi, eta], i) => ({
    xi, eta, determinantJ: 0.5,
    stress: { sx: values[i], sy: 0, txy: 0, sz: 0 },
    strain: { ex: 0, ey: 0, gammaXY: 0 },
    vonMises: Math.abs(values[i])
  })) } } } as any;
}

describe("Q4 stress-error recovery indicator", () => {
  it("returns zero error for a constant-stress patch", () => {
    const estimate = estimateQ4StressError(singleElement(), resultWithStress([12e6, 12e6, 12e6, 12e6]));
    expect(estimate.globalRelativeError).toBeCloseTo(0, 10);
    expect(estimate.elements[0].errorEnergy).toBeCloseTo(0, 5);
    expect(estimate.totalRecoveredEnergy).toBeGreaterThan(0);
  });

  it("detects a non-constant Gauss-point stress field", () => {
    const estimate = estimateQ4StressError(singleElement(), resultWithStress([10e6, 20e6, 30e6, 40e6]));
    expect(estimate.globalRelativeError).toBeGreaterThan(1e-4);
    expect(estimate.elements[0].errorEnergy).toBeGreaterThan(0);
  });

  it("rejects missing or incomplete Gauss-point data", () => {
    expect(() => estimateQ4StressError(singleElement(), { elements: { Q1: { area: 2, integrationPoints: [] } } } as any))
      .toThrow(/four Gauss-point results/);
  });
});
