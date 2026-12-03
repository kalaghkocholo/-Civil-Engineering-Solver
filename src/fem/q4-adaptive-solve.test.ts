import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import type { Q4StressErrorEstimate } from "./q4-stress-error";
import { solveQ4Adaptive, solveQ4AdaptiveRefinementStep } from "./q4-adaptive-solve";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 1 }
  ],
  materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 1 }],
  elements: [
    { id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" },
    { id: "Q2", nodes: ["B", "E", "F", "C"], material: "m" }
  ],
  loads: [{ node: "E", fx: 100, fy: 0 }, { node: "F", fx: 100, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }]
};


function structuredQ4Grid(divisions: number): PlaneStressQ4Model {
  const nodes = [];
  const nodeId = (i: number, j: number) => "G" + i + "_" + j;
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) nodes.push({ id: nodeId(i, j), x: i, y: j });
  }
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) {
    for (let i = 0; i < divisions; i++) {
      elements.push({
        id: "Q" + elements.length,
        nodes: [nodeId(i,j), nodeId(i+1,j), nodeId(i+1,j+1), nodeId(i,j+1)],
        material: "grid-mat"
      });
    }
  }
  return {
    nodes,
    elements,
    materials: [{ id: "grid-mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
    loads: Array.from({ length: divisions + 1 }, (_, j) => ({
      node: nodeId(divisions, j), fx: 1000 / (divisions + 1), fy: 0
    })),
    supports: Array.from({ length: divisions + 1 }, (_, j) => ({
      node: nodeId(0, j), ux: 0, uy: j === 0 ? 0 : null
    }))
  };
}

const estimate: Q4StressErrorEstimate = {
  estimatorId: "q4-zz-spr-residual-v2",
  evidenceStatus: "heuristic-not-certified",
  guaranteedUpperBound: false,
  omittedContributions: ["singularity-and-data-oscillation", "equilibrated-stress-reconstruction", "computable-reliability-constant"],
  elements: [
    { elementId: "Q1", errorEnergy: 10, recoveredEnergy: 20, relativeError: 0.5 },
    { elementId: "Q2", errorEnergy: 1, recoveredEnergy: 20, relativeError: 0.05 }
  ],
  elementCentroids: { Q1: { x: 0.5, y: 0.5 }, Q2: { x: 1.5, y: 0.5 } },
  totalErrorEnergy: Math.sqrt(101),
  totalRecoveredEnergy: Math.sqrt(800),
  globalRelativeError: Math.sqrt(101 / 800),
  relativeIndicatorStatus: "defined",
  recoveryMethod: "Q4-linear-polynomial-SPR",
  note: "synthetic test indicator"
};

describe("end-to-end adaptive Q4 solve step", () => {
  it("refines, transfers, enforces MPCs, solves and estimates the new mesh", () => {
    const step = solveQ4AdaptiveRefinementStep(model, estimate, 0.5);
    expect(step.plan.closure.selectedElementIds).toEqual(["Q1"]);
    expect(step.refinedModel.elements).toHaveLength(5);
    expect(step.requiresHangingNodeMpc).toBe(true);
    expect(step.transferAudit.difference.fx).toBeCloseTo(0, 10);
    expect(step.transferAudit.difference.fy).toBeCloseTo(0, 10);
    expect(step.solve.freeDofResidual).toBeLessThan(1e-8);
    expect(step.solve.dofAccounting.nodalDofs).toBe(2 * step.refinedModel.nodes.length);
    expect(step.solve.dofAccounting.independentDofs + step.solve.dofAccounting.mpcDependentDofs)
      .toBe(step.solve.dofAccounting.nodalDofs);
    expect(step.solve.dofAccounting.solverDofs + step.solve.dofAccounting.dirichletConstrainedDofs)
      .toBe(step.solve.dofAccounting.independentDofs);
    expect(step.solve.forceBalance.resultant).toBeLessThan(1e-8);
    expect(step.nextErrorEstimate.elements).toHaveLength(5);
    expect(Object.keys(step.refinementLevels)).toHaveLength(5);
    expect(step.refinementLevels["Q1/r0"]).toBe(1);
    expect(step.refinementLevels.Q2).toBe(0);
  });

  it("executes an optional critical-zone weighted marking cycle without changing equilibrium", () => {
    const step = solveQ4AdaptiveRefinementStep(model, {
      ...estimate,
      elements: [
        { elementId: "Q1", errorEnergy: 1, recoveredEnergy: 20, relativeError: 0.05 },
        { elementId: "Q2", errorEnergy: 10, recoveredEnergy: 20, relativeError: 0.5 }
      ]
    }, 0.5, {}, "plane-stress", "dense", {}, [
      { center: { x: 0.5, y: 0.5 }, innerRadius: 0, outerRadius: 0.8, multiplier: 200 }
    ]);
    expect(step.plan.marking.markingStrategy).toBe("critical-zone-weighted");
    expect(step.plan.marking.selectedElementIds).toEqual(["Q1"]);
    expect(step.solve.forceBalance.resultant).toBeLessThan(1e-8);
    expect(step.solve.freeDofResidual).toBeLessThan(1e-8);
  });

  it("preserves and re-enforces prior hanging-node constraints in a second adaptive cycle", () => {
    const first = solveQ4AdaptiveRefinementStep(model, estimate, 0.5);
    const second = solveQ4AdaptiveRefinementStep(
      first.refinedModel,
      first.nextErrorEstimate,
      0.5,
      first.refinementLevels
    );
    expect(second.solve.freeDofResidual).toBeLessThan(1e-7);
    expect(second.solve.forceBalance.resultant).toBeLessThan(1e-7);
    expect(second.transferAudit.difference.fx).toBeCloseTo(0, 8);
    expect(second.transferAudit.difference.fy).toBeCloseTo(0, 8);
    expect(second.note).toMatch(/One adaptive Q4 cycle completed/);
    const sparse = solveQ4_2DSparse(
      second.refinedModel, "plane-stress", { tolerance: 1e-10 }, second.plan.hangingNodes.constraints
    );
    for (const node of second.refinedModel.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(second.solve.displacement[node.id].ux, 7);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(second.solve.displacement[node.id].uy, 7);
    }
    expect(sparse.freeDofResidual).toBeLessThan(1e-6);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-6);
  });

  it("rejects an error estimate that marks an unknown element", () => {
    const invalid = { ...estimate, elements: [{ ...estimate.elements[0], elementId: "absent" }] };
    expect(() => solveQ4AdaptiveRefinementStep(model, invalid)).toThrow(/unknown Q4 element/);
  });
});

describe("multi-cycle adaptive Q4 solve", () => {
  it("records cycle zero and stops immediately when the indicator target is met", () => {
    const result = solveQ4Adaptive(model, { targetGlobalRelativeIndicator: 1, maxCycles: 4 });
    expect(result.cyclesCompleted).toBe(0);
    expect(result.history).toHaveLength(1);
    expect(result.history[0].cycle).toBe(0);
    expect(result.stopReason).toBe("target-indicator");
    expect(result.accuracyAssessment).toBe("heuristic-target-reached");
    expect(result.errorBoundCertified).toBe(false);
  });

  it("honors the configured DOF ceiling before changing the mesh", () => {
    const result = solveQ4Adaptive(model, {
      targetGlobalRelativeIndicator: 0,
      maxDegreesOfFreedom: 12,
      maxCycles: 4
    });
    expect(result.cyclesCompleted).toBe(0);
    expect(result.model.nodes).toHaveLength(model.nodes.length);
    expect(result.stopReason).toBe("max-dofs");
    expect(result.history[0].degreesOfFreedom).toBe(12);
    expect(result.history[0].nodalDofs).toBe(12);
    expect(result.history[0].independentDofs).toBe(12);
    expect(result.history[0].dirichletConstrainedDofs).toBe(4);
    expect(result.history[0].solverDofs).toBe(8);
  });

  it("runs repeated cycles and retains equilibrium and mesh history", () => {
    const result = solveQ4Adaptive(model, {
      targetGlobalRelativeIndicator: 0,
      maxCycles: 2,
      maxDegreesOfFreedom: 300,
      stagnationWindow: 3
    });
    expect(result.cyclesCompleted).toBeGreaterThan(0);
    expect(result.history).toHaveLength(result.cyclesCompleted + 1);
    expect(result.history.map(row => row.cycle)).toEqual(
      Array.from({ length: result.cyclesCompleted + 1 }, (_, index) => index)
    );
    expect(result.history.every(row => Number.isFinite(row.globalRelativeError))).toBe(true);
    expect(result.history.every(row => row.independentDofs + row.mpcDependentDofs === row.nodalDofs)).toBe(true);
    expect(result.history.every(row => row.solverDofs + row.dirichletConstrainedDofs === row.independentDofs)).toBe(true);
    expect(result.history.every(row => row.forceBalanceResultant < 1e-7)).toBe(true);
    expect(result.history.every(row => row.solverDiagnostics.backend === "dense")).toBe(true);
    expect(result.history.every(row => row.solverDiagnostics.method === "dense-direct")).toBe(true);
    expect(result.history.every(row => row.solverDiagnostics.iterations === null)).toBe(true);
    expect(result.stopReason).toBe("max-cycles");
    expect(result.accuracyAssessment).toBe("stopped-before-heuristic-target");
    expect(result.errorBoundCertified).toBe(false);
  });

  it("requires four solved adaptive meshes and stable engineering responses when explicitly enabled", () => {
    const result = solveQ4Adaptive(model, {
      // Deliberately permissive: this test isolates the four-level response-stability gate,
      // not whether the heuristic indicator happens to fall below an arbitrary value of 1.
      targetGlobalRelativeIndicator: 1e12,
      requireResponseStability: true,
      targetResponseChange: 0.99,
      maxCycles: 3,
      maxDegreesOfFreedom: 2000,
      markingFraction: 0.5,
      solverBackend: "sparse",
      sparseSolverOptions: { tolerance: 1e-8 },
      stagnationWindow: 10
    });
    expect(result.history).toHaveLength(4);
    expect(result.responseStability.status).toBe("stable");
    expect(result.responseStability.cycles).toEqual([0, 1, 2, 3]);
    expect(result.responseStability.maximumDisplacementRelativeChanges).toHaveLength(3);
    expect(result.responseStability.supportReactionMagnitudeRelativeChanges).toHaveLength(3);
    expect(result.stopReason).toBe("target-indicator");
    expect(result.responseStability.note).toMatch(/not a Richardson\/GCI estimate/);
  });

  it("validates user stopping options", () => {
    expect(() => solveQ4Adaptive(model, { maxCycles: -1 })).toThrow(/maxCycles/);
    expect(() => solveQ4Adaptive(model, { maxDegreesOfFreedom: 11 })).toThrow(/maximum DOFs/);
    expect(() => solveQ4Adaptive(model, { maxDegreesOfFreedom: 10 })).toThrow(/Initial Q4 mesh already exceeds/);
    expect(() => solveQ4Adaptive(model, { stagnationWindow: 0 })).toThrow(/stagnation window/);
    expect(() => solveQ4Adaptive(model, { targetResponseChange: 1 })).toThrow(/target response change/);
    expect(() => solveQ4Adaptive(model, { solverBackend: "gpu" as never })).toThrow(/backend must be dense or sparse/);
  });

  it("runs a sparse MPC-constrained adaptive cycle above the dense 300-DOF limit", () => {
    const largeModel = structuredQ4Grid(12);
    expect(largeModel.nodes.length * 2).toBe(338);
    expect(() => solveQ4Adaptive(largeModel, { maxCycles: 0 })).toThrow(/Initial Q4 mesh already exceeds/);
    expect(() => solveQ4Adaptive(largeModel, {
      solverBackend: "dense", maxDegreesOfFreedom: 1000
    })).toThrow(/selected dense solver hard limit of 300/);
    const result = solveQ4Adaptive(largeModel, {
      solverBackend: "sparse",
      maxCycles: 2,
      maxDegreesOfFreedom: 2000,
      targetGlobalRelativeIndicator: 0,
      minRelativeIndicatorReduction: 0,
      stagnationWindow: 3,
      sparseSolverOptions: { tolerance: 1e-8 }
    });
    expect(result.solverBackend).toBe("sparse");
    expect(result.cyclesCompleted).toBe(2);
    expect(result.history).toHaveLength(3);
    expect(result.history[1].degreesOfFreedom).toBeGreaterThan(300);
    expect(result.history.every(row => row.solverDiagnostics.backend === "sparse")).toBe(true);
    expect(result.history.every(row => row.independentDofs + row.mpcDependentDofs === row.nodalDofs)).toBe(true);
    expect(result.history.every(row => row.solverDofs + row.dirichletConstrainedDofs === row.independentDofs)).toBe(true);
    expect(result.history.every(row => row.solverDiagnostics.method === "incomplete-cholesky-zero-fill-pcg")).toBe(true);
    expect(result.history.every(row => (row.solverDiagnostics.iterations ?? 0) > 0)).toBe(true);
    expect(result.history.every(row => (row.solverDiagnostics.relativeResidual ?? 1) <= 1e-8)).toBe(true);
    expect(result.history[2].degreesOfFreedom).toBeGreaterThan(result.history[1].degreesOfFreedom);
    expect(result.history.slice(1).every(row => row.forceBalanceResultant < 1e-3)).toBe(true);
    expect(result.history.slice(1).every(row => Number.isFinite(row.freeDofResidual))).toBe(true);
    expect(result.stopReason).toBe("max-cycles");
  });
});
