/**
 * Adapter for Civil's existing small-model 2D truss reference kernel.
 * The legacy dense kernel remains bounded to 300 DOFs and experimental.
 */
import type { Model } from "../domain/model";
import { MAX_DENSE_DOF, solveTruss2D } from "../solver";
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
      matrixClassBasis: "formulation-assumption",
          method: "dense-scaled-partial-pivoting",
          relativeResidual,
          absoluteResidual,
          runtimeMs,
          converged,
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

      return {
        ...base,
        status: converged ? "completed" : "failed",
        results: converged ? results : undefined,
        diagnostics: converged ? [] : [{
          code: "truss-solver-tolerance-not-met",
          severity: "error",
          message: `The truss solution did not meet the requested residual/equilibrium tolerances (relative residual ${relativeResidual}, relative force imbalance ${relativeForceImbalance}).`
        }]
      };
    } catch (cause) {
      return {
        ...base,
        status: "failed",
        diagnostics: [{
          code: "truss-solve-failed",
          severity: "error",
          message: cause instanceof Error ? cause.message : "Unknown truss solver failure."
        }]
      };
    }
  }
}
