/**
 * Adapter for Civil's existing small-model 2D truss reference kernel.
 * The legacy dense kernel remains bounded to 300 DOFs and experimental.
 */
import type { Model } from "../domain/model";
import {
  MAX_DENSE_DOF, solveTruss2D, TrussSolveError,
  TRUSS_CONDITION_WARN, TRUSS_CONDITION_FAIL, TRUSS_CONDITION_RAW_WARN,
  TRUSS_DISPLACEMENT_RATIO_WARN, TRUSS_DISPLACEMENT_RATIO_FAIL
} from "../solver";
import { validateTrussRequestResult } from "./truss-result-validator";
import { computeTrussForceBalanceMetrics } from "./equilibrium";
import {
  SOLVER_CONTRACT_VERSION,
  type SolverCapabilities,
  type SolverEngineAdapter,
  type SolverRequest,
  type SolverResultData,
  type SolverResultEnvelope
} from "./solver-contract";

const ENGINE = { engineId: "typescript-truss-dense", engineVersion: "0.1.0" } as const;

export class TypeScriptTrussSolverAdapter implements SolverEngineAdapter {
  readonly capabilities: SolverCapabilities = {
    ...ENGINE,
    contractVersions: [SOLVER_CONTRACT_VERSION],
    dimensions: [2],
    elementFamilies: ["truss-2d"],
    solverAlgorithms: { "truss-2d": ["dense-direct"] },
    formulations: [],
    analysisTypes: ["linear-static"],
    matrixClasses: ["spd"],
    maxDof: MAX_DENSE_DOF,
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    experimental: true
  };

  async solve(request: SolverRequest): Promise<SolverResultEnvelope> {
    const base = {
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: request.requestId,
      modelId: request.model.modelId,
      modelRevisionId: request.model.modelRevisionId,
      engine: ENGINE
    } as const;
    if (request.model.analysis.elementFamily !== "truss-2d") {
      return {
        ...base,
        status: "failed",
        diagnostics: [{
          code: "unsupported-element-family",
          severity: "error",
          message: "The TypeScript truss adapter only accepts truss-2d models."
        }]
      };
    }

    const startedAt = Date.now();
    try {
      const model = request.model.model as Model;
      const solved = solveTruss2D(model);
      const numericalDiagnostics = solved.numericalDiagnostics;
      if (!numericalDiagnostics) throw new Error("Truss solver did not return numerical factorization diagnostics.");
      const loadScale = Math.max(
        model.loads.reduce((sum, load) => sum + Math.hypot(load.fx, load.fy), 0),
        1
      );
      const absoluteResidual = solved.freeDofResidual;
      const relativeResidual = absoluteResidual / loadScale;
      const forceMetrics = computeTrussForceBalanceMetrics(model, solved.forceBalance);
      const relativeForceImbalance = forceMetrics.relativeResidual
        ?? (forceMetrics.absoluteResidual === 0 ? 0 : Number.MAX_SAFE_INTEGER);
      const runtimeMs = Math.max(0, Date.now() - startedAt);
      const converged = relativeResidual <= request.tolerances.relativeResidual
        && (request.tolerances.absoluteResidual === undefined
          || absoluteResidual <= request.tolerances.absoluteResidual)
        && relativeForceImbalance <= request.tolerances.forceBalanceRelative;

      const results: SolverResultData = {
        solverDiagnostics: {
          matrixClass: "spd",
          matrixClassBasis: "factorization-observed",
          method: "dense-jacobi-scaled-cholesky",
          relativeResidual,
          absoluteResidual,
          runtimeMs,
          converged,
          factorizationStatus: "success",
          conditionEstimate1: Number.isFinite(numericalDiagnostics.conditionEstimate1Scaled)
            ? numericalDiagnostics.conditionEstimate1Scaled : null,
          conditionEstimateMethod: "deterministic-hager-higham-1-norm-estimate",
          conditionEstimate1Raw: Number.isFinite(numericalDiagnostics.conditionEstimate1Raw)
            ? numericalDiagnostics.conditionEstimate1Raw : null,
          conditionEstimate1Scaled: Number.isFinite(numericalDiagnostics.conditionEstimate1Scaled)
            ? numericalDiagnostics.conditionEstimate1Scaled : null,
          maximumMemberDisplacementRatio: numericalDiagnostics.maxMemberDisplacementRatio,
          maximumDisplacementOverShortestMember: numericalDiagnostics.maxDisplacementOverShortestMember,
          criticalMemberId: numericalDiagnostics.criticalMemberId,
          stopReason: converged ? undefined : "requested-tolerance-not-met"
        }
      };

      if (request.quantities.includes("displacement")) {
        results.displacements = Object.entries(solved.u).map(([entityId, value]) => ({
          entityId, ux: value.ux, uy: value.uy
        }));
      }
      if (request.quantities.includes("reaction")) {
        results.reactions = Object.entries(solved.reactions).map(([entityId, value]) => ({
          entityId, rx: value.rx, ry: value.ry
        }));
      }
      results.memberForces = model.members.map(member => ({
        entityId: member.id, axialForceN: solved.axialForce[member.id]
      }));
      if (request.quantities.includes("stress") || request.quantities.includes("strain")
        || request.quantities.includes("strain-energy")) {
        let strainEnergyJ = 0;
        const stresses: NonNullable<SolverResultData["stresses"]> = [];
        const strains: NonNullable<SolverResultData["strains"]> = [];
        for (const member of model.members) {
          const nodeA = model.nodes.find(node => node.id === member.a)!;
          const nodeB = model.nodes.find(node => node.id === member.b)!;
          const dx = nodeB.x - nodeA.x;
          const dy = nodeB.y - nodeA.y;
          const length = Math.hypot(dx, dy);
          const c = dx / length;
          const s = dy / length;
          const axialStress = solved.stress[member.id];
          const axialStrain = axialStress / member.E;
          const extension = c * (solved.u[member.b].ux - solved.u[member.a].ux)
            + s * (solved.u[member.b].uy - solved.u[member.a].uy);
          strainEnergyJ += 0.5 * solved.axialForce[member.id] * extension;
          const position = { x: 0.5 * (nodeA.x + nodeB.x), y: 0.5 * (nodeA.y + nodeB.y) };
          if (request.quantities.includes("stress")) {
            stresses.push({
              entityId: member.id,
              location: "gauss-point",
              position,
              components: {
                xx: axialStress * c * c,
                yy: axialStress * s * s,
                zz: 0,
                xy: axialStress * c * s
              }
            });
          }
          if (request.quantities.includes("strain")) {
            // xy is engineering shear strain, consistent with Civil's FEM strain convention.
            strains.push({
              entityId: member.id,
              location: "gauss-point",
              components: {
                xx: axialStrain * c * c,
                yy: axialStrain * s * s,
                xy: 2 * axialStrain * c * s
              }
            });
          }
        }
        if (request.quantities.includes("stress")) results.stresses = stresses;
        if (request.quantities.includes("strain")) results.strains = strains;
        if (request.quantities.includes("strain-energy")) results.strainEnergyJ = strainEnergyJ;
      }
      if (request.quantities.includes("equilibrium")) {
        const appliedMoment = model.loads.reduce((sum, load) => {
          const node = model.nodes.find(item => item.id === load.node)!;
          return sum + node.x * load.fy - node.y * load.fx;
        }, 0);
        const reactionMoment = model.supports.reduce((sum, support) => {
          const node = model.nodes.find(item => item.id === support.node)!;
          const reaction = solved.reactions[support.node];
          return sum + node.x * reaction.ry - node.y * reaction.rx;
        }, 0);
        results.equilibrium = {
          forceResidualN: solved.forceBalance.resultant,
          forceBalanceReferenceN: forceMetrics.referenceForce,
          forceResidualComponentsN: { x: solved.forceBalance.x, y: solved.forceBalance.y },
          momentResidualNm: appliedMoment + reactionMoment,
          momentBalance: {
            appliedMomentNm: appliedMoment,
            nodalResidualMomentNm: reactionMoment,
            residualNm: appliedMoment + reactionMoment
          },
          relativeForceImbalance
        };
      }

      const diagnostics = [] as SolverResultEnvelope["diagnostics"];
      const conditionFailed = !Number.isFinite(numericalDiagnostics.conditionEstimate1Scaled)
        || numericalDiagnostics.conditionEstimate1Scaled >= TRUSS_CONDITION_FAIL;
      const displacementFailed = numericalDiagnostics.maxMemberDisplacementRatio >= TRUSS_DISPLACEMENT_RATIO_FAIL;
      if (conditionFailed) diagnostics.push({ code: "truss-condition-estimate-failed", severity: "error", message: `Jacobi-scaled condition estimate ${Number.isFinite(numericalDiagnostics.conditionEstimate1Scaled) ? numericalDiagnostics.conditionEstimate1Scaled : "exceeded the finite numeric range"}; the screening failure threshold is ${TRUSS_CONDITION_FAIL}. Hager/Higham is an estimate, not a guaranteed upper bound.` });
      if (displacementFailed) diagnostics.push({ code: "truss-small-displacement-invalid", severity: "error", message: `Member ${numericalDiagnostics.criticalMemberId ?? "unknown"} has relative end displacement ${numericalDiagnostics.maxMemberDisplacementRatio}, outside the small-displacement validity screening limit ${TRUSS_DISPLACEMENT_RATIO_FAIL}.` });
      if (!conditionFailed && numericalDiagnostics.conditionEstimate1Scaled >= TRUSS_CONDITION_WARN) diagnostics.push({ code: "truss-condition-estimate-warning", severity: "warning", message: `Jacobi-scaled condition estimate ${numericalDiagnostics.conditionEstimate1Scaled} meets the warning threshold ${TRUSS_CONDITION_WARN}. This Hager/Higham estimate is not a guaranteed upper bound.` });
      // The scaled estimate measures solve accuracy but cannot see a nearly free DOF; the raw estimate can.
      const rawEstimate = numericalDiagnostics.conditionEstimate1Raw;
      if (!conditionFailed && (!Number.isFinite(rawEstimate) || rawEstimate >= TRUSS_CONDITION_RAW_WARN)) diagnostics.push({ code: "truss-stiffness-contrast-warning", severity: "warning", message: `Raw stiffness condition estimate ${Number.isFinite(rawEstimate) ? rawEstimate : "exceeded the finite numeric range"} meets the warning threshold ${TRUSS_CONDITION_RAW_WARN}: extreme stiffness contrast or a nearly free degree of freedom. Jacobi scaling hides this from the scaled estimate, so review supports, member orientations and stiffness values; physical validity is judged separately by the member displacement ratio.` });
      if (!displacementFailed && numericalDiagnostics.maxMemberDisplacementRatio >= TRUSS_DISPLACEMENT_RATIO_WARN) diagnostics.push({ code: "truss-small-displacement-warning", severity: "warning", message: `Maximum member relative end displacement is ${numericalDiagnostics.maxMemberDisplacementRatio} (member ${numericalDiagnostics.criticalMemberId ?? "unknown"}); the small-displacement assumption needs review.` });
      if (!converged) diagnostics.push({ code: "truss-solver-tolerance-not-met", severity: "error", message: `The truss solution did not meet the requested residual/equilibrium tolerances (relative residual ${relativeResidual}, relative force imbalance ${relativeForceImbalance}).` });
      const failed = conditionFailed || displacementFailed || !converged;
      const envelope: SolverResultEnvelope = {
        ...base,
        status: failed ? "failed" : "completed",
        results,
        diagnostics
      };
      validateTrussRequestResult(request, envelope);
      return envelope;
    } catch (cause) {
      const code = cause instanceof TrussSolveError ? cause.code : "truss-solve-failed";
      return {
        ...base,
        status: "failed",
        diagnostics: [{
          code,
          severity: "error",
          message: cause instanceof Error ? cause.message : "Unknown truss solver failure."
        }]
      };
    }
  }
}
