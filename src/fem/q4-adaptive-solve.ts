import type { PlaneStressQ4Model } from "../domain/model";
import type { CSTFormulation } from "./plane-stress-cst";
import { createQ4AdaptiveMeshRefinementPlan } from "./q4-adaptive-topology";
import type { Q4StressErrorEstimate } from "./q4-stress-error";
import type { Q4CriticalZone } from "./q4-adaptive-refinement";
import { materializeQ4RedRefinement } from "./q4-red-refinement-transfer";
import { MAX_Q4_DENSE_DOF, solveQ4_2D, type PlaneStressQ4Result } from "./plane-stress-q4";
import { estimateQ4StressError } from "./q4-stress-error";
import { MAX_SPARSE_Q4_DOF, solveQ4_2DSparse, type SparsePlaneStressQ4Result, type SparseQ4Options } from "./plane-stress-q4-sparse";

export type Q4AdaptiveSolverBackend = "dense" | "sparse";
export type Q4AdaptiveLinearSolveResult = PlaneStressQ4Result & {
  solver?: SparsePlaneStressQ4Result["solver"];
};

function solveAdaptiveQ4Model(
  model: PlaneStressQ4Model,
  formulation: CSTFormulation,
  backend: Q4AdaptiveSolverBackend,
  constraints: Parameters<typeof solveQ4_2D>[2] = [],
  sparseOptions: SparseQ4Options = {}
): Q4AdaptiveLinearSolveResult {
  return backend === "sparse"
    ? solveQ4_2DSparse(model, formulation, sparseOptions, constraints)
    : solveQ4_2D(model, formulation, constraints);
}

export type Q4AdaptiveSolveStepResult = {
  refinedModel: PlaneStressQ4Model;
  solve: Q4AdaptiveLinearSolveResult;
  nextErrorEstimate: Q4StressErrorEstimate;
  refinementLevels: Record<string, number>;
  plan: ReturnType<typeof createQ4AdaptiveMeshRefinementPlan>;
  transferAudit: ReturnType<typeof materializeQ4RedRefinement>["audit"];
  requiresHangingNodeMpc: boolean;
  note: string;
};

/**
 * Executes one complete adaptive Q4 cycle: mark, close, split, transfer,
 * enforce hanging-node MPCs, solve, and estimate the error on the new mesh.
 */
export function solveQ4AdaptiveRefinementStep(
  model: PlaneStressQ4Model,
  currentErrorEstimate: Q4StressErrorEstimate,
  targetFraction = 0.5,
  refinementLevels: Record<string, number> = {},
  formulation: CSTFormulation = "plane-stress",
  solverBackend: Q4AdaptiveSolverBackend = "dense",
  sparseSolverOptions: SparseQ4Options = {},
  criticalZones: Q4CriticalZone[] = []
): Q4AdaptiveSolveStepResult {
  const plan = createQ4AdaptiveMeshRefinementPlan(model, currentErrorEstimate, targetFraction, refinementLevels, criticalZones);
  const transfer = materializeQ4RedRefinement(model, plan.redRefinement);
  if (transfer.requiresHangingNodeMpc && plan.hangingNodes.constraints.length === 0) {
    throw new Error("Adaptive Q4 refinement produced a nonconforming interface without MPC constraints; solve was stopped.");
  }
  const solve = solveAdaptiveQ4Model(transfer.model, formulation, solverBackend, plan.hangingNodes.constraints, sparseSolverOptions);
  const nextErrorEstimate = estimateQ4StressError(transfer.model, solve, formulation);
  const nextLevels: Record<string, number> = {};
  for (const element of model.elements) {
    if (!plan.closure.selectedElementIds.includes(element.id)) {
      nextLevels[element.id] = plan.closure.resultingLevels[element.id];
    }
  }
  for (const lineage of plan.redRefinement.parentChildren) {
    const childLevel = plan.closure.resultingLevels[lineage.parentElementId];
    for (const childId of lineage.childElementIds) nextLevels[childId] = childLevel;
  }
  return {
    refinedModel: transfer.model,
    solve,
    nextErrorEstimate,
    refinementLevels: nextLevels,
    plan,
    transferAudit: transfer.audit,
    requiresHangingNodeMpc: transfer.requiresHangingNodeMpc,
    note: "One adaptive Q4 cycle completed: Dörfler marking, 2:1 closure, red refinement, load/support transfer, MPC-constrained " + solverBackend + " solve, and a new recovery-based error indicator. The indicator is heuristic; the selected solver backend imposes its own DOF ceiling, and this result is not a certified convergence or accuracy guarantee."
  };
}

export type Q4AdaptiveStopReason =
  | "target-indicator"
  | "max-cycles"
  | "max-dofs"
  | "solver-limit"
  | "stagnation"
  | "no-refinement";

export type Q4AdaptiveCycleRecord = {
  cycle: number;
  nodes: number;
  elements: number;
  degreesOfFreedom: number;
  totalErrorEnergy: number;
  globalRelativeError: number;
  maxElementErrorEnergy: number;
  forceBalanceResultant: number;
  freeDofResidual: number;
  refinedParentCount: number;
  solverDiagnostics: {
    backend: Q4AdaptiveSolverBackend;
    method: "dense-direct" | SparsePlaneStressQ4Result["solver"]["method"];
    iterations: number | null;
    relativeResidual: number | null;
    preconditionerShift: number | null;
    fallbackReason: string | null;
  };
};

export type Q4AdaptiveSolveOptions = {
  /** Maximum completed refinement cycles; the initial solve is cycle zero. */
  maxCycles?: number;
  /** Stop when the heuristic global relative indicator is at or below this value. */
  targetGlobalRelativeIndicator?: number;
  /** User-configured DOF ceiling; dense is capped at 300 and sparse at 10,000 total DOFs. */
  maxDegreesOfFreedom?: number;
  /** A cycle is stagnant when its relative indicator reduction is below this threshold. */
  minRelativeIndicatorReduction?: number;
  /** Number of consecutive stagnant cycles required to stop. */
  stagnationWindow?: number;
  /** Dörfler marking fraction used for every cycle. */
  markingFraction?: number;
  formulation?: CSTFormulation;
  /** Dense direct is the default; sparse PCG supports MPC and larger meshes. */
  solverBackend?: Q4AdaptiveSolverBackend;
  sparseSolverOptions?: SparseQ4Options;
  /** Optional annular zones receive weighted Dörfler priority; omitted preserves global marking. */
  criticalZones?: Q4CriticalZone[];
};

export type Q4AdaptiveSolveResult = {
  model: PlaneStressQ4Model;
  solve: Q4AdaptiveLinearSolveResult;
  errorEstimate: Q4StressErrorEstimate;
  refinementLevels: Record<string, number>;
  history: Q4AdaptiveCycleRecord[];
  cyclesCompleted: number;
  stopReason: Q4AdaptiveStopReason;
  solverBackend: Q4AdaptiveSolverBackend;
  note: string;
};

function createCycleRecord(
  cycle: number,
  model: PlaneStressQ4Model,
  solve: Q4AdaptiveLinearSolveResult,
  estimate: Q4StressErrorEstimate,
  refinedParentCount: number,
  backend: Q4AdaptiveSolverBackend
): Q4AdaptiveCycleRecord {
  return {
    cycle,
    nodes: model.nodes.length,
    elements: model.elements.length,
    degreesOfFreedom: 2 * model.nodes.length,
    totalErrorEnergy: estimate.totalErrorEnergy,
    globalRelativeError: estimate.globalRelativeError,
    maxElementErrorEnergy: Math.max(0, ...estimate.elements.map(row => row.errorEnergy)),
    forceBalanceResultant: solve.forceBalance.resultant,
    freeDofResidual: solve.freeDofResidual,
    refinedParentCount,
    solverDiagnostics: {
      backend,
      method: solve.solver?.method ?? "dense-direct",
      iterations: solve.solver?.iterations ?? null,
      relativeResidual: solve.solver?.relativeResidual ?? null,
      preconditionerShift: solve.solver?.preconditionerShift ?? null,
      fallbackReason: solve.solver?.fallbackReason ?? null
    }
  };
}

/**
 * Runs repeated local Q4 refinement cycles. Stopping uses the heuristic
 * recovery/jump indicator, stagnation, cycle and DOF limits; it is not a
 * certified error-convergence test. Dense solving is capped at 300 total DOFs;
 * sparse MPC-aware PCG is capped at 10,000 total DOFs.
 */
export function solveQ4Adaptive(
  initialModel: PlaneStressQ4Model,
  options: Q4AdaptiveSolveOptions = {}
): Q4AdaptiveSolveResult {
  const maxCycles = options.maxCycles ?? 5;
  const target = options.targetGlobalRelativeIndicator ?? 0.05;
  const minReduction = options.minRelativeIndicatorReduction ?? 0.01;
  const stagnationWindow = options.stagnationWindow ?? 2;
  const markingFraction = options.markingFraction ?? 0.5;
  const formulation = options.formulation ?? "plane-stress";
  const solverBackend = options.solverBackend ?? "dense";
  if (solverBackend !== "dense" && solverBackend !== "sparse") {
    throw new Error("Adaptive Q4 solver backend must be dense or sparse.");
  }
  const solverLimit = solverBackend === "sparse" ? MAX_SPARSE_Q4_DOF : MAX_Q4_DENSE_DOF;
  const requestedMaxDofs = options.maxDegreesOfFreedom ?? solverLimit;
  const sparseSolverOptions = options.sparseSolverOptions ?? {};

  if (!Number.isSafeInteger(maxCycles) || maxCycles < 0) throw new Error("Adaptive Q4 maxCycles must be a non-negative integer.");
  if (!Number.isFinite(target) || target < 0) throw new Error("Adaptive Q4 target indicator must be finite and non-negative.");
  if (!Number.isSafeInteger(requestedMaxDofs) || requestedMaxDofs < 2 || requestedMaxDofs % 2 !== 0) {
    throw new Error("Adaptive Q4 maximum DOFs must be a positive even integer.");
  }
  if (!Number.isFinite(minReduction) || minReduction < 0 || minReduction >= 1) {
    throw new Error("Adaptive Q4 minimum relative indicator reduction must be in [0, 1).");
  }
  if (!Number.isSafeInteger(stagnationWindow) || stagnationWindow < 1) {
    throw new Error("Adaptive Q4 stagnation window must be a positive integer.");
  }

  const initialDofs = 2 * initialModel.nodes.length;
  const effectiveMaxDofs = Math.min(requestedMaxDofs, solverLimit);
  if (initialDofs > requestedMaxDofs) {
    throw new Error("Initial Q4 mesh already exceeds the configured adaptive DOF ceiling.");
  }
  if (initialDofs > effectiveMaxDofs) {
    throw new Error(`Initial Q4 mesh has ${initialDofs} DOFs, exceeding the selected ${solverBackend} solver hard limit of ${solverLimit}.`);
  }
  let model = initialModel;
  let solve = solveAdaptiveQ4Model(model, formulation, solverBackend, [], sparseSolverOptions);
  let errorEstimate = estimateQ4StressError(model, solve, formulation);
  let refinementLevels: Record<string, number> = {};
  const history: Q4AdaptiveCycleRecord[] = [createCycleRecord(0, model, solve, errorEstimate, 0, solverBackend)];
  let cyclesCompleted = 0;
  let stagnantCycles = 0;
  let stopReason: Q4AdaptiveStopReason = "max-cycles";

  while (true) {
    if (errorEstimate.globalRelativeError <= target) {
      stopReason = "target-indicator";
      break;
    }
    if (cyclesCompleted >= maxCycles) {
      stopReason = "max-cycles";
      break;
    }

    const plan = createQ4AdaptiveMeshRefinementPlan(model, errorEstimate, markingFraction, refinementLevels, options.criticalZones ?? []);
    if (plan.closure.selectedElementIds.length === 0) {
      stopReason = "no-refinement";
      break;
    }
    const predictedDofs = 2 * (model.nodes.length + plan.redRefinement.addedNodes.length);
    if (predictedDofs > effectiveMaxDofs) {
      stopReason = requestedMaxDofs < solverLimit ? "max-dofs" : "solver-limit";
      break;
    }

    const step = solveQ4AdaptiveRefinementStep(
      model, errorEstimate, markingFraction, refinementLevels, formulation,
      solverBackend, sparseSolverOptions, options.criticalZones ?? []
    );
    const previousIndicator = errorEstimate.globalRelativeError;
    model = step.refinedModel;
    solve = step.solve;
    errorEstimate = step.nextErrorEstimate;
    refinementLevels = step.refinementLevels;
    cyclesCompleted++;
    history.push(createCycleRecord(
      cyclesCompleted, model, solve, errorEstimate, step.plan.closure.selectedElementIds.length, solverBackend
    ));

    const relativeReduction = previousIndicator > 0
      ? (previousIndicator - errorEstimate.globalRelativeError) / previousIndicator
      : 0;
    stagnantCycles = relativeReduction < minReduction ? stagnantCycles + 1 : 0;
    if (errorEstimate.globalRelativeError <= target) {
      stopReason = "target-indicator";
      break;
    }
    if (stagnantCycles >= stagnationWindow) {
      stopReason = "stagnation";
      break;
    }
  }

  return {
    model, solve, errorEstimate, refinementLevels, history, cyclesCompleted, stopReason, solverBackend,
    note: "Multi-cycle adaptive Q4 linear-static solve completed using the " + solverBackend + " backend. History records the initial mesh (cycle 0) and every solved refined mesh. Stopping is based on a heuristic SPR-plus-interior-traction-jump indicator, stagnation, user limits, or the selected solver's DOF ceiling; it is not a certified error bound or proof of convergence."
  };
}
