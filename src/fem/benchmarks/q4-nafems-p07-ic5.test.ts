import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic5Model,
  runNafemsP07Ic5Study,
  NAFEMS_P07_IC5_OUTER_PRESSURE_PA,
  NAFEMS_P07_IC5_REFERENCE_HOOP_STRESS_PA,
  NAFEMS_P07_IC5_ANALYTIC_HOOP_STRESS_PA
} from "./q4-nafems-p07-ic5";

describe("NAFEMS P07 IC5 circular membrane edge-pressure Q4 benchmark", () => {
  it("creates a quarter-annulus mesh with radial symmetry restraints and inward outer pressure", () => {
    const model = createNafemsP07Ic5Model(2, 16);
    expect(model.nodes).toHaveLength(3 * 17);
    expect(model.elements).toHaveLength(32);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic5-steel", E: 210e9, nu: 0.3, thickness: 1
    });
    expect(model.supports).toHaveLength(6);
    expect(model.supports.filter(support => support.uy === 0)).toHaveLength(3);
    expect(model.supports.filter(support => support.ux === 0)).toHaveLength(3);
    expect(model.edgeTractions).toHaveLength(16);
    for (const load of model.edgeTractions!) {
      expect(load.edge).toBe(1);
      expect(Math.hypot(load.tx, load.ty)).toBeCloseTo(NAFEMS_P07_IC5_OUTER_PRESSURE_PA, 5);
    }
    const target = model.nodes.find(node => Math.abs(node.x - 10) < 1e-12 && Math.abs(node.y) < 1e-12);
    expect(target).toBeDefined();
    expect(NAFEMS_P07_IC5_REFERENCE_HOOP_STRESS_PA).toBe(1150e6);
    expect(NAFEMS_P07_IC5_ANALYTIC_HOOP_STRESS_PA / 1e6).toBeCloseTo(1152.38095238, 6);
  });

  it("converges the inner-edge hoop stress under uniform outer pressure", () => {
    const meshes = [
      { radial: 2, angular: 16 },
      { radial: 4, angular: 32 },
      { radial: 8, angular: 64 },
      { radial: 16, angular: 128 }
    ];
    const rows = runNafemsP07Ic5Study(meshes);
    expect(rows.map(row => [row.radialDivisions, row.angularDivisions])).toEqual([
      [2, 16], [4, 32], [8, 64], [16, 128]
    ]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.radialDivisions + 1) * (row.angularDivisions + 1));
      expect(row.elements).toBe(row.radialDivisions * row.angularDivisions);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceHoopStressMPa).toBe(1150);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.analyticHoopStressMPa).toBeCloseTo(1152.38095238, 6);
      expect(Number.isFinite(row.relativeAnalyticStressErrorPercent)).toBe(true);
      expect(row.recoveredSignedSigmaYYMPa).toBeLessThan(0);
      expect(row.recoveredHoopStressMagnitudeMPa).toBeGreaterThan(0);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
    }
    expect(rows[3].relativeStressErrorPercent).toBeLessThan(rows[0].relativeStressErrorPercent);
    expect(rows[3].relativeAnalyticStressErrorPercent).toBeLessThan(0.2);
    console.info("NAFEMS_P07_IC5_Q4_MESH_STUDY=" + JSON.stringify(rows));
  }, 120_000);

  it("rejects invalid radial/angular mesh sequences", () => {
    expect(() => createNafemsP07Ic5Model(0, 16)).toThrow(/1..32 radial/);
    expect(() => createNafemsP07Ic5Model(2, 1)).toThrow(/1..32 radial/);
    expect(() => runNafemsP07Ic5Study([{ radial: 2, angular: 16 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic5Study([
      { radial: 4, angular: 32 }, { radial: 2, angular: 64 }
    ])).toThrow(/strictly increasing/);
  });
});
