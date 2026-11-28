import type { PlaneStressQ4Model } from "../domain/model";
import type { CSTFormulation } from "./plane-stress-cst";
import { createQ4AdaptiveMeshRefinementPlan } from "./q4-adaptive-topology";
import type { Q4StressErrorEstimate } from "./q4-stress-error";
import { materializeQ4RedRefinement } from "./q4-red-refinement-transfer";
import { solveQ4_2D, type PlaneStressQ4Result } from "./plane-stress-q4";
import { estimateQ4StressError } from "./q4-stress-error";

export type Q4AdaptiveSolveStepResult = {
  refinedModel: PlaneStressQ4Model;
  solve: PlaneStressQ4Result;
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
  formulation: CSTFormulation = "plane-stress"
): Q4AdaptiveSolveStepResult {
  const plan = createQ4AdaptiveMeshRefinementPlan(model, currentErrorEstimate, targetFraction, refinementLevels);
  const transfer = materializeQ4RedRefinement(model, plan.redRefinement);
  if (transfer.requiresHangingNodeMpc && plan.hangingNodes.constraints.length === 0) {
    throw new Error("Adaptive Q4 refinement produced a nonconforming interface without MPC constraints; solve was stopped.");
  }
  const solve = solveQ4_2D(transfer.model, formulation, plan.hangingNodes.constraints);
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
    note: "One adaptive Q4 cycle completed: Dörfler marking, 2:1 closure, red refinement, load/support transfer, MPC-constrained linear solve, and a new recovery-based error indicator. The indicator is heuristic, the solver remains dense and limited to 300 DOFs, and this result is not a certified convergence or accuracy guarantee."
  };
}
