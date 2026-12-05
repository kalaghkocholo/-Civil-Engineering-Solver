import { describe, expect, it } from "vitest";
import { runQ4SparseSolverComparison } from "./q4-sparse-solver-comparison";
import { generateStructuredQ4Rectangle } from "../mesh-generator";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

describe("Q4 sparse PCG versus direct Cholesky benchmark", () => {
  it("compares IC(0)-PCG and sparse Cholesky on matching SPD fixtures", () => {
    const rows = runQ4SparseSolverComparison([8, 10], { repetitions: 1 });
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.totalDofs).toBe(row.nodes * 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.pcg.preconditioner).toBe("incomplete-cholesky-zero-fill-pcg");
      expect(row.sparseDirect.preconditioner).toBe("sparse-direct-cholesky");
      expect(row.pcg.iterations).toBeGreaterThan(0);
      expect(row.sparseDirect.iterations).toBe(0);
      expect(row.pcg.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.sparseDirect.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.pcg.freeDofResidual).toBeLessThan(1e-3);
      expect(row.sparseDirect.freeDofResidual).toBeLessThan(1e-3);
      expect(row.pcg.forceBalance).toBeLessThan(1e-3);
      expect(row.sparseDirect.forceBalance).toBeLessThan(1e-3);
      expect(row.pcg.normalizedForceBalance).toBeLessThanOrEqual(1e-8);
      expect(row.sparseDirect.normalizedForceBalance).toBeLessThanOrEqual(1e-8);
      expect(row.pcg.momentBalance).toBeLessThan(1e-3);
      expect(row.sparseDirect.momentBalance).toBeLessThan(1e-3);
      expect(row.pcg.normalizedMomentBalance).toBeLessThanOrEqual(1e-8);
      expect(row.sparseDirect.normalizedMomentBalance).toBeLessThanOrEqual(1e-8);
      expect(row.pcg.factorNonzeros).toBeNull();
      expect(row.sparseDirect.factorNonzeros).toBeGreaterThan(0);
      expect(row.sparseDirect.fillInNonzeros).toBeGreaterThanOrEqual(0);
      expect(row.qoiRelativeDifference).toBeLessThanOrEqual(1e-6);
      expect(row.maximumDisplacementDifference).toBeLessThan(1e-8);
      expect(row.maximumReactionDifference).toBeLessThan(1e-3);
      expect(row.pcg.timingSamples).toBe(1);
      expect(row.sparseDirect.timingSamples).toBe(1);
    }
  }, 90_000);

  it("measures PCG tolerance sensitivity against sparse-direct on one fixed Q4 model", () => {
    const material = { id: "tolerance-material", E: 200e9, nu: 0.3, thickness: 0.01 };
    const mesh = generateStructuredQ4Rectangle({
      width: 2, height: 1, divisionsX: 8, divisionsY: 4, materialId: material.id
    });
    const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));
    const supports = mesh.nodes.filter(node => node.x === 0)
      .map(node => ({ node: node.id, ux: 0, uy: 0 }));
    const rightEdgeElements = mesh.elements.filter(element =>
      nodeById.get(element.nodes[1])?.x === 2 && nodeById.get(element.nodes[2])?.x === 2
    );
    const model = {
      ...mesh,
      materials: [material],
      loads: [],
      supports,
      edgeTractions: rightEdgeElements.map(element => ({
        id: "right-" + element.id, element: element.id, edge: 1 as const, tx: 1e6, ty: 0
      })),
      bodyForces: []
    };
    const reference = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    });
    const tolerances = [1e-5, 1e-7, 1e-9];
    const rows = tolerances.map(tolerance => {
      const solved = solveQ4_2DSparse(model, "plane-stress", {
        linearSolver: "pcg", preconditioner: "ichol0", tolerance, maxIterations: 50_000
      });
      let maximumDisplacementDifference = 0;
      for (const node of model.nodes) {
        maximumDisplacementDifference = Math.max(maximumDisplacementDifference,
          Math.abs(solved.displacement[node.id].ux - reference.displacement[node.id].ux),
          Math.abs(solved.displacement[node.id].uy - reference.displacement[node.id].uy));
      }
      return {
        requestedTolerance: tolerance,
        iterations: solved.solver.iterations,
        achievedResidual: solved.solver.relativeResidual,
        relativeMaximumDisplacementDifference: maximumDisplacementDifference
          / Math.max(reference.maxDisplacement, 1e-30),
        relativeTipDisplacementDifference: Math.abs(
          solved.displacement[mesh.nodes.find(node => node.x === 2 && node.y === 0.5)!.id].ux
          - reference.displacement[mesh.nodes.find(node => node.x === 2 && node.y === 0.5)!.id].ux
        ) / Math.max(Math.abs(reference.maxDisplacement), 1e-30)
      };
    });
    for (const row of rows) {
      expect(row.iterations).toBeGreaterThan(0);
      expect(row.achievedResidual).toBeLessThanOrEqual(row.requestedTolerance);
      expect(Number.isFinite(row.relativeMaximumDisplacementDifference)).toBe(true);
      expect(Number.isFinite(row.relativeTipDisplacementDifference)).toBe(true);
    }
    expect(rows[2].achievedResidual).toBeLessThan(rows[0].achievedResidual);
    expect(rows[2].relativeMaximumDisplacementDifference)
      .toBeLessThanOrEqual(rows[0].relativeMaximumDisplacementDifference + 1e-12);
    console.info("Q4_PCG_TOLERANCE_SENSITIVITY=" + JSON.stringify(rows));
  });

  it("rejects invalid benchmark configurations", () => {
    expect(() => runQ4SparseSolverComparison([])).toThrow(/unique even integer/);
    expect(() => runQ4SparseSolverComparison([8, 8])).toThrow(/unique even integer/);
    expect(() => runQ4SparseSolverComparison([7])).toThrow(/unique even integer/);
    expect(() => runQ4SparseSolverComparison([8], { repetitions: 0 })).toThrow(/repetitions must be an integer/);
  });
});
