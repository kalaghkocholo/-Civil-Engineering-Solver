/**
 * Deterministic backend selection for the supported 2D linear-elastic FEM kernels.
 * Dense direct remains the small-model reference path; sparse PCG is experimental.
 */
import type { PlaneStressCSTModel, PlaneStressQ4Model } from "../domain/model";
import { MAX_CST_DENSE_DOF, solveCST2D, type CSTFormulation, type PlaneStressCSTResult } from "./plane-stress-cst";
import { MAX_SPARSE_CST_DOF, solveCST2DSparse, type SparseCSTOptions, type SparsePlaneStressCSTResult } from "./plane-stress-cst-sparse";
import { assessCSTResourceBudget, CST_DEFAULT_WORKING_SET_BUDGET_BYTES, CSTResourceLimitError, type CSTResourceBudget } from "./cst-resource-budget";
import { MAX_Q4_DENSE_DOF, solveQ4_2D, type PlaneStressQ4Result, type Q4ElementFormulation } from "./plane-stress-q4";
import { MAX_SPARSE_Q4_DOF, solveQ4_2DSparse, solveQ4_2DSparseWithSuiteSparseAmd, type SparseQ4Options, type SparsePlaneStressQ4Result } from "./plane-stress-q4-sparse";
import { MAX_SPARSE_Q4_DIRECT_SOLVER_DOF } from "./plane-stress-q4-sparse";
import { assessQ4ResourceBudget, Q4_DEFAULT_WORKING_SET_BUDGET_BYTES, type Q4ResourceAlgorithm, type Q4ResourceBudget } from "./q4-resource-budget";
import type { Q4HangingNodeConstraint } from "./q4-hanging-node";

export type SolverBackend = "auto" | "dense" | "sparse";
export type SolverSelection = {
  requestedBackend: SolverBackend;
  selectedBackend: Exclude<SolverBackend, "auto">;
  dofCount: number;
  denseThreshold: number;
  reason: string;
  resourceBudget?: Q4ResourceBudget | CSTResourceBudget;
};
export type SolverManagerOptions = {
  backend?: SolverBackend;
  denseThreshold?: number;
  sparseTolerance?: number;
  sparseMaxIterations?: number;
  q4Preconditioner?: SparseQ4Options["preconditioner"];
  q4LinearSolver?: SparseQ4Options["linearSolver"];
  q4Ordering?: SparseQ4Options["ordering"];
  q4AmdTimeoutMs?: number;
  q4ElementFormulation?: Q4ElementFormulation | "auto";
  /** Configured per-request memory admission budget; defaults to the engine policy ceiling. */
  q4MaxMemoryBytes?: number;
  /** Configured per-request memory admission budget for the TypeScript sparse CST engine. */
  cstMaxMemoryBytes?: number;
};
export type ManagedCSTResult = (PlaneStressCSTResult | SparsePlaneStressCSTResult) & { solverSelection: SolverSelection };
export type ManagedQ4Result = (PlaneStressQ4Result | SparsePlaneStressQ4Result) & { solverSelection: SolverSelection };

export function chooseLinearSolverBackend(
  dofCount: number, requestedBackend: SolverBackend = "auto", denseThreshold = 300
): SolverSelection {
  if (!Number.isInteger(dofCount) || dofCount < 1) throw new Error("Solver manager DOF count must be a positive integer.");
  if (requestedBackend !== "auto" && requestedBackend !== "dense" && requestedBackend !== "sparse") {
    throw new Error("Solver manager backend must be auto, dense or sparse.");
  }
  if (!Number.isInteger(denseThreshold) || denseThreshold < 1 || denseThreshold > 300) {
    throw new Error("Solver manager dense threshold must be an integer from 1 through the 300-DOF dense-kernel limit.");
  }
  if (requestedBackend === "dense") return {
    requestedBackend, selectedBackend: "dense", dofCount, denseThreshold,
    reason: "Dense direct was explicitly requested; the dense kernel enforces its own 300-DOF limit."
  };
  if (requestedBackend === "sparse") return {
    requestedBackend, selectedBackend: "sparse", dofCount, denseThreshold,
    reason: "The sparse backend was explicitly requested; the selected sparse kernel enforces its own 10,000-DOF limit."
  };
  if (dofCount <= denseThreshold) return {
    requestedBackend, selectedBackend: "dense", dofCount, denseThreshold,
    reason: "Automatic policy selects dense direct at or below the configured small-model threshold."
  };
  return {
    requestedBackend, selectedBackend: "sparse", dofCount, denseThreshold,
    reason: "Automatic policy selects the current experimental sparse backend above the small-model threshold."
  };
}

function assertBackendCapacity(selection: SolverSelection, denseLimit: number, sparseLimit: number, family: "CST" | "Q4"): void {
  const limit = selection.selectedBackend === "dense" ? denseLimit : sparseLimit;
  if (selection.dofCount > limit) {
    const backend = selection.selectedBackend === "dense" ? "Dense" : "Sparse";
    throw new Error(
      `${backend} ${family} solver limit exceeded: maximum ${limit} DOFs, model requires ${selection.dofCount}. Reduce the model or select a supported engine.`
    );
  }
}

function configuredThreshold(options: SolverManagerOptions, denseLimit: number): number {
  return options.denseThreshold ?? denseLimit;
}

export class Q4ResourceLimitError extends Error {
  readonly code = "q4-resource-limit";
  constructor(readonly budget: Q4ResourceBudget) {
    const reasons = [
      !budget.totalDofWithinLimit
        ? (budget.algorithm === "dense-direct" ? "Dense Q4 solver limit exceeded" : "Sparse Q4 solver limit exceeded")
          + ": maximum " + budget.configuredMaxDof + " DOFs total, model requires " + budget.totalDofs
        : undefined,
      !budget.freeDofWithinLimit
        ? "free reduced DOFs " + budget.freeDofUpperBound + " exceed the selected sparse-direct ceiling " + budget.configuredMaxFreeDof
        : undefined,
      !budget.memoryWithinLimit
        ? "estimated working set " + budget.estimatedWorkingSetBytes + " bytes exceeds memory budget " + budget.configuredMemoryBudgetBytes + " bytes"
        : undefined
    ].filter(Boolean);
    super("Q4 resource preflight rejected the solve before matrix assembly: " + reasons.join("; ") + ".");
    this.name = "Q4ResourceLimitError";
  }
}

function preflightManagedQ4(
  model: PlaneStressQ4Model,
  algorithm: Q4ResourceAlgorithm,
  options: SolverManagerOptions,
  hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): Q4ResourceBudget {
  const maxDof = algorithm === "dense-direct" ? MAX_Q4_DENSE_DOF : MAX_SPARSE_Q4_DOF;
  const maxFreeDof = algorithm === "typescript-sparse-direct-llt" ? MAX_SPARSE_Q4_DIRECT_SOLVER_DOF : undefined;
  const budget = assessQ4ResourceBudget(model, algorithm, {
    maxDof, maxFreeDof,
    maxMemoryBytes: options.q4MaxMemoryBytes ?? Q4_DEFAULT_WORKING_SET_BUDGET_BYTES,
    hangingNodeConstraints
  });
  if (budget.status !== "within-budget") throw new Q4ResourceLimitError(budget);
  return budget;
}

export function solveCSTWithManagedSolver(
  model: PlaneStressCSTModel, formulation: CSTFormulation = "plane-stress", options: SolverManagerOptions = {}
): ManagedCSTResult {
  const baseSelection = chooseLinearSolverBackend(2 * model.nodes.length, options.backend ?? "auto",
    configuredThreshold(options, MAX_CST_DENSE_DOF));
  assertBackendCapacity(baseSelection, MAX_CST_DENSE_DOF, MAX_SPARSE_CST_DOF, "CST");
  const resourceBudget = baseSelection.selectedBackend === "sparse"
    ? assessCSTResourceBudget(model, {
      maxDof: MAX_SPARSE_CST_DOF,
      maxMemoryBytes: options.cstMaxMemoryBytes ?? CST_DEFAULT_WORKING_SET_BUDGET_BYTES
    })
    : undefined;
  if (resourceBudget && resourceBudget.status !== "within-budget") {
    throw new CSTResourceLimitError(resourceBudget);
  }
  const selection: SolverSelection = {
    ...baseSelection,
    ...(resourceBudget ? { resourceBudget } : {}),
    ...(baseSelection.selectedBackend === "sparse"
      ? { reason: "Sparse CST PCG selected after DOF and TypeScript Map-workspace memory preflight." }
      : { reason: baseSelection.reason })
  };
  const result = selection.selectedBackend === "dense"
    ? solveCST2D(model, formulation)
    : solveCST2DSparse(model, formulation, {
      tolerance: options.sparseTolerance,
      maxIterations: options.sparseMaxIterations,
      maxMemoryBytes: options.cstMaxMemoryBytes ?? CST_DEFAULT_WORKING_SET_BUDGET_BYTES
    } satisfies SparseCSTOptions);
  return { ...result, solverSelection: selection };
}

export function solveQ4WithManagedSolver(
  model: PlaneStressQ4Model, formulation: CSTFormulation = "plane-stress",
  options: SolverManagerOptions = {}, hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): ManagedQ4Result {
  if (options.q4Ordering === "amd") {
    throw new Error("SuiteSparse AMD is asynchronous; use solveQ4WithManagedSolverAsync.");
  }
  if (options.q4Ordering !== undefined && options.q4LinearSolver !== "sparse-direct") {
    throw new Error("Q4 ordering can only be specified with the sparse-direct solver.");
  }
  if (options.q4Preconditioner !== undefined && options.q4LinearSolver === "sparse-direct") {
    throw new Error("Q4 preconditioner selection applies only to the PCG solver, not sparse-direct.");
  }
  const sparseAlgorithmRequested = options.q4Preconditioner !== undefined || options.q4LinearSolver !== undefined;
  if (options.backend === "dense" && sparseAlgorithmRequested) {
    throw new Error("Q4 sparse algorithm options conflict with an explicitly requested dense backend.");
  }
  const requestedBackend = options.backend ?? (sparseAlgorithmRequested ? "sparse" : "auto");
  const baseSelection = chooseLinearSolverBackend(2 * model.nodes.length, requestedBackend,
    configuredThreshold(options, MAX_Q4_DENSE_DOF));
  const selectedAlgorithm: Q4ResourceAlgorithm = baseSelection.selectedBackend === "dense"
    ? "dense-direct"
    : options.q4LinearSolver === "sparse-direct" ? "typescript-sparse-direct-llt" : "sparse-pcg";
  const resourceBudget = preflightManagedQ4(model, selectedAlgorithm, options, hangingNodeConstraints);
  const selection: SolverSelection = {
    ...baseSelection,
    resourceBudget,
    ...(baseSelection.selectedBackend === "sparse" && options.q4LinearSolver === "sparse-direct"
      ? { reason: "Q4 sparse-direct Cholesky was explicitly selected; its dimension and memory budgets passed preflight." }
      : baseSelection.selectedBackend === "sparse" && options.q4LinearSolver === "pcg"
        ? { reason: "Q4 PCG was explicitly selected; its memory and DOF budgets passed preflight." }
        : { reason: baseSelection.reason })
  };
  const result = selection.selectedBackend === "dense"
    ? solveQ4_2D(model, formulation, hangingNodeConstraints, {
      elementFormulation: options.q4ElementFormulation
    })
    : solveQ4_2DSparse(model, formulation, {
      tolerance: options.sparseTolerance, maxIterations: options.sparseMaxIterations,
      preconditioner: options.q4Preconditioner,
      linearSolver: options.q4LinearSolver,
      ordering: options.q4Ordering,
      elementFormulation: options.q4ElementFormulation
    } satisfies SparseQ4Options, hangingNodeConstraints);
  return { ...result, solverSelection: selection };
}


/** Async manager entry point for the opt-in SuiteSparse AMD + sparse Cholesky path. */
export async function solveQ4WithManagedSolverAsync(
  model: PlaneStressQ4Model,
  formulation: CSTFormulation = "plane-stress",
  options: SolverManagerOptions = {},
  hangingNodeConstraints: Q4HangingNodeConstraint[] = []
): Promise<ManagedQ4Result> {
  if (options.q4Ordering !== "amd") {
    return solveQ4WithManagedSolver(model, formulation, options, hangingNodeConstraints);
  }
  if (options.backend === "dense") {
    throw new Error("SuiteSparse AMD requires the sparse Q4 backend; dense backend was explicitly requested.");
  }
  if (options.q4LinearSolver !== undefined && options.q4LinearSolver !== "sparse-direct") {
    throw new Error("SuiteSparse AMD requires Q4 sparse-direct Cholesky, not PCG.");
  }
  if (options.q4Preconditioner !== undefined) {
    throw new Error("Q4 preconditioner selection applies only to PCG, not SuiteSparse AMD sparse-direct.");
  }
  const baseSelection = chooseLinearSolverBackend(
    2 * model.nodes.length,
    "sparse",
    configuredThreshold(options, MAX_Q4_DENSE_DOF)
  );
  const resourceBudget = preflightManagedQ4(model, "typescript-sparse-direct-llt", options, hangingNodeConstraints);
  const selection: SolverSelection = {
    ...baseSelection,
    resourceBudget,
    reason: "SuiteSparse AMD sparse-direct Cholesky selected after DOF and memory preflight."
  };
  const result = await solveQ4_2DSparseWithSuiteSparseAmd(
    model,
    formulation,
    {
      tolerance: options.sparseTolerance,
      maxIterations: options.sparseMaxIterations,
      amdTimeoutMs: options.q4AmdTimeoutMs
    },
    hangingNodeConstraints
  );
  return {
    ...result,
    solverSelection: {
      ...selection,
      reason: "SuiteSparse AMD 3.3.4 orders the exact MPC/Dirichlet-reduced Q4 stiffness matrix before sparse-direct Cholesky."
    }
  };
}
