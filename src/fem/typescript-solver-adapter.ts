/**
 * Reference TypeScript adapter for the current 2D continuum FEM kernels.
 * Results are normalized into the language-neutral solver contract.
 */
import type { PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import { Q4ResourceLimitError, solveCSTWithManagedSolver, solveQ4WithManagedSolver } from "./solver-manager";
import { CSTResourceLimitError } from "./cst-resource-budget";
import { Q4_DEFAULT_WORKING_SET_BUDGET_BYTES } from "./q4-resource-budget";
import { q4ShapeFunctions } from "./q4-element";
import { computeQ8ElementMatrices, evaluateQ8ElementStateAtNaturalPoint, q8ShapeFunctions } from "./q8-element";
import { solveQ8_2D } from "./q8-global";
import { computePlanarContinuumForceBalanceMetrics } from "./equilibrium";
import {
  isSolverRequestSupported, validateSolverRequest,
  type SolverCapabilities, type SolverEngineAdapter, type SolverRequest,
  type SolverResultEnvelope, type SolverResultData, type SolverStressValue
} from "./solver-contract";

const ENGINE_ID = "typescript-fem-continuum";
const ENGINE_VERSION = "0.1.0";

export class TypeScriptContinuumSolverAdapter implements SolverEngineAdapter {
  readonly capabilities: SolverCapabilities = {
    engineId: ENGINE_ID,
    engineVersion: ENGINE_VERSION,
    contractVersions: [1],
    dimensions: [2],
    elementFamilies: ["cst-2d", "q4-2d", "q8-2d"],
    formulations: ["plane-stress", "plane-strain"],
    elementFormulations: ["standard", "pian-sumihara", "eas5"],
    solverAlgorithms: {
      "cst-2d": ["dense-direct", "sparse-pcg"],
      "q4-2d": ["dense-direct", "sparse-pcg", "sparse-direct"],
      "q8-2d": ["sparse-direct"]
    },
    analysisTypes: ["linear-static"],
    matrixClasses: ["spd"],
    maxDof: 10_000,
    maxMemoryBytes: Q4_DEFAULT_WORKING_SET_BUDGET_BYTES,
    quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
    experimental: true
  };

  async solve(request: SolverRequest): Promise<SolverResultEnvelope> {
    validateSolverRequest(request);
    const compatibility = isSolverRequestSupported(request, this.capabilities);
    if (!compatibility.supported) {
      return {
        contractVersion: 1,
        requestId: request.requestId,
        modelId: request.model.modelId,
        engine: { engineId: ENGINE_ID, engineVersion: ENGINE_VERSION },
        status: "failed",
        diagnostics: compatibility.reasons.map(reason => ({
          code: "unsupported-capability",
          severity: "error" as const,
          message: reason === "solver-algorithm:sparse-direct-lu"
            ? "sparse-direct-lu is available only through the explicit experimental Rust Q4 bridge; the TypeScript continuum engine cannot execute this algorithm."
            : `TypeScript continuum engine does not support request requirement: ${reason}.`
        }))
      };
    }

    try {
    const startedAt = Date.now();
    const analysis = request.model.analysis;
    let data: SolverResultData;
    if (analysis.elementFamily === "cst-2d") {
      const model = request.model.model as PlaneStressCSTModel;
      const preferences = request.solverPreferences;
      const algorithm = preferences?.algorithm ?? "automatic";
      if (algorithm === "sparse-direct-lu") {
        throw new Error("sparse-direct-lu is an experimental Rust Q4-only algorithm and is not supported by the TypeScript CST engine.");
      }
      if (algorithm === "sparse-direct") {
        throw new Error("CST supports dense-direct and sparse-pcg; sparse-direct is Q4-only.");
      }
      const backend = algorithm === "dense-direct" ? "dense"
        : algorithm === "sparse-pcg" ? "sparse" : "auto";
      const result = solveCSTWithManagedSolver(model, analysis.formulation, {
        backend,
        sparseTolerance: request.tolerances.relativeResidual,
        cstMaxMemoryBytes: Math.min(
          request.resourceLimits.maxMemoryBytes ?? this.capabilities.maxMemoryBytes!,
          this.capabilities.maxMemoryBytes!
        )
      });
      const stresses: SolverStressValue[] = Object.entries(result.elements).map(([elementId, state]) => {
        const element = model.elements.find(item => item.id === elementId)!;
        const nodes = element.nodes.map(id => model.nodes.find(node => node.id === id)!);
        return {
          entityId: elementId,
          location: "gauss-point",
          position: {
            x: nodes.reduce((sum, node) => sum + node.x, 0) / 3,
            y: nodes.reduce((sum, node) => sum + node.y, 0) / 3
          },
          components: {
            xx: state.stress.sx, yy: state.stress.sy, zz: state.stress.sz ?? 0,
            xy: state.stress.txy
          }
        };
      });
      const strains = Object.entries(result.elements).map(([entityId, state]) => ({
        entityId, location: "gauss-point" as const,
        components: { xx: state.strain.ex, yy: state.strain.ey, xy: state.strain.gammaXY }
      }));
      const forceBalanceReference = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance).referenceForce;
      data = normalizeResult({ ...result, forceBalanceReference }, stresses, strains, request, startedAt);
      data.elementResults = Object.entries(result.elements).map(([entityId, state]) => {
        const element = model.elements.find(item => item.id === entityId)!;
        const nodes = element.nodes.map(id => model.nodes.find(node => node.id === id)!);
        const position = {
          x: nodes.reduce((sum, node) => sum + node.x, 0) / 3,
          y: nodes.reduce((sum, node) => sum + node.y, 0) / 3
        };
        return {
          entityId,
          measure: state.area,
          integrationPoints: [{
            naturalCoordinates: { r: 1 / 3, s: 1 / 3 },
            jacobianDeterminant: (nodes[1].x - nodes[0].x) * (nodes[2].y - nodes[0].y)
              - (nodes[2].x - nodes[0].x) * (nodes[1].y - nodes[0].y),
            position,
            stress: {
              xx: state.stress.sx, yy: state.stress.sy,
              zz: state.stress.sz ?? 0, xy: state.stress.txy
            },
            strain: {
              xx: state.strain.ex, yy: state.strain.ey, xy: state.strain.gammaXY
            },
            equivalentStress: state.vonMises
          }]
        };
      });
      data.solverSelection = result.solverSelection;
    } else if (analysis.elementFamily === "q4-2d") {
      if (analysis.elementFormulation === "bbar") {
        throw new Error("TypeScript Q4 does not implement B-bar; use an engine that declares B-bar capability.");
      }
      const model = request.model.model as PlaneStressQ4Model;
      const preferences = request.solverPreferences;
      const algorithm = preferences?.algorithm ?? "automatic";
      if (algorithm === "sparse-direct-lu") {
        throw new Error("sparse-direct-lu is available only through the explicit experimental Rust Q4 bridge, not the TypeScript continuum engine.");
      }
      const backend = algorithm === "dense-direct" ? "dense"
        : algorithm === "automatic" ? "auto" : "sparse";
      const result = solveQ4WithManagedSolver(model, analysis.formulation, {
        backend,
        sparseTolerance: request.tolerances.relativeResidual,
        q4LinearSolver: algorithm === "sparse-direct" ? "sparse-direct"
          : algorithm === "sparse-pcg" ? "pcg" : undefined,
        q4Ordering: algorithm === "sparse-direct" ? preferences?.ordering ?? "rcm" : undefined,
        q4ElementFormulation: analysis.elementFormulation ?? "standard",
        q4MaxMemoryBytes: Math.min(
          request.resourceLimits.maxMemoryBytes ?? this.capabilities.maxMemoryBytes!,
          this.capabilities.maxMemoryBytes!
        )
      });
      const stresses: SolverStressValue[] = [];
      const strains: SolverResultData["strains"] = [];
      const elementResults: NonNullable<SolverResultData["elementResults"]> = [];
      for (const [elementId, state] of Object.entries(result.elements)) {
        const element = model.elements.find(item => item.id === elementId)!;
        const nodes = element.nodes.map(id => model.nodes.find(node => node.id === id)!);
        const integrationPoints = state.integrationPoints.map(point => {
          const shape = q4ShapeFunctions(point.xi, point.eta);
          const position = nodes.reduce((sum, node, index) => ({
            x: sum.x + shape[index] * node.x,
            y: sum.y + shape[index] * node.y
          }), { x: 0, y: 0 });
          const stress = {
            xx: point.stress.sx, yy: point.stress.sy, zz: point.stress.sz, xy: point.stress.txy
          };
          const strain = {
            xx: point.strain.ex, yy: point.strain.ey, xy: point.strain.gammaXY
          };
          stresses.push({
            entityId: elementId, location: "gauss-point", position,
            components: stress
          });
          strains!.push({ entityId: elementId, location: "gauss-point", components: strain });
          return {
            naturalCoordinates: { xi: point.xi, eta: point.eta },
            jacobianDeterminant: point.determinantJ,
            position, stress, strain, equivalentStress: point.vonMises
          };
        });
        elementResults.push({ entityId: elementId, measure: state.area, integrationPoints });
      }
      const forceBalanceReference = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance).referenceForce;
      data = normalizeResult({ ...result, forceBalanceReference }, stresses, strains!, request, startedAt);
      data.elementResults = elementResults;
      data.elementFormulation = result.elementFormulation;
      data.solverSelection = result.solverSelection;
      if ("solver" in result && result.solver) data.solverDetails = result.solver;
    } else if (analysis.elementFamily === "q8-2d") {
      const model = request.model.model as Q8Model2D;
      const preferences = request.solverPreferences;
      const algorithm = preferences?.algorithm ?? "automatic";
      if (algorithm !== "automatic" && algorithm !== "sparse-direct") throw new Error("Q8 currently supports sparse-direct Cholesky only.");
      const integrationOrder = analysis.integrationOrder ?? 3;
      const boundaryIntegrationOrder = analysis.boundaryIntegrationOrder ?? 3;
      const ordering = preferences?.ordering ?? "rcm";
      const allowUncertainJacobian = analysis.allowUncertainJacobian ?? false;
      const result = solveQ8_2D(model, analysis.formulation, {
        integrationOrder, boundaryIntegrationOrder, ordering,
        maxDof: request.resourceLimits.maxDof, allowUncertainJacobian
      });
      const stresses: SolverStressValue[] = [];
      const strains: NonNullable<SolverResultData["strains"]> = [];
      const elementResults: NonNullable<SolverResultData["elementResults"]> = [];
      const nodeById = new Map(model.nodes.map(node => [node.id, node]));
      for (const element of model.elements) {
        const nodes = element.nodes.map(id => nodeById.get(id)!) as [
          Q8Model2D["nodes"][number], Q8Model2D["nodes"][number], Q8Model2D["nodes"][number], Q8Model2D["nodes"][number],
          Q8Model2D["nodes"][number], Q8Model2D["nodes"][number], Q8Model2D["nodes"][number], Q8Model2D["nodes"][number]
        ];
        const material = model.materials.find(item => item.id === element.material)!;
        const displacement = element.nodes.flatMap(id => {
          const value = result.displacement[id];
          return [value.ux, value.uy];
        }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
        const matrices = computeQ8ElementMatrices(nodes, material, analysis.formulation, integrationOrder, { allowUncertainJacobian });
        const integrationPoints = matrices.integrationPoints.map(point => {
          const state = evaluateQ8ElementStateAtNaturalPoint(nodes, material, displacement, point.xi, point.eta, analysis.formulation);
          const shape = q8ShapeFunctions(point.xi, point.eta);
          const position = nodes.reduce((sum, node, index) => ({
            x: sum.x + shape[index] * node.x, y: sum.y + shape[index] * node.y
          }), { x: 0, y: 0 });
          const stress = { xx: state.stress.sx, yy: state.stress.sy, zz: state.stress.sz, xy: state.stress.txy };
          const strain = { xx: state.strain.ex, yy: state.strain.ey, xy: state.strain.gammaXY };
          stresses.push({ entityId: element.id, location: "gauss-point", position, components: stress });
          strains.push({ entityId: element.id, location: "gauss-point", components: strain });
          return { naturalCoordinates: { xi: point.xi, eta: point.eta }, jacobianDeterminant: point.determinantJ, position, stress, strain, equivalentStress: state.vonMises };
        });
        elementResults.push({ entityId: element.id, measure: matrices.area, integrationPoints });
      }
      data = normalizeResult({ ...result, forceBalanceReference: result.forceBalanceReference, solver: { method: result.solver.method, iterations: 0, relativeResidual: result.solver.relativeResidual } }, stresses, strains, request, startedAt);
      data.elementResults = elementResults;
      data.solverDetails = {
        method: "sparse-direct-cholesky", iterations: 0, relativeResidual: result.solver.relativeResidual,
        preconditionerShift: 0, factorNonzeros: result.solver.factorNonzeros, ordering,
        requestedPreconditioner: "auto", fallbackReason: null
      };
    } else {
      throw new Error("The TypeScript continuum adapter received an unsupported element family.");
    }
    const converged = data.solverDiagnostics.converged;
    return {
      contractVersion: 1,
      requestId: request.requestId,
      modelId: request.model.modelId,
      engine: { engineId: ENGINE_ID, engineVersion: ENGINE_VERSION },
      status: converged ? "completed" : "failed",
      results: data,
      diagnostics: converged ? [] : [{
        code: "acceptance-tolerance-not-met",
        severity: "error",
        message: "The computed result did not meet the requested residual or force-balance tolerance."
      }]
    };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unknown numerical solver failure.";
      const normalizedMessage = message.toLowerCase();
      const q4ResourceLimit = cause instanceof Q4ResourceLimitError;
      const cstResourceLimit = cause instanceof CSTResourceLimitError;
      const resourceLimit = q4ResourceLimit || cstResourceLimit;
      const code = q4ResourceLimit ? "q4-resource-limit"
        : cstResourceLimit ? "cst-resource-limit"
        : /singular|ill.conditioned|rigid.body|underconstrained|unconstrained|insufficient restraint/.test(normalizedMessage)
          ? "singular-or-underconstrained-model"
          : "solver-execution-failed";
      return {
        contractVersion: 1,
        requestId: request.requestId,
        modelId: request.model.modelId,
        engine: { engineId: ENGINE_ID, engineVersion: ENGINE_VERSION },
        status: resourceLimit ? "resource-limit" : "failed",
        diagnostics: [{
          code,
          severity: "error",
          message
        }]
      };
    }
  }
}

function normalizeResult(
  result: {
    displacement: Record<string, { ux: number; uy: number }>;
    reactions: Record<string, { rx: number; ry: number }>;
    freeDofResidual: number;
    forceBalance: { x: number; y: number; resultant: number };
    forceBalanceReference?: number;
    momentBalance: { appliedMoment: number; nodalResidualMoment: number; residual: number };
    solverSelection?: SolverResultData["solverSelection"];
    solver?: { method: string; iterations: number; relativeResidual: number };
  },
  stresses: SolverStressValue[],
  strains: NonNullable<SolverResultData["strains"]>,
  request: SolverRequest,
  startedAt: number
): SolverResultData {
  const displacementEntries = Object.entries(result.displacement);
  const reactionEntries = Object.entries(result.reactions);
  const reactionScale = Math.max(1, reactionEntries.reduce((sum, [, value]) => sum + Math.hypot(value.rx, value.ry), 0));
  const reactionMagnitude = reactionEntries.reduce(
    (sum, [, value]) => sum + Math.hypot(value.rx, value.ry), 0
  );
  // If no external load was applied (e.g. an affine prescribed-displacement
  // patch), use the self-equilibrated support-reaction magnitude as the
  // reference scale rather than dividing a round-off residual by zero.
  const forceBalanceReference = result.forceBalanceReference !== undefined
    ? (result.forceBalanceReference > 0 ? result.forceBalanceReference : reactionMagnitude)
    : reactionScale;
  const relativeForceImbalance = forceBalanceReference > 0
    ? result.forceBalance.resultant / forceBalanceReference
    : (result.forceBalance.resultant === 0 ? 0 : Number.MAX_SAFE_INTEGER);
  const relativeResidual = result.solver?.relativeResidual
    ?? result.freeDofResidual / reactionScale;
  const runtimeMs = Math.max(0, Date.now() - startedAt);
  const absoluteResidual = result.freeDofResidual;
  return {
    displacements: request.quantities.includes("displacement")
      ? displacementEntries.map(([entityId, value]) => ({ entityId, ux: value.ux, uy: value.uy })) : undefined,
    reactions: request.quantities.includes("reaction")
      ? reactionEntries.map(([entityId, value]) => ({ entityId, rx: value.rx, ry: value.ry })) : undefined,
    stresses: request.quantities.includes("stress") ? stresses : undefined,
    strains: request.quantities.includes("strain") ? strains : undefined,
    equilibrium: request.quantities.includes("equilibrium") ? {
      forceResidualN: result.forceBalance.resultant,
      forceBalanceReferenceN: forceBalanceReference,
      forceResidualComponentsN: { x: result.forceBalance.x, y: result.forceBalance.y },
      momentResidualNm: result.momentBalance.residual,
      momentBalance: {
        appliedMomentNm: result.momentBalance.appliedMoment,
        nodalResidualMomentNm: result.momentBalance.nodalResidualMoment,
        residualNm: result.momentBalance.residual
      },
      relativeForceImbalance
    } : undefined,
    solverDiagnostics: {
      ...(result.solverSelection?.resourceBudget ? {
        estimatedMemoryBytes: result.solverSelection.resourceBudget.estimatedWorkingSetBytes,
        memoryEstimateMethod: result.solverSelection.resourceBudget.estimateMethod
      } : {}),
      matrixClass: "spd",
      matrixClassBasis: "formulation-assumption",
      method: result.solver?.method ?? "dense-scaled-pivoting",
      relativeResidual,
      absoluteResidual,
      iterations: result.solver?.iterations ?? 0,
      runtimeMs,
      converged: relativeResidual <= request.tolerances.relativeResidual
        && relativeForceImbalance <= request.tolerances.forceBalanceRelative
        && (request.tolerances.absoluteResidual === undefined || absoluteResidual <= request.tolerances.absoluteResidual),
      stopReason: relativeResidual > request.tolerances.relativeResidual
        ? "relative-residual-tolerance"
        : relativeForceImbalance > request.tolerances.forceBalanceRelative
          ? "force-balance-tolerance"
          : request.tolerances.absoluteResidual !== undefined && absoluteResidual > request.tolerances.absoluteResidual
            ? "absolute-residual-tolerance" : undefined
    }
  };
}
