import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel, PlaneStressQ4Model } from "../domain/model";
import { chooseLinearSolverBackend, Q4ResourceLimitError, solveCSTWithManagedSolver, solveQ4WithManagedSolver, solveQ4WithManagedSolverAsync } from "./solver-manager";
import { CSTResourceLimitError } from "./cst-resource-budget";

const material = { id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 };

function q4Patch(divisions: number): PlaneStressQ4Model {
  const nodes: PlaneStressQ4Model["nodes"] = [];
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j <= divisions; j++) for (let i = 0; i <= divisions; i++) {
    nodes.push({ id: `N${i}_${j}`, x: i / divisions, y: j / divisions });
  }
  const id = (i: number, j: number) => `N${i}_${j}`;
  for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
    elements.push({ id: `Q${elements.length + 1}`, nodes: [id(i,j), id(i+1,j), id(i+1,j+1), id(i,j+1)], material: "mat" });
  }
  const affine = (x: number, y: number) => ({ ux: 1e-4 * x + 5e-5 * y, uy: -1e-4 * y + 5e-5 * x });
  return {
    nodes, elements, materials: [material], loads: [],
    supports: nodes.filter(node => node.x === 0 || node.x === 1 || node.y === 0 || node.y === 1)
      .map(node => ({ node: node.id, ...affine(node.x, node.y) }))
  };
}

function cstPatch(): PlaneStressCSTModel {
  return {
    nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }],
    elements: [
      { id: "T1", nodes: ["A", "B", "C"], material: "mat" },
      { id: "T2", nodes: ["A", "C", "D"], material: "mat" }
    ],
    materials: [material], loads: [],
    supports: [
      { node: "A", ux: 0, uy: 0 }, { node: "B", ux: 1e-4, uy: 0 },
      { node: "C", ux: 1e-4, uy: -1e-4 }, { node: "D", ux: 0, uy: -1e-4 }
    ]
  };
}

describe("linear FEM solver manager", () => {
  it("selects dense direct for small systems and sparse above the configured threshold", () => {
    expect(chooseLinearSolverBackend(300)).toMatchObject({ selectedBackend: "dense", denseThreshold: 300 });
    expect(chooseLinearSolverBackend(302)).toMatchObject({ selectedBackend: "sparse", denseThreshold: 300 });
    expect(chooseLinearSolverBackend(120, "auto", 100)).toMatchObject({ selectedBackend: "sparse", denseThreshold: 100 });
  });
  it("preserves explicit backend requests and explains the decision", () => {
    expect(chooseLinearSolverBackend(20, "sparse").reason).toMatch(/explicitly requested/);
    expect(chooseLinearSolverBackend(400, "dense").selectedBackend).toBe("dense");
  });
  it("fails early when an explicitly selected backend exceeds its DOF capacity", () => {
    const small = q4Patch(2);
    expect(() => solveQ4WithManagedSolver(small, "plane-stress", { backend: "dense", denseThreshold: 300 }))
      .not.toThrow();
    const tooLargeForDense = q4Patch(12);
    expect(() => solveQ4WithManagedSolver(tooLargeForDense, "plane-stress", { backend: "dense" }))
      .toThrow(/Dense Q4 solver limit exceeded: maximum 300 DOFs/);
    const oversized = {
      ...small,
      nodes: Array.from({ length: 5001 }, (_, index) => ({ id: `X${index}`, x: index, y: 0 }))
    };
    expect(() => solveQ4WithManagedSolver(oversized, "plane-stress", { backend: "sparse" }))
      .toThrow(/Sparse Q4 solver limit exceeded: maximum 10000 DOFs/);
  });

  it("rejects invalid DOF counts, backend names and thresholds", () => {
    expect(() => chooseLinearSolverBackend(0)).toThrow(/positive integer/);
    expect(() => chooseLinearSolverBackend(4, "invalid" as never)).toThrow(/backend/);
    expect(() => chooseLinearSolverBackend(4, "auto", 301)).toThrow(/dense threshold/);
  });
  it("automatically solves a small Q4 patch with dense direct and reports policy", () => {
    const result = solveQ4WithManagedSolver(q4Patch(2));
    expect(result.solverSelection).toMatchObject({ requestedBackend: "auto", selectedBackend: "dense", dofCount: 18 });
    expect(result.displacement.N1_1.ux).toBeCloseTo(7.5e-5, 12);
    expect(result.forceBalance.resultant).toBeLessThan(1e-4);
  });
  it("attaches algorithm-specific resource estimates to every managed Q4 solve", () => {
    const dense = solveQ4WithManagedSolver(q4Patch(2));
    expect(dense.solverSelection.resourceBudget).toMatchObject({
      algorithm: "dense-direct", status: "within-budget", dofWithinLimit: true, memoryWithinLimit: true
    });
    const sparse = solveQ4WithManagedSolver(q4Patch(12));
    expect(sparse.solverSelection.resourceBudget).toMatchObject({
      algorithm: "sparse-pcg", status: "within-budget", dofWithinLimit: true, memoryWithinLimit: true
    });
    expect(sparse.solverSelection.resourceBudget!.estimatedWorkingSetBytes).toBeGreaterThan(0);
  });

  it("rejects Q4 solves before assembly when the configured memory budget is insufficient", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(12), "plane-stress", { q4MaxMemoryBytes: 1024 }))
      .toThrow(Q4ResourceLimitError);
  });

  it("rejects the 128x128 Q4 mesh before assembly under current DOF and memory ceilings", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(128)))
      .toThrow(/resource preflight rejected.*model requires 33282.*estimated working set/i);
  });
  it("automatically routes a Q4 model above 300 DOFs to sparse IC(0)-PCG", () => {
    const result = solveQ4WithManagedSolver(q4Patch(12), "plane-stress", { sparseTolerance: 1e-10 });
    expect(result.solverSelection.selectedBackend).toBe("sparse");
    expect("solver" in result).toBe(true);
    if ("solver" in result) {
      expect(result.solver.method).toBe("incomplete-cholesky-zero-fill-pcg");
      expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    }
    expect(result.freeDofResidual).toBeLessThan(1e-3);
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
  });
  it("rejects TypeScript sparse-direct before assembly when its Map fill workspace exceeds memory budget", () => {
    let caught: unknown;
    try {
      solveQ4WithManagedSolver(q4Patch(32), "plane-stress", {
        backend: "sparse", q4LinearSolver: "sparse-direct"
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Q4ResourceLimitError);
    expect((caught as Q4ResourceLimitError).budget).toMatchObject({
      algorithm: "typescript-sparse-direct-llt",
      status: "memory-limit",
      memoryWithinLimit: false,
      estimateMethod: "typescript-q4-map-based-sparse-cholesky-full-fill-upper-bound-v1"
    });
  });

  it("enforces sparse-direct Cholesky against reduced free DOFs while retaining the 10,000 total-DOF ceiling", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(40), "plane-stress", {
      backend: "sparse", q4LinearSolver: "sparse-direct", q4Ordering: "rcm"
    })).toThrow(/free reduced DOFs 3042 exceed the selected sparse-direct ceiling 2000/);
  });
  it("allows explicit Jacobi selection on the sparse Q4 path", () => {
    const result = solveQ4WithManagedSolver(q4Patch(12), "plane-stress", { backend: "sparse", q4Preconditioner: "jacobi" });
    expect(result.solverSelection.selectedBackend).toBe("sparse");
    if ("solver" in result) expect(result.solver.method).toBe("jacobi-preconditioned-conjugate-gradient");
  });
  it("rejects sparse CST before assembly when its Map workspace exceeds the configured memory budget", () => {
    let caught: unknown;
    try {
      solveCSTWithManagedSolver(cstPatch(), "plane-stress", {
        backend: "sparse", cstMaxMemoryBytes: 1
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CSTResourceLimitError);
    expect((caught as CSTResourceLimitError).budget).toMatchObject({
      totalDofs: 8,
      dofWithinLimit: true,
      memoryWithinLimit: false,
      status: "memory-limit",
      estimateMethod: "typescript-cst-map-pcg-working-set-upper-bound-v1"
    });
  });

  it("routes a small CST patch through dense direct and preserves equilibrium", () => {
    const result = solveCSTWithManagedSolver(cstPatch());
    expect(result.solverSelection.selectedBackend).toBe("dense");
    expect(result.solverSelection.dofCount).toBe(8);
    expect(result.forceBalance.resultant).toBeLessThan(1e-5);
  });

  it("exposes sparse direct Cholesky through the central Q4 solver manager", () => {
    const model = q4Patch(12);
    const result = solveQ4WithManagedSolver(model, "plane-stress", {
      backend: "sparse", q4LinearSolver: "sparse-direct", q4Ordering: "rcm"
    });
    expect(result.solverSelection.selectedBackend).toBe("sparse");
    if ("solver" in result) {
      expect(result.solver.method).toBe("sparse-direct-cholesky");
      expect(result.solver.ordering).toBe("rcm");
      expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    } else {
      throw new Error("Expected sparse Q4 solver diagnostics.");
    }
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
  });


  it("honors an explicitly selected sparse Q4 algorithm without requiring a second backend flag", () => {
    const result = solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      q4LinearSolver: "sparse-direct", q4Ordering: "rcm"
    });
    expect(result.solverSelection).toMatchObject({
      requestedBackend: "sparse", selectedBackend: "sparse", dofCount: 338
    });
    if (!( "solver" in result)) throw new Error("Expected sparse Q4 diagnostics.");
    expect(result.solver.method).toBe("sparse-direct-cholesky");
    expect(result.solver.ordering).toBe("rcm");
    expect(result.solverSelection.reason).not.toMatch(/iterative/);
  });

  it("rejects sparse ordering or preconditioner options that do not match the selected algorithm", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      q4Ordering: "rcm"
    })).toThrow(/only be specified with the sparse-direct/);
    expect(() => solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      q4LinearSolver: "sparse-direct", q4Preconditioner: "ichol0"
    })).toThrow(/applies only to the PCG/);
  });

  it("rejects contradictory dense backend and sparse Q4 algorithm options", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      backend: "dense", q4LinearSolver: "sparse-direct"
    })).toThrow(/conflict/);
  });

  it("routes minimum-degree ordering through the managed sparse Q4 direct path", () => {
    const result = solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      backend: "sparse", q4LinearSolver: "sparse-direct", q4Ordering: "minimum-degree"
    });
    expect(result.solverSelection.selectedBackend).toBe("sparse");
    if (!("solver" in result)) throw new Error("Expected sparse Q4 solver diagnostics.");
    expect(result.solver.method).toBe("sparse-direct-cholesky");
    expect(result.solverSelection.reason).toMatch(/sparse-direct Cholesky was explicitly selected/);
    expect(result.solver.ordering).toBe("minimum-degree");
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
  });

  it("requires the asynchronous manager entry point for AMD and rejects dense/PCG conflicts", async () => {
    const model = q4Patch(12);
    expect(() => solveQ4WithManagedSolver(model, "plane-stress", {
      q4Ordering: "amd"
    })).toThrow(/is asynchronous/);
    await expect(solveQ4WithManagedSolverAsync(model, "plane-stress", {
      backend: "dense",
      q4Ordering: "amd"
    })).rejects.toThrow(/requires the sparse Q4 backend/);
    await expect(solveQ4WithManagedSolverAsync(model, "plane-stress", {
      backend: "sparse",
      q4Ordering: "amd",
      q4LinearSolver: "pcg"
    })).rejects.toThrow(/requires Q4 sparse-direct Cholesky/);
  });

  it("falls back from automatic Q4 PCG to sparse-direct when iteration limits are exhausted", () => {
    const result = solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      backend: "sparse",
      sparseMaxIterations: 1
    });
    if (!( "solver" in result)) throw new Error("Expected sparse Q4 solver diagnostics.");
    expect(result.solver.method).toBe("sparse-direct-cholesky");
    expect(result.solver.iterations).toBe(0);
    expect(result.solver.fallbackReason).toMatch(/automatic sparse-direct Cholesky fallback/);
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
  });

  it("keeps automatic Q4 direct fallback below its conservative Map-workspace ceiling", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(20), "plane-stress", {
      backend: "sparse",
      sparseMaxIterations: 1
    })).toThrow(/conservative 512-free-DOF memory-safety ceiling/);
  });

  it("does not silently replace an explicitly requested Q4 PCG algorithm", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(12), "plane-stress", {
      backend: "sparse",
      q4LinearSolver: "pcg",
      sparseMaxIterations: 1
    })).toThrow(/explicitly requested PCG failed/);
  });

  it("rejects explicit dense selection above the dense kernel limit", () => {
    expect(() => solveQ4WithManagedSolver(q4Patch(12), "plane-stress", { backend: "dense" }))
      .toThrow(/Dense Q4 solver limit exceeded/);
  });
});
