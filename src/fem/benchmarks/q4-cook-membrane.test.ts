import { describe, expect, it } from "vitest";
import { createCookMembraneModel, runQ4CookMembraneStudy } from "./q4-cook-membrane";
import { solveQ4_2D } from "../plane-stress-q4";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

describe("Cook membrane Q4 shear-locking benchmark", () => {
  it("reproduces the published standard-Q4 tip-displacement convergence trend", () => {
    const results = runQ4CookMembraneStudy([2, 4, 8, 16]);
    expect(results.map(row => row.divisions)).toEqual([2, 4, 8, 16]);
    const publishedStandardQ4 = [11.80, 18.29, 22.08, 23.43];
    results.forEach((row, index) => {
      expect(row.tipUy).toBeGreaterThan(0);
      expect(Number.isFinite(row.upperRightUy)).toBe(true);
      expect(row.probeNodeId).toBe("N" + row.divisions + "_" + (row.divisions / 2));
      expect(Math.abs(row.tipUy - publishedStandardQ4[index])).toBeLessThan(1.0);
      expect(Number.isFinite(row.relativeErrorToReference)).toBe(true);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
      expect(row.freeDofs).toBe(row.totalDofs - 2 * (row.divisions + 1));
    });
    expect(results[0].tipUy).toBeLessThan(results[1].tipUy);
    expect(results[1].tipUy).toBeLessThan(results[2].tipUy);
    expect(results[2].tipUy).toBeLessThan(results[3].tipUy);
    expect(results[3].relativeErrorToReference).toBeLessThan(0.025);
  }, 30_000);

  it("cross-checks dense, PCG, natural and RCM solvers on the same distorted Cook meshes", () => {
    for (const divisions of [8, 16]) {
      const { model, tipNodeId } = createCookMembraneModel(divisions);
      const dense = divisions === 8 ? solveQ4_2D(model, "plane-stress") : null;
      const pcg = solveQ4_2DSparse(model, "plane-stress", {
        linearSolver: "pcg", preconditioner: "ichol0", tolerance: 1e-11, maxIterations: 50000
      });
      const natural = solveQ4_2DSparse(model, "plane-stress", {
        linearSolver: "sparse-direct", ordering: "natural"
      });
      const rcm = solveQ4_2DSparse(model, "plane-stress", {
        linearSolver: "sparse-direct", ordering: "rcm"
      });
      const reference = dense ?? pcg;
      const backends = dense ? [pcg, natural, rcm] : [natural, rcm];
      for (const backend of backends) {
        expect(backend.displacement[tipNodeId].uy).toBeCloseTo(reference.displacement[tipNodeId].uy, 8);
        expect(backend.solver.relativeResidual).toBeLessThanOrEqual(1e-8);
        for (const node of model.nodes) {
          expect(backend.displacement[node.id].ux).toBeCloseTo(reference.displacement[node.id].ux, 8);
          expect(backend.displacement[node.id].uy).toBeCloseTo(reference.displacement[node.id].uy, 8);
        }
      }
    }
  }, 30_000);
  it("integrates the Pian-Sumihara Q4 and improves the Cook midpoint quantity of interest", () => {
    const { model, midEdgeNodeId } = createCookMembraneModel(8);
    const standard = solveQ4_2D(model, "plane-stress");
    const assumedStress = solveQ4_2D(model, "plane-stress", [], { elementFormulation: "pian-sumihara" });
    expect(standard.elementFormulation).toBe("standard");
    expect(assumedStress.elementFormulation).toBe("pian-sumihara");
    const standardUy = standard.displacement[midEdgeNodeId].uy;
    const assumedStressUy = assumedStress.displacement[midEdgeNodeId].uy;
    const standardError = Math.abs(standardUy - 23.9642) / 23.9642;
    const assumedStressError = Math.abs(assumedStressUy - 23.9642) / 23.9642;
    expect(assumedStressUy).toBeGreaterThan(standardUy);
    expect(assumedStressError).toBeLessThan(standardError);
    expect(assumedStressError).toBeLessThan(0.03);
    expect(assumedStress.freeDofResidual).toBeLessThan(1e-6);
    expect(assumedStress.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(assumedStress.momentBalance.residual)).toBeLessThan(1e-8);
    expect(Object.keys(assumedStress.elements)).toHaveLength(model.elements.length);
    for (const state of Object.values(assumedStress.elements)) {
      expect(state.integrationPoints).toHaveLength(4);
      for (const point of state.integrationPoints) {
        expect(Number.isFinite(point.stress.sx)).toBe(true);
        expect(Number.isFinite(point.strain.gammaXY)).toBe(true);
      }
    }
  }, 30_000);
  it("supports Pian-Sumihara in sparse-direct and improves the 16x16 Cook midpoint", () => {
    const { model, midEdgeNodeId } = createCookMembraneModel(16);
    const standard = solveQ4_2DSparse(model, "plane-stress", { linearSolver: "sparse-direct", ordering: "rcm" });
    const assumedStress = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm", elementFormulation: "pian-sumihara"
    });
    expect(standard.elementFormulation).toBe("standard");
    expect(assumedStress.elementFormulation).toBe("pian-sumihara");
    const reference = 23.9642;
    const standardError = Math.abs(standard.displacement[midEdgeNodeId].uy - reference) / reference;
    const assumedStressError = Math.abs(assumedStress.displacement[midEdgeNodeId].uy - reference) / reference;
    expect(assumedStressError).toBeLessThan(standardError);
    expect(assumedStressError).toBeLessThan(0.02);
    expect(assumedStress.solver.relativeResidual).toBeLessThanOrEqual(1e-8);
    expect(assumedStress.freeDofResidual).toBeLessThan(1e-6);
    expect(assumedStress.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(assumedStress.momentBalance.residual)).toBeLessThan(1e-8);
  }, 30_000);
  it("builds the skew trapezoidal geometry and rejects invalid mesh levels", () => {
    const { model, tipNodeId, midEdgeNodeId } = createCookMembraneModel(4);
    const byId = new Map(model.nodes.map(node => [node.id, node]));
    expect(byId.get("N0_0")).toMatchObject({ x: 0, y: 0 });
    expect(byId.get("N4_0")).toMatchObject({ x: 48, y: 44 });
    expect(byId.get("N4_4")).toMatchObject({ x: 48, y: 60 });
    expect(byId.get("N0_4")).toMatchObject({ x: 0, y: 44 });
    expect(tipNodeId).toBe("N4_4");
    expect(midEdgeNodeId).toBe("N4_2");
    expect(() => createCookMembraneModel(0)).toThrow(/even integer/);
    expect(() => createCookMembraneModel(31)).toThrow(/even integer/);
  });
});
