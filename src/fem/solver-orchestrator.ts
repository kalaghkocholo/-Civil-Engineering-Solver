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
import { RustQ4WasmSolverAdapter } from "./rust-q4-wasm-adapter";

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

export async function executeSolverRequest(
  registry: SolverEngineRegistry,
  request: SolverRequest,
  options: SolverEngineSelectionOptions = {}
): Promise<SolverExecution> {
  const scopeAssessment = assessSolverModelScope((request as unknown as { model?: unknown })?.model);
  if (scopeAssessment.status === "unsupported") {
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
      result: failedResult(safeRequest, ORCHESTRATOR_ENGINE, "unsupported-analysis-scope",
        scopeAssessment.message + " Requirements: " + scopeAssessment.reasons.join(", "))
    };
  }

  validateSolverRequest(request);
  const selection = registry.select(request, options);
  if (!selection.selectedEngineId) {
    const code = selection.status === "experimental-opt-in-required"
      ? "experimental-engine-opt-in-required"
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
