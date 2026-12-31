/**
 * Top-level solver orchestration.
 *
 * Engine selection happens here; the selected engine remains responsible for
 * choosing its internal dense/sparse/direct/iterative numerical algorithm.
 */
import {
  SOLVER_CONTRACT_VERSION,
  assessSolverModelScope,
  validateSolverRequest,
  type SolverEngineAdapter,
  type SolverRequest,
  type SolverResultEnvelope,
  type SolverModelScopeAssessment
} from "./solver-contract";
import {
  SolverEngineRegistry,
  type SolverEngineSelection,
  type SolverEngineSelectionOptions
} from "./solver-registry";
import { TypeScriptContinuumSolverAdapter } from "./typescript-solver-adapter";
import { TypeScriptTrussSolverAdapter } from "./typescript-truss-solver-adapter";
import { validateTrussRequestResult } from "./truss-result-validator";
import { RustQ4WasmSolverAdapter } from "./rust-q4-wasm-adapter";
import type { PlaneStressQ4Model } from "../domain/model";
import { assessQ4ResourceBudget, Q4_DEFAULT_WORKING_SET_BUDGET_BYTES, Q4_DEFAULT_MAX_DENSE_DOF, Q4_DEFAULT_MAX_DIRECT_DOF, Q4_DEFAULT_MAX_TOTAL_DOF, type Q4ResourceAlgorithm } from "./q4-resource-budget";

export type SolverExecution = {
  scopeAssessment: SolverModelScopeAssessment;
  selection: SolverEngineSelection;
  result: SolverResultEnvelope;
};

const ORCHESTRATOR_ENGINE = {
  engineId: "civil-solver-orchestrator",
  engineVersion: "0.1.0"
} as const;

function failedResult(
  request: SolverRequest,
  engine: { engineId: string; engineVersion: string },
  code: string,
  message: string
): SolverResultEnvelope {
  return {
    contractVersion: SOLVER_CONTRACT_VERSION,
    requestId: request.requestId,
    modelId: request.model.modelId,
    engine,
    status: "failed",
    diagnostics: [{ code, severity: "error", message }]
  };
}

function validateEngineResult(
  result: SolverResultEnvelope,
  request: SolverRequest,
  adapter: SolverEngineAdapter
): void {
  const capabilities = adapter.capabilities;
  if (!result || typeof result !== "object"
    || result.contractVersion !== SOLVER_CONTRACT_VERSION
    || result.requestId !== request.requestId
    || result.modelId !== request.model.modelId
    || result.modelRevisionId !== request.model.modelRevisionId
    || result.engine?.engineId !== capabilities.engineId
    || result.engine?.engineVersion !== capabilities.engineVersion
    || !["completed", "failed", "cancelled", "resource-limit"].includes(result.status)
    || !Array.isArray(result.diagnostics)) {
    throw new Error("Solver engine returned an invalid or mismatched result envelope.");
  }
  if (result.status === "completed") {
    const diagnostics = result.results?.solverDiagnostics;
    if (!result.results || !diagnostics
      || typeof diagnostics.method !== "string" || !diagnostics.method.trim()
      || !Number.isFinite(diagnostics.relativeResidual) || diagnostics.relativeResidual < 0
      || !Number.isFinite(diagnostics.absoluteResidual) || diagnostics.absoluteResidual < 0
      || !Number.isFinite(diagnostics.runtimeMs) || diagnostics.runtimeMs < 0
      || diagnostics.converged !== true) {
      throw new Error("Solver engine marked a result completed without valid converged numerical diagnostics.");
    }
    const validMatrixClasses = ["spd", "symmetric-indefinite", "nonsymmetric", "unknown"];
    if (!validMatrixClasses.includes(diagnostics.matrixClass)
      || !capabilities.matrixClasses.includes(diagnostics.matrixClass)) {
      throw new Error(
        `Solver engine reported matrix class ${String(diagnostics.matrixClass)} outside its declared capabilities.`
      );
    }
    const validMatrixClassBases = [
      "formulation-assumption", "factorization-observed", "structural-verification", "unknown"
    ];
    if (diagnostics.matrixClassBasis !== undefined
      && !validMatrixClassBases.includes(diagnostics.matrixClassBasis)) {
      throw new Error("Solver engine reported an invalid matrix-class evidence basis.");
    }
  }
}

function preflightOversizedQ4Request(
  registry: SolverEngineRegistry, request: SolverRequest, options: SolverEngineSelectionOptions, selection: SolverEngineSelection
): SolverResultEnvelope | undefined {
  if (request.model.analysis.elementFamily !== "q4-2d") return undefined;
  const dofOnlyReasons = new Set(["engine-dof-capability", "request-dof-budget"]);
  const candidate = selection.candidates.find(item =>
    (options.engineId === undefined || item.engineId === options.engineId)
      && item.reasons.length > 0 && item.reasons.every(reason => dofOnlyReasons.has(reason))
  );
  if (!candidate) return undefined;
  const capabilities = registry.listCapabilities().find(item => item.engineId === candidate.engineId);
  if (!capabilities) return undefined;
  const rustEngine = capabilities.engineId === "rust-faer-q4";
  const requested = request.solverPreferences?.algorithm ?? "automatic";
  const dofCount = 2 * request.model.model.nodes.length;
  const algorithm: Q4ResourceAlgorithm | undefined = requested === "sparse-direct-lu"
    ? (rustEngine ? "sparse-direct-lu" : undefined)
    : requested === "sparse-direct"
      ? "sparse-direct-llt"
      : requested === "dense-direct"
        ? (rustEngine ? undefined : "dense-direct")
        : requested === "sparse-pcg"
          ? (rustEngine ? undefined : "sparse-pcg")
          : rustEngine ? "sparse-direct-llt" : (dofCount <= Q4_DEFAULT_MAX_DENSE_DOF ? "dense-direct" : "sparse-pcg");
  if (!algorithm) return undefined;
  const capabilityAlgorithm = algorithm === "sparse-direct-llt" ? "sparse-direct" : algorithm;
  const supportedAlgorithms = capabilities.solverAlgorithms?.["q4-2d"] ?? [];
  if (!supportedAlgorithms.includes(capabilityAlgorithm as typeof supportedAlgorithms[number])) return undefined;
  const algorithmDofLimit = algorithm === "dense-direct" ? Q4_DEFAULT_MAX_DENSE_DOF
    : algorithm === "sparse-direct-llt" ? capabilities.maxDof
      : algorithm === "sparse-direct-lu" ? capabilities.maxDof
        : Math.min(capabilities.maxDof, Q4_DEFAULT_MAX_TOTAL_DOF);
  const budget = assessQ4ResourceBudget(request.model.model as PlaneStressQ4Model, algorithm, {
    maxDof: Math.min(algorithmDofLimit, request.resourceLimits.maxDof),
    maxFreeDof: !rustEngine && algorithm === "sparse-direct-llt" ? Q4_DEFAULT_MAX_DIRECT_DOF : undefined,
    maxMemoryBytes: Math.min(
      request.resourceLimits.maxMemoryBytes ?? capabilities.maxMemoryBytes ?? Q4_DEFAULT_WORKING_SET_BUDGET_BYTES,
      capabilities.maxMemoryBytes ?? Q4_DEFAULT_WORKING_SET_BUDGET_BYTES
    )
  });
  if (budget.status === "within-budget") return undefined;
  const reasons = [
    !budget.totalDofWithinLimit
      ? "total DOFs " + budget.totalDofs + " exceed the selected engine/algorithm ceiling " + budget.configuredMaxDof
      : undefined,
    !budget.freeDofWithinLimit
      ? "free reduced DOFs " + budget.freeDofUpperBound + " exceed the selected sparse-direct ceiling " + budget.configuredMaxFreeDof
      : undefined,
    !budget.memoryWithinLimit
      ? "estimated working set " + budget.estimatedWorkingSetBytes + " bytes exceeds memory budget " + budget.configuredMemoryBudgetBytes + " bytes"
      : undefined
  ].filter(Boolean);
  return {
    contractVersion: SOLVER_CONTRACT_VERSION,
    requestId: request.requestId,
    modelId: request.model.modelId,
    engine: { engineId: capabilities.engineId, engineVersion: capabilities.engineVersion },
    status: "resource-limit",
    diagnostics: [{
      code: "q4-resource-limit", severity: "error",
      message: "Q4 resource preflight rejected the request before solver dispatch: " + reasons.join("; ") + "."
    }]
  };
}
export async function executeSolverRequest(
  registry: SolverEngineRegistry,
  request: SolverRequest,
  options: SolverEngineSelectionOptions = {}
): Promise<SolverExecution> {
  const scopeAssessment = assessSolverModelScope((request as unknown as { model?: unknown })?.model);
  if (scopeAssessment.status === "unsupported" || scopeAssessment.status === "invalid") {
    const raw = request as unknown as { requestId?: unknown; model?: { modelId?: unknown } };
    const safeRequest = {
      requestId: typeof raw?.requestId === "string" && raw.requestId.trim() ? raw.requestId : "unsupported-request",
      model: { modelId: typeof raw?.model?.modelId === "string" && raw.model.modelId.trim() ? raw.model.modelId : "unsupported-model" }
    } as SolverRequest;
    const selection: SolverEngineSelection = {
      candidates: [], allowExperimental: options.allowExperimental ?? false,
      requestedEngineId: options.engineId, status: "unsupported", reason: scopeAssessment.message
    };
    return {
      scopeAssessment, selection,
      result: failedResult(safeRequest, ORCHESTRATOR_ENGINE,
        scopeAssessment.status === "invalid" ? "invalid-analysis-scope" : "unsupported-analysis-scope",
        scopeAssessment.message + " Requirements: " + scopeAssessment.reasons.join(", "))
    };
  }

  validateSolverRequest(request);
  const selection = registry.select(request, options);
  const resourceLimitResult = preflightOversizedQ4Request(registry, request, options, selection);
  if (resourceLimitResult) return { scopeAssessment, selection, result: resourceLimitResult };
  if (!selection.selectedEngineId) {
    const code = selection.status === "experimental-opt-in-required"
      ? "experimental-opt-in-required"
      : selection.status === "engine-not-registered" ? "requested-engine-not-registered"
        : selection.status === "engine-disabled" ? "compatible-engine-disabled"
          : "no-compatible-solver-engine";
    return {
      scopeAssessment, selection,
      result: failedResult(request, ORCHESTRATOR_ENGINE, code, selection.reason)
    };
  }

  const adapter = registry.getAdapter(selection.selectedEngineId);
  if (!adapter) {
    return {
      scopeAssessment, selection,
      result: failedResult(request, ORCHESTRATOR_ENGINE, "solver-engine-unavailable",
        `Selected solver engine ${selection.selectedEngineId} is no longer registered.`)
    };
  }

  let engineResult: SolverResultEnvelope;
  try {
    engineResult = await adapter.solve(request);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown solver engine execution failure.";
    return {
      scopeAssessment, selection,
      result: failedResult(request, adapter.capabilities, "solver-engine-execution-failed", message)
    };
  }

  try {
    validateEngineResult(engineResult, request, adapter);
    if (request.model.analysis.elementFamily === "truss-2d") validateTrussRequestResult(request, engineResult);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Invalid solver engine response.";
    return {
      scopeAssessment, selection,
      result: failedResult(request, adapter.capabilities, "invalid-solver-engine-response", message)
    };
  }

  return {
    scopeAssessment, selection,
    result: {
      ...engineResult,
      diagnostics: [
        {
          code: "solver-engine-selected",
          severity: "info",
          message: `Selected ${adapter.capabilities.engineId} ${adapter.capabilities.engineVersion}. ${selection.reason}`
        },
        ...engineResult.diagnostics
      ]
    }
  };
}

/** Current Civil registry. Experimental engines require explicit opt-in; TypeScript remains the default continuum engine. */
export function createCivilSolverRegistry(): SolverEngineRegistry {
  const registry = new SolverEngineRegistry();
  registry.register(new TypeScriptTrussSolverAdapter(), { priority: 100 });
  registry.register(new TypeScriptContinuumSolverAdapter(), { priority: 100 });
  registry.register(new RustQ4WasmSolverAdapter(), { priority: 200 });
  return registry;
}
