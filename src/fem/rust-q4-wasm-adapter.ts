/**
 * Explicitly opt-in adapter for the experimental Rust/WASM Q4 engine.
 *
 * The production registry keeps TypeScript ahead of Rust for ordinary requests.
 * Rust is selectable by engine ID; as an experimental engine it still requires
 * allowExperimental=true. The adapter exposes only the verified plane-stress/standard-Q4 path.
 */
import {
  SOLVER_CONTRACT_VERSION,
  isSolverRequestSupported,
  validateSolverRequest,
  type SolverCapabilities,
  type SolverEngineAdapter,
  type SolverRequest,
  type SolverResultEnvelope
} from "./solver-contract";
import { solveQ4WithRustWasm } from "./rust-q4-wasm";
import { assessQ4ResourceBudget, Q4_DEFAULT_WORKING_SET_BUDGET_BYTES } from "./q4-resource-budget";
import type { PlaneStressQ4Model } from "../domain/model";

const ENGINE_ID = "rust-faer-q4";
const ENGINE_VERSION = "0.1.0";

export type RustQ4WasmSolve = (request: SolverRequest) => Promise<SolverResultEnvelope>;

export class RustQ4WasmSolverAdapter implements SolverEngineAdapter {
  readonly capabilities: SolverCapabilities = {
    engineId: ENGINE_ID,
    engineVersion: ENGINE_VERSION,
    contractVersions: [SOLVER_CONTRACT_VERSION],
    dimensions: [2],
    elementFamilies: ["q4-2d"],
    formulations: ["plane-stress"],
    elementFormulations: ["standard"],
    solverAlgorithms: {
      "q4-2d": ["sparse-direct", "sparse-direct-lu"]
    },
    analysisTypes: ["linear-static"],
    matrixClasses: ["spd", "unknown"],
    maxDof: 10_000,
    maxRuntimeMs: 60_000,
    maxMemoryBytes: Q4_DEFAULT_WORKING_SET_BUDGET_BYTES,
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    experimental: true
  };

  constructor(private readonly execute: RustQ4WasmSolve = solveQ4WithRustWasm) {}

  async solve(request: SolverRequest): Promise<SolverResultEnvelope> {
    validateSolverRequest(request);
    const compatibility = isSolverRequestSupported(request, this.capabilities);
    if (!compatibility.supported) {
      return {
        contractVersion: SOLVER_CONTRACT_VERSION,
        requestId: request.requestId,
        modelId: request.model.modelId,
        engine: { engineId: ENGINE_ID, engineVersion: ENGINE_VERSION },
        status: "failed",
        diagnostics: compatibility.reasons.map(reason => ({
          code: "unsupported-capability",
          severity: "error" as const,
          message: `Rust Q4 WASM adapter does not support request requirement: ${reason}.`
        }))
      };
    }

    if (request.solverPreferences?.ordering !== undefined) {
      return {
        contractVersion: SOLVER_CONTRACT_VERSION,
        requestId: request.requestId,
        modelId: request.model.modelId,
        engine: { engineId: ENGINE_ID, engineVersion: ENGINE_VERSION },
        status: "failed",
        diagnostics: [{
          code: "unsupported-capability",
          severity: "error",
          message: "Rust Q4 WASM does not expose a solver ordering override."
        }]
      };
    }

    const algorithm = request.solverPreferences?.algorithm === "sparse-direct-lu"
      ? "sparse-direct-lu" as const : "sparse-direct" as const;
    const resourceBudget = assessQ4ResourceBudget(
      request.model.model as PlaneStressQ4Model,
      algorithm === "sparse-direct-lu" ? "sparse-direct-lu" : "sparse-direct-llt",
      {
        maxDof: this.capabilities.maxDof,
        maxMemoryBytes: Math.min(
          request.resourceLimits.maxMemoryBytes ?? this.capabilities.maxMemoryBytes!,
          this.capabilities.maxMemoryBytes!
        ),
        measurementCoverage: "preflight-plus-wasm-linear-memory-after-solve"
      }
    );
    if (resourceBudget.status !== "within-budget") {
      const reasons = [
        !resourceBudget.dofWithinLimit
          ? "total DOFs " + resourceBudget.totalDofs + " exceed the engine limit " + resourceBudget.configuredMaxDof
          : undefined,
        !resourceBudget.memoryWithinLimit
          ? "estimated working set " + resourceBudget.estimatedWorkingSetBytes
            + " bytes exceeds memory budget " + resourceBudget.configuredMemoryBudgetBytes + " bytes"
          : undefined
      ].filter(Boolean);
      return {
        contractVersion: SOLVER_CONTRACT_VERSION,
        requestId: request.requestId,
        modelId: request.model.modelId,
        engine: { engineId: ENGINE_ID, engineVersion: ENGINE_VERSION },
        status: "resource-limit",
        diagnostics: [{
          code: "q4-resource-limit",
          severity: "error",
          message: "Rust Q4 resource preflight rejected the solve before Worker transfer: " + reasons.join("; ") + "."
        }]
      };
    }

    const result = await this.execute(request);
    if (!result.results) return result;
    return {
      ...result,
      results: {
        ...result.results,
        solverSelection: {
          requestedBackend: "sparse",
          selectedBackend: "sparse",
          dofCount: resourceBudget.totalDofs,
          denseThreshold: 300,
          reason: "Rust faer sparse direct selected after algorithm-specific DOF and memory preflight.",
          resourceBudget
        }
      }
    };
  }
}
