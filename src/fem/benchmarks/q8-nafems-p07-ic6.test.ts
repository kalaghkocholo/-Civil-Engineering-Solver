import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic6Q8Model,
  runNafemsP07Ic6Q8Study,
  NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N,
  NAFEMS_P07_IC6_Q8_INDEPENDENT_DECK_LOAD_N,
  NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N,
  NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA
} from "./q8-nafems-p07-ic6";

describe("NAFEMS P07 IC6 circular membrane point-load Q8 cross-check", () => {
  it("uses the quarter-annulus and point B=(0,11) on the outer radial edge", () => {
    const model = createNafemsP07Ic6Q8Model(2, 32);
    expect(model.nodes).toHaveLength(3 * 2 * 32 + 2 * 2 + 2 * 32 + 1);
    expect(model.elements).toHaveLength(64);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic6-q8-steel", E: 210e9, nu: 0.3, thickness: 1
    });
    expect(model.loads).toHaveLength(1);
    const pointB = model.nodes.find(node =>
      Math.abs(node.x) < 1e-8
      && Math.abs(node.y - 11) < 1e-8
    );
    expect(pointB).toBeDefined();
    expect(model.loads[0].node).toBe(pointB!.id);
    expect(Math.hypot(model.loads[0].fx, model.loads[0].fy)).toBeCloseTo(5e6, 5);
    expect(model.loads[0].fx).toBe(0);
    expect(model.loads[0].fy).toBeCloseTo(-5e6, 5);
    expect(NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N).toBe(5e6);
    expect(NAFEMS_P07_IC6_Q8_INDEPENDENT_DECK_LOAD_N).toBe(10e6);
    expect(model.supports).toHaveLength(10);
    expect(NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA).toBe(53.2e6);
  });

  it("compares the vendor 5 MN description with the independent 10 MN input-deck reconstruction", () => {
    const meshes = [
      { radial: 1, angular: 16 },
      { radial: 2, angular: 32 },
      { radial: 4, angular: 64 },
      { radial: 8, angular: 64 }
    ];
    const vendorRows = runNafemsP07Ic6Q8Study(meshes, NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N);
    const deckRows = runNafemsP07Ic6Q8Study(meshes, NAFEMS_P07_IC6_Q8_INDEPENDENT_DECK_LOAD_N);
    const planeStrainRows = runNafemsP07Ic6Q8Study(
      meshes, NAFEMS_P07_IC6_Q8_INDEPENDENT_DECK_LOAD_N, "plane-strain"
    );
    for (const [rows, loadN] of [
      [vendorRows, NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N],
      [deckRows, NAFEMS_P07_IC6_Q8_INDEPENDENT_DECK_LOAD_N]
    ] as const) {
      for (const row of rows) {
        expect(row.elements).toBe(row.radialDivisions * row.angularDivisions);
        expect(row.solverDofs).toBeGreaterThan(0);
        expect(row.referenceHoopStressMPa).toBe(53.2);
        expect(row.appliedPointLoadN).toBe(loadN);
        expect(row.formulation).toBe("plane-stress");
        expect(row.forceReferenceN).toBeCloseTo(loadN, 4);
        expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
        expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
        expect(row.relativeForceImbalance).toBeLessThan(1e-8);
        expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-2);
        expect(row.reducedSystemResidual).toBeLessThan(1e-8);
        expect(Number.isFinite(row.freeDofResidual)).toBe(true);
        expect(row.meshJacobianStatus).toBe("valid");
      }
    }
    console.info("NAFEMS_P07_IC6_Q8_VENDOR_5MN=" + JSON.stringify(vendorRows));
    console.info("NAFEMS_P07_IC6_Q8_DECK_10MN=" + JSON.stringify(deckRows));
    expect(deckRows[2].recoveredSignedSigmaYYMPa).toBeCloseTo(-53.2, 0);
    expect(deckRows[2].relativeStressErrorPercent).toBeLessThan(1);
    // 8x64 Q8 is a near-DOF-matched comparison against the 16x128 Q4 case.
    expect(deckRows[3].solverDofs).toBeGreaterThan(3000);
    expect(deckRows[3].solverDofs).toBeLessThanOrEqual(4000);
    expect(vendorRows[3].recoveredSignedSigmaYYMPa).toBeCloseTo(-53.2, 0);
    expect(vendorRows[3].relativeStressErrorPercent).toBeLessThan(1);
    expect(deckRows[3].recoveredSignedSigmaYYMPa).toBeCloseTo(2 * vendorRows[3].recoveredSignedSigmaYYMPa, 0);
    expect(deckRows[3].relativeStressErrorPercent).toBeGreaterThan(90);
    expect(vendorRows[2].recoveredSignedSigmaYYMPa).toBeCloseTo(deckRows[2].recoveredSignedSigmaYYMPa / 2, 0);
    expect(planeStrainRows).toHaveLength(4);
    for (const row of planeStrainRows) {
      expect(row.formulation).toBe("plane-strain");
      expect(row.appliedPointLoadN).toBe(NAFEMS_P07_IC6_Q8_INDEPENDENT_DECK_LOAD_N);
      expect(Number.isFinite(row.recoveredSignedSigmaYYMPa)).toBe(true);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(row.meshJacobianStatus).toBe("valid");
    }
    console.info("NAFEMS_P07_IC6_Q8_PLANE_STRAIN_10MN=" + JSON.stringify(planeStrainRows));
  }, 120_000);

  it("rejects unsupported Q8 mesh sequences", () => {
    expect(() => createNafemsP07Ic6Q8Model(0, 16)).toThrow(/1..8 radial/);
    expect(() => runNafemsP07Ic6Q8Study([{ radial: 1, angular: 16 }])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Q8Study([
      { radial: 2, angular: 32 }, { radial: 1, angular: 64 }
    ])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic6Q8Study([
      { radial: 2, angular: 32 }, { radial: 4, angular: 16 }
    ])).toThrow(/strictly increasing/);
  });
});
