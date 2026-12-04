import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic6Model,
  runNafemsP07Ic6Study,
  NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N,
  NAFEMS_P07_IC6_FULL_POINT_LOAD_N,
  NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA
} from "./q4-nafems-p07-ic6";

describe("NAFEMS P07 IC6 circular membrane point-load Q4 benchmark", () => {
  it("applies the quarter-sector share of the radial point load at B", () => {
    const model = createNafemsP07Ic6Model(2, 16);
    expect(model.nodes).toHaveLength(51);
    expect(model.elements).toHaveLength(32);
    expect(model.loads).toHaveLength(1);
    const pointB = model.nodes.find(node => Math.abs(node.x) < 1e-12 && Math.abs(node.y - 11) < 1e-12);
    expect(pointB).toBeDefined();
    expect(NAFEMS_P07_IC6_FULL_POINT_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N).toBe(2.5e6);
    expect(model.loads[0]).toEqual({ node: pointB!.id, fx: 0, fy: -2.5e6 });
    expect(model.edgeTractions).toHaveLength(0);
    expect(model.supports).toHaveLength(6);
    expect(NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA).toBe(53.2e6);
  });

  it("records the quarter-sector mesh response and unresolved reference-stress difference", () => {
    const meshes = [
      { radial: 2, angular: 16 },
      { radial: 4, angular: 32 },
      { radial: 8, angular: 64 },
      { radial: 16, angular: 128 }
    ];
    const rows = runNafemsP07Ic6Study(meshes);
    expect(rows.map(row => [row.radialDivisions, row.angularDivisions])).toEqual([
      [2, 16], [4, 32], [8, 64], [16, 128]
    ]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.radialDivisions + 1) * (row.angularDivisions + 1));
      expect(row.elements).toBe(row.radialDivisions * row.angularDivisions);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceHoopStressMPa).toBe(53.2);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.recoveredHoopStressMagnitudeMPa).toBeGreaterThan(0);
      expect(row.forceReferenceN).toBeCloseTo(2.5e6, 4);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
    }
    console.info("NAFEMS_P07_IC6_Q4_MESH_STUDY=" + JSON.stringify(rows));
    expect(rows[3].recoveredSignedSigmaYYMPa).toBeCloseTo(-61.8003, 3);
    expect(rows[3].relativeStressErrorPercent).toBeCloseTo(16.16599, 3);
    expect(rows[3].relativeStressErrorPercent).toBeGreaterThan(15);
  }, 120_000);

  it("rejects invalid radial/angular mesh sequences", () => {
    expect(() => createNafemsP07Ic6Model(0, 4)).toThrow(/1..32 radial/);
    expect(() => runNafemsP07Ic6Study([{ radial: 1, angularPerEighth: 4 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Study([
      { radial: 2, angularPerEighth: 8 }, { radial: 1, angularPerEighth: 16 }
    ])).toThrow(/strictly increasing/);
  });
});
