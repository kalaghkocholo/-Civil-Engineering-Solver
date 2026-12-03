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
    maxMemoryBytes: 384 * 1024 * 1024,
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

    return this.execute(request);
  }
}
