import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic6Model,
  runNafemsP07Ic6Study,
  NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N,
  NAFEMS_P07_IC6_FULL_POINT_LOAD_N,
  NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA
} from "./q4-nafems-p07-ic6";

describe("NAFEMS P07 IC6 circular membrane point-load Q4 benchmark", () => {
  it("applies the eightfold radial point-load pattern at sector midpoints", () => {
    const model = createNafemsP07Ic6Model(2, 4);
    expect(model.nodes).toHaveLength(3 * 8 * 4);
    expect(model.elements).toHaveLength(2 * 8 * 4);
    expect(model.loads).toHaveLength(8);
    expect(NAFEMS_P07_IC6_FULL_POINT_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N).toBe(5e6);
    expect(model.loads).toHaveLength(8);
    for (const load of model.loads) expect(Math.hypot(load.fx, load.fy)).toBeCloseTo(5e6, 5);
    const firstLoad = model.loads[0];
    expect(firstLoad.fx).toBeLessThan(0);
    expect(firstLoad.fy).toBeLessThan(0);
    expect(Math.atan2(-firstLoad.fy, -firstLoad.fx)).toBeCloseTo(Math.PI / 8, 6);
    expect(model.edgeTractions).toHaveLength(0);
    expect(model.supports).toHaveLength(3);
    expect(NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA).toBe(53.2e6);
  });

  it("records the mesh response and exposes the unresolved difference from the reference stress", () => {
    const meshes = [
      { radial: 1, angularPerEighth: 4 },
      { radial: 2, angularPerEighth: 8 },
      { radial: 4, angularPerEighth: 16 },
      { radial: 8, angularPerEighth: 32 }
    ];
    const rows = runNafemsP07Ic6Study(meshes);
    expect(rows.map(row => [row.radialDivisions, row.angularDivisionsPerEighth])).toEqual([
      [1, 4], [2, 8], [4, 16], [8, 32]
    ]);
    for (const row of rows) {
      expect(row.totalAngularDivisions).toBe(8 * row.angularDivisionsPerEighth);
      expect(row.nodes).toBe((row.radialDivisions + 1) * row.totalAngularDivisions);
      expect(row.elements).toBe(row.radialDivisions * row.totalAngularDivisions);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceHoopStressMPa).toBe(53.2);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.recoveredHoopStressMagnitudeMPa).toBeGreaterThan(0);
      expect(row.forceReferenceN).toBeCloseTo(40e6, 4);
      expect(row.recoveryContributionCount).toBe(2);
      expect(Number.isFinite(row.recoveryShearSpreadMPa)).toBe(true);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
    }
    console.info("NAFEMS_P07_IC6_Q4_MESH_STUDY=" + JSON.stringify(rows));
    expect(rows[3].relativeStressErrorPercent).toBeLessThan(20);
  }, 120_000);

  it("rejects invalid radial/angular mesh sequences", () => {
    expect(() => createNafemsP07Ic6Model(0, 4)).toThrow(/1..32 radial/);
    expect(() => runNafemsP07Ic6Study([{ radial: 1, angularPerEighth: 4 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Study([
      { radial: 2, angularPerEighth: 8 }, { radial: 1, angularPerEighth: 16 }
    ])).toThrow(/strictly increasing/);
  });
});
