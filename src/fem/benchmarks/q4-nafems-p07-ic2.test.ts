import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic2Model,
  runNafemsP07Ic2Study,
  NAFEMS_P07_IC2_BODY_FORCE_N_M3,
  NAFEMS_P07_IC2_REFERENCE_STRESS_PA
} from "./q4-nafems-p07-ic2";

describe("NAFEMS P07 IC2 tapered membrane inertia Q4 benchmark", () => {
  it("uses the published acceleration, density, material, geometry and support scheme", () => {
    const model = createNafemsP07Ic2Model(4);
    expect(model.nodes).toHaveLength(25);
    expect(model.elements).toHaveLength(16);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic2-steel", E: 210e9, nu: 0.3, thickness: 0.1
    });
    expect(model.bodyForces).toHaveLength(model.elements.length);
    expect(model.bodyForces!.every(force =>
      force.bx === NAFEMS_P07_IC2_BODY_FORCE_N_M3 && force.by === 0
    )).toBe(true);
    expect(NAFEMS_P07_IC2_BODY_FORCE_N_M3).toBe(68_670);
    expect(model.supports).toHaveLength(5);
    const target = model.nodes.find(node => node.x === 0 && node.y === 2)!;
    expect(model.supports.find(support => support.node === target.id)).toEqual({
      node: target.id, ux: 0, uy: 0
    });
    expect(model.edgeTractions).toEqual([]);
    expect(NAFEMS_P07_IC2_REFERENCE_STRESS_PA).toBe(0.247e6);
  });

  it("converges the B-point stress under body force with global force and moment balance", () => {
    const rows = runNafemsP07Ic2Study([2, 4, 8, 16, 32, 64]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16, 32, 64]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.divisions + 1) ** 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceStressMPa).toBe(0.247);
      expect(Number.isFinite(row.recoveredStressMPa)).toBe(true);
      expect(row.recoveredStressMPa).toBeGreaterThan(0);
      expect(row.forceReferenceN).toBeCloseTo(82_404, 5);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-3);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(row.stressRecoveryMethod).toBe("Q4-gauss-point-extrapolation-and-area-weighted-material-region-average");
      expect(["within-1-percent", "within-5-percent", "outside-5-percent"]).toContain(row.comparisonBand);
    }
    for (let index = 1; index < rows.length; index++) {
      expect(rows[index].relativeStressErrorPercent).toBeLessThan(rows[index - 1].relativeStressErrorPercent);
    }
    expect(rows[5].recoveredStressMPa).toBeCloseTo(0.2447813, 5);
    expect(rows[5].relativeStressErrorPercent).toBeLessThan(1);
    expect(rows[5].solverMethod).not.toBe("sparse-direct-cholesky");
    expect(rows[5].iterations).toBeGreaterThan(0);
    console.info("NAFEMS_P07_IC2_Q4_MESH_STUDY=" + JSON.stringify(rows));
  }, 120_000);

  it("rejects odd, out-of-range and non-increasing mesh sequences", () => {
    expect(() => createNafemsP07Ic2Model(3)).toThrow(/even integer/);
    expect(() => createNafemsP07Ic2Model(66)).toThrow(/even integer/);
    expect(() => runNafemsP07Ic2Study([2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic2Study([4, 2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic2Study([2, 2])).toThrow(/strictly increasing/);
  });
});
