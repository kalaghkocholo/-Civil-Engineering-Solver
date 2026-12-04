import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic6Q8Model,
  runNafemsP07Ic6Q8Study,
  NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N,
  NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA
} from "./q8-nafems-p07-ic6";

describe("NAFEMS P07 IC6 circular membrane point-load Q8 cross-check", () => {
  it("uses the full-ring eightfold radial point-load pattern", () => {
    const model = createNafemsP07Ic6Q8Model(2, 4);
    expect(model.nodes).toHaveLength(3 * 2 * 32 + 2 * 32);
    expect(model.elements).toHaveLength(64);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic6-q8-steel", E: 210e9, nu: 0.3, thickness: 1
    });
    expect(model.loads).toHaveLength(8);
    for (const load of model.loads) {
      expect(Math.hypot(load.fx, load.fy)).toBeCloseTo(NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N, 5);
    }
    const firstLoad = model.loads[0];
    expect(Math.atan2(-firstLoad.fy, -firstLoad.fx)).toBeCloseTo(Math.PI / 8, 6);
    expect(NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N).toBe(5e6);
    expect(model.supports).toHaveLength(3);
    const target = model.nodes.find(node => Math.abs(node.x - 10) < 1e-8 && Math.abs(node.y) < 1e-8);
    expect(target).toBeDefined();
    expect(NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA).toBe(53.2e6);
  });

  it("records Q8 response on the same full-ring mesh/load sequence as the Q4 study", () => {
    const meshes = [
      { radial: 1, angularPerEighth: 2 },
      { radial: 2, angularPerEighth: 4 },
      { radial: 4, angularPerEighth: 8 }
    ];
    const rows = runNafemsP07Ic6Q8Study(meshes);
    expect(rows.map(row => [row.radialDivisions, row.angularDivisionsPerEighth])).toEqual([
      [1, 2], [2, 4], [4, 8]
    ]);
    for (const row of rows) {
      expect(row.totalAngularDivisions).toBe(8 * row.angularDivisionsPerEighth);
      expect(row.nodes).toBe(3 * row.radialDivisions * row.totalAngularDivisions
        + 2 * row.totalAngularDivisions);
      expect(row.elements).toBe(row.radialDivisions * row.totalAngularDivisions);
      expect(row.solverDofs).toBeGreaterThan(0);
      expect(row.referenceHoopStressMPa).toBe(53.2);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.recoveryContributionCount).toBe(2);
      expect(Number.isFinite(row.recoverySpreadMPa)).toBe(true);
      expect(row.forceReferenceN).toBeCloseTo(40e6, 4);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(row.meshJacobianStatus).toBe("valid");
    }
    console.info("NAFEMS_P07_IC6_Q8_MESH_STUDY=" + JSON.stringify(rows));
  }, 120_000);

  it("rejects unsupported Q8 mesh sequences", () => {
    expect(() => createNafemsP07Ic6Q8Model(0, 4)).toThrow(/1..4 radial/);
    expect(() => runNafemsP07Ic6Q8Study([{ radial: 1, angularPerEighth: 2 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Q8Study([
      { radial: 2, angularPerEighth: 4 }, { radial: 1, angularPerEighth: 8 }
    ])).toThrow(/strictly increasing/);
  });
});
