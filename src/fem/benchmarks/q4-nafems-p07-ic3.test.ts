import { describe, expect, it } from "vitest";
import { solveQ4_2D } from "../plane-stress-q4";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import {
  createNafemsP07Ic3Model,
  runNafemsP07Ic3Study,
  NAFEMS_P07_IC3_EDGE_SHEAR_PA,
  NAFEMS_P07_IC3_REFERENCE_SHEAR_PA
} from "./q4-nafems-p07-ic3";

describe("NAFEMS P07 IC3 tapered membrane edge-shear Q4 benchmark", () => {
  it("uses the tapered geometry, fully fixed left edge and uniform negative-Y edge shear", () => {
    const model = createNafemsP07Ic3Model(4);
    expect(model.nodes).toHaveLength(25);
    expect(model.elements).toHaveLength(16);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic3-steel", E: 210e9, nu: 0.3, thickness: 0.1
    });
    const leftNodes = model.nodes.filter(node => node.x === 0);
    expect(leftNodes).toHaveLength(5);
    expect(model.supports).toHaveLength(leftNodes.length);
    for (const node of leftNodes) {
      expect(model.supports.find(support => support.node === node.id)).toEqual({
        node: node.id, ux: 0, uy: 0
      });
    }
    expect(model.edgeTractions).toHaveLength(4);
    expect(model.edgeTractions!.every(load =>
      load.edge === 1 && load.tx === 0 && load.ty === -NAFEMS_P07_IC3_EDGE_SHEAR_PA
    )).toBe(true);
    const lineResultant = model.edgeTractions!.reduce((sum, load) => {
      const element = model.elements.find(item => item.id === load.element)!;
      const a = model.nodes.find(node => node.id === element.nodes[1])!;
      const b = model.nodes.find(node => node.id === element.nodes[2])!;
      return sum + Math.hypot(load.tx, load.ty) * Math.hypot(b.x - a.x, b.y - a.y) * 0.1;
    }, 0);
    expect(lineResultant).toBeCloseTo(20e6, 6);
    expect(NAFEMS_P07_IC3_REFERENCE_SHEAR_PA).toBe(26.9e6);
  });

  it("cross-checks dense and sparse global assembly on the same 2x2 IC3 model", () => {
    const model = createNafemsP07Ic3Model(2);
    const dense = solveQ4_2D(model, "plane-stress");
    const sparse = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct",
      ordering: "rcm"
    });
    for (const node of model.nodes) {
      const denseU = dense.displacement[node.id];
      const sparseU = sparse.displacement[node.id];
      expect(sparseU.ux).toBeCloseTo(denseU.ux, 9);
      expect(sparseU.uy).toBeCloseTo(denseU.uy, 9);
      const denseR = dense.reactions[node.id];
      const sparseR = sparse.reactions[node.id];
      expect(sparseR.rx).toBeCloseTo(denseR.rx, 6);
      expect(sparseR.ry).toBeCloseTo(denseR.ry, 6);
    }
    expect(dense.freeDofResidual).toBeLessThan(1e-7);
    expect(sparse.freeDofResidual).toBeLessThan(1e-7);
    expect(dense.forceBalance.resultant).toBeLessThan(1e-6);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-6);
    expect(Math.abs(dense.momentBalance.residual)).toBeLessThan(1e-5);
    expect(Math.abs(sparse.momentBalance.residual)).toBeLessThan(1e-5);
  });

  it("reports point shear, mesh response and global equilibrium over five refinements", () => {
    const rows = runNafemsP07Ic3Study([2, 4, 8, 16, 32, 64]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16, 32, 64]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.divisions + 1) ** 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceShearMPa).toBe(26.9);
      expect(Number.isFinite(row.recoveredSignedShearMPa)).toBe(true);
      expect(Number.isFinite(row.recoveredShearMagnitudeMPa)).toBe(true);
      expect(row.recoveredShearMagnitudeMPa).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.forceReferenceN).toBeCloseTo(20e6, 4);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-3);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(row.stressRecoveryMethod).toBe("benchmark-unpartitioned-arithmetic-average-of-Q4-extrapolated-element-contributions");
      expect(row.stressRecoveryRegionCount).toBeGreaterThanOrEqual(1);
      expect(row.stressRecoveryContributionCount).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(row.stressRecoveryShearSpreadMPa)).toBe(true);
      expect(row.stressRecoveryShearSpreadMPa).toBeGreaterThanOrEqual(0);
      expect(["within-1-percent", "within-5-percent", "outside-5-percent"]).toContain(row.comparisonBand);
    }
    for (const row of rows) {
      expect(row.directPointEvaluationMethod).toBe("Q4-isoparametric-physical-point-two-sided");
      expect(row.directPointShearContributionsMPa).toHaveLength(2);
      expect(row.directPointShearContributionsMPa.map(item => item.localNodeIndex).sort()).toEqual([0, 3]);
      expect(row.directPointShearContributionsMPa.every(item =>
        Number.isFinite(item.txyMPa) && Math.abs(item.xi) === 1 && Math.abs(item.eta) === 1
      )).toBe(true);
      expect(Number.isFinite(row.directPointRecoveredSignedShearMPa)).toBe(true);
      expect(Number.isFinite(row.directPointShearSpreadMPa)).toBe(true);
    }
    expect(rows[4].relativeStressErrorPercent).toBeLessThan(rows[0].relativeStressErrorPercent);
    expect(rows[5].relativeStressErrorPercent).toBeLessThan(rows[4].relativeStressErrorPercent);
    console.info("NAFEMS_P07_IC3_Q4_MESH_STUDY=" + JSON.stringify(rows));
  }, 120_000);

  it("compares EAS5 and Pian-Sumihara formulations at matched mesh levels", () => {
    for (const formulation of ["eas5", "pian-sumihara"] as const) {
      const rows = runNafemsP07Ic3Study([16, 32, 64], formulation);
      expect(rows.map(row => row.elementFormulation)).toEqual([formulation, formulation, formulation]);
      for (const row of rows) {
        expect(Number.isFinite(row.recoveredShearMagnitudeMPa)).toBe(true);
        expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
        expect(row.directPointEvaluationMethod).toBe("not-available-for-enhanced-formulation");
        expect(row.directPointShearContributionsMPa).toEqual([]);
        expect(row.directPointRecoveredSignedShearMPa).toBeNull();
        expect(row.directPointShearSpreadMPa).toBeNull();
        expect(row.relativeForceImbalance).toBeLessThan(1e-8);
        expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-3);
        expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      }
      expect(rows[2].relativeStressErrorPercent).toBeLessThan(rows[1].relativeStressErrorPercent);
      console.info(`NAFEMS_P07_IC3_${formulation.toUpperCase()}_MESH_STUDY=` + JSON.stringify(rows));
    }
  }, 120_000);

  it("rejects invalid and non-increasing mesh sequences", () => {
    expect(() => createNafemsP07Ic3Model(3)).toThrow(/even integer/);
    expect(() => runNafemsP07Ic3Study([2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic3Study([4, 2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic3Study([2, 2])).toThrow(/strictly increasing/);
  });
});
