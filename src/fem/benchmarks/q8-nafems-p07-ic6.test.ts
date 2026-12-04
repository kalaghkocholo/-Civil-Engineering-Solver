import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic6Q8Model,
  runNafemsP07Ic6Q8Study,
  NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N,
  NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N,
  NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA
} from "./q8-nafems-p07-ic6";

describe("NAFEMS P07 IC6 circular membrane point-load Q8 cross-check", () => {
  it("uses Q8 annular geometry and the quarter-symmetry share of the point load", () => {
    const model = createNafemsP07Ic6Q8Model(2, 32);
    expect(model.nodes).toHaveLength(3 * 2 * 32 + 2 * 2 + 2 * 32 + 1);
    expect(model.elements).toHaveLength(64);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic6-q8-steel", E: 210e9, nu: 0.3, thickness: 1
    });
    expect(model.loads).toHaveLength(1);
    const pointB = model.nodes.find(node => Math.abs(node.x) < 1e-10 && Math.abs(node.y - 11) < 1e-10);
    expect(pointB).toBeDefined();
    expect(model.loads[0]).toEqual({
      node: pointB!.id, fx: 0, fy: -NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N
    });
    expect(NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N).toBe(2.5e6);
    expect(model.supports).toHaveLength(10);
    expect(NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA).toBe(53.2e6);
  });

  it("records Q8 cross-formulation response and exposes the unresolved reference-stress difference", () => {
    const meshes = [
      { radial: 1, angular: 16 },
      { radial: 2, angular: 32 },
      { radial: 4, angular: 64 }
    ];
    const rows = runNafemsP07Ic6Q8Study(meshes);
    expect(rows.map(row => [row.radialDivisions, row.angularDivisions])).toEqual([
      [1, 16], [2, 32], [4, 64]
    ]);
    for (const row of rows) {
      expect(row.nodes).toBe(3 * row.radialDivisions * row.angularDivisions
        + 2 * row.radialDivisions + 2 * row.angularDivisions + 1);
      expect(row.elements).toBe(row.radialDivisions * row.angularDivisions);
      expect(row.solverDofs).toBeGreaterThan(0);
      expect(row.referenceHoopStressMPa).toBe(53.2);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.forceReferenceN).toBeCloseTo(2.5e6, 4);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(row.meshJacobianStatus).toBe("valid");
    }
    console.info("NAFEMS_P07_IC6_Q8_MESH_STUDY=" + JSON.stringify(rows));
    expect(rows[2].recoveredSignedSigmaYYMPa).toBeCloseTo(-61.6544, 3);
    expect(rows[2].relativeStressErrorPercent).toBeCloseTo(15.89166, 3);
    expect(rows[2].relativeStressErrorPercent).toBeGreaterThan(15);
  }, 120_000);

  it("rejects unsupported Q8 mesh sequences", () => {
    expect(() => createNafemsP07Ic6Q8Model(0, 16)).toThrow(/1..8 radial/);
    expect(() => runNafemsP07Ic6Q8Study([{ radial: 1, angular: 16 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Q8Study([
      { radial: 2, angular: 32 }, { radial: 1, angular: 64 }
    ])).toThrow(/strictly increasing/);
  });
});
