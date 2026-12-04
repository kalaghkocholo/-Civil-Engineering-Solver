import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic4Model,
  runNafemsP07Ic4Study,
  NAFEMS_P07_IC4_BODY_FORCE_N_M3,
  NAFEMS_P07_IC4_REFERENCE_SHEAR_PA
} from "./q4-nafems-p07-ic4";

describe("NAFEMS P07 IC4 tapered membrane in-plane gravity Q4 benchmark", () => {
  it("uses global negative-Y gravity and fully fixes the inner edge", () => {
    const model = createNafemsP07Ic4Model(4);
    expect(model.nodes).toHaveLength(25);
    expect(model.elements).toHaveLength(16);
    const leftNodes = model.nodes.filter(node => Math.abs(node.x) <= 1e-12);
    expect(leftNodes).toHaveLength(5);
    expect(model.supports).toHaveLength(5);
    expect(model.supports.every(support => support.ux === 0 && support.uy === 0)).toBe(true);
    expect(model.bodyForces).toHaveLength(16);
    expect(model.bodyForces!.every(load =>
      load.bx === 0 && load.by === -NAFEMS_P07_IC4_BODY_FORCE_N_M3
    )).toBe(true);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic4-steel", E: 210e9, nu: 0.3, thickness: 0.1
    });
    expect(NAFEMS_P07_IC4_REFERENCE_SHEAR_PA).toBe(0.2e6);
  });

  it("converges the B-point shear under gravity with balanced force and moment", () => {
    const rows = runNafemsP07Ic4Study([2, 4, 8, 16, 32, 64]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16, 32, 64]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.divisions + 1) ** 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceShearMPa).toBe(0.2);
      expect(Number.isFinite(row.recoveredSignedShearMPa)).toBe(true);
      expect(Number.isFinite(row.recoveredShearMagnitudeMPa)).toBe(true);
      expect(row.recoveredShearMagnitudeMPa).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.recoveryContributionCount).toBe(2);
      expect(Number.isFinite(row.recoveryShearSpreadMPa)).toBe(true);
      expect(row.forceReferenceN).toBeCloseTo(82404, 5);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-3);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
    }
    expect(rows[5].relativeStressErrorPercent).toBeLessThan(rows[0].relativeStressErrorPercent);
    console.info("NAFEMS_P07_IC4_Q4_MESH_STUDY=" + JSON.stringify(rows));
  }, 120_000);

  it("rejects invalid and non-increasing mesh sequences", () => {
    expect(() => createNafemsP07Ic4Model(3)).toThrow(/even integer/);
    expect(() => runNafemsP07Ic4Study([2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic4Study([4, 2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic4Study([2, 2])).toThrow(/strictly increasing/);
  });
});
