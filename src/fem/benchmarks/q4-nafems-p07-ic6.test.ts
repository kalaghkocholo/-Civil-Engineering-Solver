import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic6Model,
  runNafemsP07Ic6Study,
  NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N,
  NAFEMS_P07_IC6_FULL_POINT_LOAD_N,
  NAFEMS_P07_IC6_INDEPENDENT_DECK_LOAD_N,
  NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA
} from "./q4-nafems-p07-ic6";

describe("NAFEMS P07 IC6 circular membrane point-load Q4 benchmark", () => {
  it("places the point load at the outer-arc midpoint and preserves the vendor-described 5 MN magnitude", () => {
    const model = createNafemsP07Ic6Model(2, 16);
    expect(model.nodes).toHaveLength(51);
    expect(model.elements).toHaveLength(32);
    expect(model.loads).toHaveLength(1);
    const pointB = model.nodes.find(node =>
      Math.abs(node.x - 11 / Math.SQRT2) < 1e-8
      && Math.abs(node.y - 11 / Math.SQRT2) < 1e-8
    );
    expect(pointB).toBeDefined();
    expect(NAFEMS_P07_IC6_FULL_POINT_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_INDEPENDENT_DECK_LOAD_N).toBe(10e6);
    expect(model.loads[0].node).toBe(pointB!.id);
    expect(Math.hypot(model.loads[0].fx, model.loads[0].fy)).toBeCloseTo(5e6, 5);
    expect(model.loads[0].fx).toBeCloseTo(-5e6 / Math.SQRT2, 5);
    expect(model.loads[0].fy).toBeCloseTo(-5e6 / Math.SQRT2, 5);
    expect(model.edgeTractions).toHaveLength(0);
    expect(model.supports).toHaveLength(6);
    expect(NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA).toBe(53.2e6);
  });

  it("compares the vendor 5 MN description with the independent 10 MN input-deck reconstruction", () => {
    const meshes = [
      { radial: 2, angular: 16 },
      { radial: 4, angular: 32 },
      { radial: 8, angular: 64 },
      { radial: 16, angular: 128 }
    ];
    const vendorRows = runNafemsP07Ic6Study(meshes, NAFEMS_P07_IC6_FULL_POINT_LOAD_N);
    const deckRows = runNafemsP07Ic6Study(meshes, NAFEMS_P07_IC6_INDEPENDENT_DECK_LOAD_N);
    const planeStrainMeshes = [
      { radial: 4, angular: 32 },
      { radial: 8, angular: 64 },
      { radial: 16, angular: 128 },
      { radial: 20, angular: 160 }
    ];
    const planeStrainRows = runNafemsP07Ic6Study(
      planeStrainMeshes, NAFEMS_P07_IC6_INDEPENDENT_DECK_LOAD_N, "plane-strain"
    );
    for (const [rows, loadN] of [
      [vendorRows, NAFEMS_P07_IC6_FULL_POINT_LOAD_N],
      [deckRows, NAFEMS_P07_IC6_INDEPENDENT_DECK_LOAD_N]
    ] as const) {
      expect(rows.map(row => [row.radialDivisions, row.angularDivisions])).toEqual([
        [2, 16], [4, 32], [8, 64], [16, 128]
      ]);
      for (const row of rows) {
        expect(row.nodes).toBe((row.radialDivisions + 1) * (row.angularDivisions + 1));
        expect(row.elements).toBe(row.radialDivisions * row.angularDivisions);
        expect(row.freeDofs).toBeGreaterThan(0);
        expect(row.referenceHoopStressMPa).toBe(53.2);
        expect(row.appliedPointLoadN).toBe(loadN);
        expect(row.formulation).toBe("plane-stress");
        expect(row.forceReferenceN).toBeCloseTo(loadN, 4);
        expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
        expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
        expect(row.recoveredHoopStressMagnitudeMPa).toBeGreaterThan(0);
        expect(row.relativeForceImbalance).toBeLessThan(1e-8);
        expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
        expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      }
    }
    console.info("NAFEMS_P07_IC6_Q4_VENDOR_5MN=" + JSON.stringify(vendorRows));
    console.info("NAFEMS_P07_IC6_Q4_DECK_10MN=" + JSON.stringify(deckRows));
    expect(deckRows[3].recoveredSignedSigmaYYMPa).toBeCloseTo(-53.05, 0);
    expect(deckRows[3].relativeStressErrorPercent).toBeLessThan(1);
    expect(vendorRows[3].recoveredSignedSigmaYYMPa).toBeCloseTo(deckRows[3].recoveredSignedSigmaYYMPa / 2, 0);
    expect(planeStrainRows).toHaveLength(4);
    expect(planeStrainRows[3].relativeStressErrorPercent)
      .toBeLessThan(planeStrainRows[0].relativeStressErrorPercent);
    for (const row of planeStrainRows) {
      expect(row.formulation).toBe("plane-strain");
      expect(row.appliedPointLoadN).toBe(NAFEMS_P07_IC6_INDEPENDENT_DECK_LOAD_N);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
    }
    console.info("NAFEMS_P07_IC6_Q4_PLANE_STRAIN_10MN=" + JSON.stringify(planeStrainRows));
  }, 120_000);

  it("rejects invalid radial/angular mesh sequences", () => {
    expect(() => createNafemsP07Ic6Model(0, 16)).toThrow(/1..32 radial/);
    expect(() => runNafemsP07Ic6Study([{ radial: 2, angular: 16 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Study([
      { radial: 4, angular: 32 }, { radial: 2, angular: 64 }
    ])).toThrow(/strictly increasing/);
  });
});
