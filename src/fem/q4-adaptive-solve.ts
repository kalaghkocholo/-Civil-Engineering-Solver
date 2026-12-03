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
  | "no-refinement"
  | "response-not-stable";

export type Q4AdaptiveCycleRecord = {
  cycle: number;
  nodes: number;
  elements: number;
  /** Backward-compatible alias for nodalDofs; not the reduced solve size. */
  degreesOfFreedom: number;
  nodalDofs: number;
  mpcDependentDofs: number;
  independentDofs: number;
  dirichletConstrainedDofs: number;
  solverDofs: number;
  totalErrorEnergy: number;
  globalRelativeError: number;
  maximumDisplacement: number;
  maxElementErrorEnergy: number;
  forceBalanceResultant: number;
  supportReactionMagnitudeSum: number;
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

export type Q4AdaptiveResponseStability = {
  status: "stable" | "unstable" | "insufficient-data";
  cycles: number[];
  maximumDisplacementRelativeChanges: number[];
  supportReactionMagnitudeRelativeChanges: number[];
  tolerance: number;
  note: string;
};

function assessAdaptiveResponseStability(
  history: Q4AdaptiveCycleRecord[],
  tolerance: number
): Q4AdaptiveResponseStability {
  const levels = history.slice(-4);
  if (levels.length < 4) {
    return {
      status: "insufficient-data", cycles: levels.map(row => row.cycle),
      maximumDisplacementRelativeChanges: [], supportReactionMagnitudeRelativeChanges: [],
      tolerance,
      note: "Four solved adaptive mesh levels are required to assess three consecutive response changes. This local-refinement diagnostic does not calculate Richardson order or GCI."
    };
  }
  const relativeChange = (a: number, b: number) =>
    Math.abs(b - a) / Math.max(Math.abs(a), Math.abs(b), 1e-30);
  const maximumDisplacementRelativeChanges = levels.slice(1).map((row, index) =>
    relativeChange(levels[index].maximumDisplacement, row.maximumDisplacement)
  );
  const supportReactionMagnitudeRelativeChanges = levels.slice(1).map((row, index) =>
    relativeChange(levels[index].supportReactionMagnitudeSum, row.supportReactionMagnitudeSum)
  );
  const stable = maximumDisplacementRelativeChanges.every(value => value <= tolerance)
    && supportReactionMagnitudeRelativeChanges.every(value => value <= tolerance);
  return {
    status: stable ? "stable" : "unstable",
    cycles: levels.map(row => row.cycle),
    maximumDisplacementRelativeChanges,
    supportReactionMagnitudeRelativeChanges,
    tolerance,
    note: "Stability uses three consecutive relative changes in maximum displacement and sum of support-reaction magnitudes across the four finest adaptive solves. Local refinement is generally nonuniform, so this is not a Richardson/GCI estimate, does not assess stress singularities, and is not a certified error bound."
  };
}

export type Q4AdaptiveSolveOptions = {
  /** Maximum completed refinement cycles; the initial solve is cycle zero. */
  maxCycles?: number;
  /** Stop when the heuristic global relative indicator is at or below this value. */
  targetGlobalRelativeIndicator?: number;
  /** User-configured ceiling on nominal nodal displacement DOFs (2 × nodes); dense is capped at 300 and sparse at 10,000 nominal DOFs. */
  maxDegreesOfFreedom?: number;
  /** A cycle is stagnant when its relative indicator reduction is below this threshold. */
  minRelativeIndicatorReduction?: number;
  /** Number of consecutive stagnant cycles required to stop. */
  stagnationWindow?: number;
  /** Require three consecutive response changes below this tolerance before accepting the indicator target. */
  targetResponseChange?: number;
  /** When true, the indicator target is necessary but not sufficient; four solved meshes must also show response stability. */
  requireResponseStability?: boolean;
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
  responseStability: Q4AdaptiveResponseStability;
  solverBackend: Q4AdaptiveSolverBackend;
  /** Adaptive stopping is based on a heuristic indicator, never a certified error bound. */
  accuracyAssessment: "heuristic-target-reached" | "stopped-before-heuristic-target" | "response-stability-not-met";
  errorBoundCertified: false;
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
    degreesOfFreedom: solve.dofAccounting.nodalDofs,
    nodalDofs: solve.dofAccounting.nodalDofs,
    mpcDependentDofs: solve.dofAccounting.mpcDependentDofs,
    independentDofs: solve.dofAccounting.independentDofs,
    dirichletConstrainedDofs: solve.dofAccounting.dirichletConstrainedDofs,
    solverDofs: solve.dofAccounting.solverDofs,
    totalErrorEnergy: estimate.totalErrorEnergy,
    globalRelativeError: estimate.globalRelativeError,
    maximumDisplacement: solve.maxDisplacement,
    maxElementErrorEnergy: Math.max(0, ...estimate.elements.map(row => row.errorEnergy)),
    forceBalanceResultant: solve.forceBalance.resultant,
    supportReactionMagnitudeSum: Object.values(solve.reactions)
      .reduce((sum, reaction) => sum + Math.hypot(reaction.rx, reaction.ry), 0),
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
 * certified error-convergence test. DOF budgets are based on nominal nodal
 * displacement DOFs (2 × nodes), while history separately reports the actual
 * free reduced-system dimension after MPC and prescribed-displacement elimination.
 * Dense solving is capped at 300 nominal DOFs; sparse solving at 10,000 nominal DOFs.
 */
export function solveQ4Adaptive(
  initialModel: PlaneStressQ4Model,
  options: Q4AdaptiveSolveOptions = {}
): Q4AdaptiveSolveResult {
  const maxCycles = options.maxCycles ?? 5;
  const target = options.targetGlobalRelativeIndicator ?? 0.05;
  const minReduction = options.minRelativeIndicatorReduction ?? 0.01;
  const stagnationWindow = options.stagnationWindow ?? 2;
  const targetResponseChange = options.targetResponseChange ?? 0.01;
  const requireResponseStability = options.requireResponseStability ?? false;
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
  if (!Number.isFinite(targetResponseChange) || targetResponseChange <= 0 || targetResponseChange >= 1) {
    throw new Error("Adaptive Q4 target response change must be between zero and one.");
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
    const responseStability = assessAdaptiveResponseStability(history, targetResponseChange);
    const indicatorReached = errorEstimate.globalRelativeError <= target;
    if (indicatorReached && (!requireResponseStability || responseStability.status === "stable")) {
      stopReason = "target-indicator";
      break;
    }
    if (cyclesCompleted >= maxCycles) {
      stopReason = indicatorReached && requireResponseStability && responseStability.status !== "stable"
        ? "response-not-stable" : "max-cycles";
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
    if (errorEstimate.globalRelativeError <= target && !requireResponseStability) {
      stopReason = "target-indicator";
      break;
    }
    if (stagnantCycles >= stagnationWindow
      && !(errorEstimate.globalRelativeError <= target && requireResponseStability)) {
      stopReason = "stagnation";
      break;
    }
  }

  const responseStability = assessAdaptiveResponseStability(history, targetResponseChange);
  const heuristicIndicatorTargetReached = errorEstimate.globalRelativeError <= target;
  const accuracyAssessment = !heuristicIndicatorTargetReached
    ? "stopped-before-heuristic-target" as const
    : requireResponseStability && responseStability.status !== "stable"
      ? "response-stability-not-met" as const
      : "heuristic-target-reached" as const;
  return {
    model, solve, errorEstimate, refinementLevels, history, cyclesCompleted, stopReason, responseStability, solverBackend,
    accuracyAssessment,
    errorBoundCertified: false,
    note: "Multi-cycle adaptive Q4 linear-static solve completed using the " + solverBackend + " backend. History records the initial mesh (cycle 0) and every solved refined mesh. Stopping uses heuristic estimator q4-zz-spr-interior-jump-v1, optional four-level response stability, stagnation, user limits, or the selected solver's DOF ceiling. The machine-readable accuracyAssessment reports only whether the heuristic target was reached; errorBoundCertified is always false. Local refinement is nonuniform, so response stability is not a Richardson/GCI estimate and neither indicator is a certified error bound or proof of physical validity."
  };
}
