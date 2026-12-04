import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic3Q8Model,
  runNafemsP07Ic3Q8Study,
  NAFEMS_P07_IC3_Q8_EDGE_SHEAR_PA,
  NAFEMS_P07_IC3_Q8_REFERENCE_SHEAR_PA
} from "./q8-nafems-p07-ic3";

describe("NAFEMS P07 IC3 Q8 tapered membrane edge-shear verification", () => {
  it("creates a Q8 trapezoid with compatible shared midsides and prescribed edge shear", () => {
    const model = createNafemsP07Ic3Q8Model(4);
    expect(model.nodes.length).toBe(3 * 4 ** 2 + 4 * 4 + 1);
    expect(model.elements).toHaveLength(16);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic3-q8-steel", E: 210e9, nu: 0.3, thickness: 0.1
    });
    const leftNodes = model.nodes.filter(node => Math.abs(node.x) <= 1e-12);
    expect(model.supports).toHaveLength(leftNodes.length);
    expect(model.supports.every(support => support.ux === 0 && support.uy === 0)).toBe(true);
    expect(model.edgeTractions).toHaveLength(4);
    expect(model.edgeTractions!.every(load =>
      load.edge === 1 && load.tx === 0 && load.ty === -NAFEMS_P07_IC3_Q8_EDGE_SHEAR_PA
    )).toBe(true);
    const lineResultant = model.edgeTractions!.reduce((sum, load) => {
      const element = model.elements.find(item => item.id === load.element)!;
      const a = model.nodes.find(node => node.id === element.nodes[1])!;
      const b = model.nodes.find(node => node.id === element.nodes[2])!;
      return sum + Math.hypot(load.tx, load.ty) * Math.hypot(b.x - a.x, b.y - a.y) * 0.1;
    }, 0);
    expect(lineResultant).toBeCloseTo(20e6, 5);
    expect(NAFEMS_P07_IC3_Q8_REFERENCE_SHEAR_PA).toBe(26.9e6);
  });

  it("compares Q8 mesh convergence against the same P07 IC3 point-stress target", () => {
    const rows = runNafemsP07Ic3Q8Study([2, 4, 8, 16]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16]);
    for (const row of rows) {
      expect(row.nodes).toBe(3 * row.divisions ** 2 + 4 * row.divisions + 1);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.solverDofs).toBeGreaterThan(0);
      expect(Number.isFinite(row.tipDisplacementXM)).toBe(true);
      expect(Number.isFinite(row.tipDisplacementYM)).toBe(true);
      expect(row.tipDisplacementMagnitudeM).toBeGreaterThan(0);
      expect(row.maxDisplacementM).toBeGreaterThan(0);
      expect(row.referenceShearMPa).toBe(26.9);
      expect(Number.isFinite(row.recoveredSignedShearMPa)).toBe(true);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(Number.isFinite(row.contributionShearSpreadMPa)).toBe(true);
      expect(row.forceReferenceN).toBeCloseTo(20e6, 4);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-3);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(Number.isFinite(row.freeDofResidual)).toBe(true);
      expect(row.meshJacobianStatus).toBe("valid");
      expect(row.stressEvaluationMethod).toBe("Q8-isoparametric-physical-point-evaluation-two-sided-average");
    }
    expect(rows[3].relativeStressErrorPercent).toBeLessThan(rows[0].relativeStressErrorPercent);
    console.info("NAFEMS_P07_IC3_Q8_MESH_STUDY=" + JSON.stringify(rows));
  }, 120_000);

  it("rejects unsupported mesh levels", () => {
    expect(() => createNafemsP07Ic3Q8Model(3)).toThrow(/even integer/);
    expect(() => runNafemsP07Ic3Q8Study([2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic3Q8Study([2, 18])).toThrow(/strictly increasing/);
  });
});
