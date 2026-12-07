import { describe, expect, it, vi } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import type { SolverEngineAdapter, SolverRequest, SolverResultEnvelope } from "./solver-contract";
import { SOLVER_CONTRACT_VERSION } from "./solver-contract";
import { createCivilSolverRegistry, executeSolverRequest } from "./solver-orchestrator";
import { SolverEngineRegistry } from "./solver-registry";
import { TypeScriptContinuumSolverAdapter } from "./typescript-solver-adapter";
import { RustQ4WasmSolverAdapter } from "./rust-q4-wasm-adapter";

const model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"] as [string, string, string, string], material: "steel" }],
  loads: [],
  supports: [
    { node: "A", ux: 0, uy: 0 }, { node: "B", ux: 1e-4, uy: 0 },
    { node: "C", ux: 1e-4, uy: -1e-4 }, { node: "D", ux: 0, uy: -1e-4 }
  ]
};

const request: SolverRequest = {
  requestId: "orchestrator-q4-patch",
  model: {
    contractVersion: SOLVER_CONTRACT_VERSION,
    modelId: "orchestrator-patch",
    units: "SI",
    analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
    model
  },
  quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 8 }
};

function makeAdapter(
  engineId: string,
  solve: (input: SolverRequest) => Promise<SolverResultEnvelope>
): SolverEngineAdapter {
  const base = new TypeScriptContinuumSolverAdapter();
  return {
    capabilities: { ...base.capabilities, engineId, experimental: false },
    solve
  };
}

describe("solver engine registry and orchestrator", () => {
  it("keeps experimental engines opt-in and reports why no engine was selected", () => {
    const registry = createCivilSolverRegistry();
    const defaultDecision = registry.select(request);
    expect(defaultDecision.selectedEngineId).toBeUndefined();
    expect(defaultDecision.status).toBe("experimental-opt-in-required");
    expect(defaultDecision.candidates[0].reasons).toContain("experimental-engine-not-enabled");

    const optedIn = registry.select(request, { allowExperimental: true });
    expect(optedIn.selectedEngineId).toBe("typescript-fem-continuum");
  });

  it("requires opt-in for an experimental model capability even when the registered engine is not experimental", () => {
    const registry = new SolverEngineRegistry();
    const solve = vi.fn(async (): Promise<SolverResultEnvelope> => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: request.requestId,
      modelId: request.model.modelId,
      engine: { engineId: "stable-test-engine", engineVersion: "1.0.0" },
      status: "failed",
      diagnostics: []
    }));
    registry.register(makeAdapter("stable-test-engine", solve));
    const experimentalFormulationRequest: SolverRequest = {
      ...request,
      model: {
        ...request.model,
        analysis: {
          type: "linear-static",
          elementFamily: "q4-2d",
          formulation: "plane-stress",
          elementFormulation: "eas5"
        }
      } as SolverRequest["model"]
    };

    const blocked = registry.select(experimentalFormulationRequest);
    expect(blocked.selectedEngineId).toBeUndefined();
    expect(blocked.status).toBe("experimental-opt-in-required");
    expect(blocked.candidates[0].reasons).toContain("experimental-model-capability-not-enabled");
    expect(blocked.candidates[0].experimentalCapability).toBe(true);
    expect(blocked.candidates[0].experimental).toBe(false);

    const optedIn = registry.select(experimentalFormulationRequest, { allowExperimental: true });
    expect(optedIn.selectedEngineId).toBe("stable-test-engine");
  });

  it("blocks an experimental Q4 formulation before dispatch when explicit opt-in is absent", async () => {
    const registry = new SolverEngineRegistry();
    const solve = vi.fn(async (): Promise<SolverResultEnvelope> => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: request.requestId,
      modelId: request.model.modelId,
      engine: { engineId: "stable-test-engine", engineVersion: "1.0.0" },
      status: "failed",
      diagnostics: []
    }));
    registry.register(makeAdapter("stable-test-engine", solve));
    const experimentalRequest: SolverRequest = {
      ...request,
      model: {
        ...request.model,
        analysis: {
          type: "linear-static",
          elementFamily: "q4-2d",
          formulation: "plane-stress",
          elementFormulation: "eas5"
        }
      } as SolverRequest["model"]
    };
    const execution = await executeSolverRequest(registry, experimentalRequest);
    expect(execution.scopeAssessment.status).toBe("experimental");
    expect(execution.selection.status).toBe("experimental-opt-in-required");
    expect(execution.result.diagnostics[0].code).toBe("experimental-opt-in-required");
    expect(solve).not.toHaveBeenCalled();
  });

  it("returns a structured invalid-scope result without dispatching a solver", async () => {
    const registry = createCivilSolverRegistry();
    const execution = await executeSolverRequest(registry, {
      ...request,
      model: { ...request.model, analysis: undefined }
    } as unknown as SolverRequest);
    expect(execution.scopeAssessment.status).toBe("invalid");
    expect(execution.result.status).toBe("failed");
    expect(execution.result.diagnostics[0].code).toBe("invalid-analysis-scope");
  });

  it("executes a Q4 request through the selected TypeScript engine and preserves provenance", async () => {
    const registry = createCivilSolverRegistry();
    const execution = await executeSolverRequest(registry, request, { allowExperimental: true });
    expect(execution.selection.selectedEngineId).toBe("typescript-fem-continuum");
    expect(execution.selection.status).toBe("selected");
    expect(execution.scopeAssessment.status).toBe("implemented-case-bounded");
    expect(execution.result.status).toBe("completed");
    expect(execution.result.engine.engineId).toBe("typescript-fem-continuum");
    expect(execution.result.diagnostics[0]).toMatchObject({
      code: "solver-engine-selected",
      severity: "info"
    });
    expect(execution.result.results?.solverDiagnostics.converged).toBe(true);
    expect(execution.result.results?.solverDiagnostics.matrixClass).toBe("spd");
    expect(execution.result.results?.solverDiagnostics.matrixClassBasis).toBe("formulation-assumption");
  });

  it("returns a detailed Q4 resource-limit result before dispatch for a 128x128 mesh", async () => {
    const divisions = 128;
    const id = (i: number, j: number) => "N" + i + "_" + j;
    const nodes: PlaneStressQ4Model["nodes"] = Array.from({ length: (divisions + 1) ** 2 }, (_, index) => ({
      id: id(index % (divisions + 1), Math.floor(index / (divisions + 1))),
      x: (index % (divisions + 1)) / divisions,
      y: Math.floor(index / (divisions + 1)) / divisions
    }));
    const elements: PlaneStressQ4Model["elements"] = [];
    for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
      elements.push({ id: "Q" + elements.length, nodes: [id(i,j), id(i+1,j), id(i+1,j+1), id(i,j+1)], material: "steel" });
    }
    const supports = nodes.filter((_, index) => {
      const i = index % (divisions + 1), j = Math.floor(index / (divisions + 1));
      return i === 0 || i === divisions || j === 0 || j === divisions;
    }).map(node => ({ node: node.id, ux: 0, uy: 0 }));
    const largeRequest: SolverRequest = {
      ...request, requestId: "orchestrator-q4-resource-limit",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION, modelId: "orchestrator-q4-large", units: "SI",
        analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
        model: { ...model, nodes, elements, supports }
      },
      resourceLimits: { maxDof: nodes.length * 2 }
    };
    const execution = await executeSolverRequest(createCivilSolverRegistry(), largeRequest, {
      allowExperimental: true, engineId: "typescript-fem-continuum"
    });
    expect(execution.selection.selectedEngineId).toBeUndefined();
    expect(execution.result.status).toBe("resource-limit");
    expect(execution.result.diagnostics[0].code).toBe("q4-resource-limit");
    expect(execution.result.diagnostics[0].message).toMatch(/33282.*438199904/);
  });
  it("returns a structured unsupported-scope result without dispatching a solver", async () => {
    const registry = createCivilSolverRegistry();
    const execution = await executeSolverRequest(registry, {
      ...request,
      model: {
        ...request.model,
        analysis: { type: "modal", elementFamily: "q4-2d", formulation: "plane-stress" }
      }
    } as unknown as SolverRequest, { allowExperimental: true });
    expect(execution.scopeAssessment.status).toBe("unsupported");
    expect(execution.selection.status).toBe("unsupported");
    expect(execution.result.status).toBe("failed");
    expect(execution.result.diagnostics[0].code).toBe("unsupported-analysis-scope");
  });

  it("does not select a continuum engine for an algorithm it does not declare", async () => {
    const execution = await executeSolverRequest(createCivilSolverRegistry(), {
      ...request, solverPreferences: { algorithm: "sparse-direct-lu" }
    }, { allowExperimental: true, engineId: "typescript-fem-continuum" });
    expect(execution.selection.selectedEngineId).toBeUndefined();
    expect(execution.selection.status).toBe("unsupported");
    expect(execution.result.diagnostics[0].code).toBe("no-compatible-solver-engine");
    expect(execution.selection.candidates[0].reasons).toContain("solver-algorithm:sparse-direct-lu");
  });

  it("uses explicit engine selection and deterministic priority ordering", () => {
    const registry = new SolverEngineRegistry();
    const noop = vi.fn(async (): Promise<SolverResultEnvelope> => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: request.requestId,
      modelId: request.model.modelId,
      engine: { engineId: "unused", engineVersion: "1.0.0" },
      status: "failed",
      diagnostics: []
    }));
    registry.register(makeAdapter("z-engine", noop), { priority: 10 });
    registry.register(makeAdapter("a-engine", noop), { priority: 10 });
    expect(registry.select(request).selectedEngineId).toBe("a-engine");
    expect(registry.select(request, { engineId: "z-engine" }).selectedEngineId).toBe("z-engine");
    expect(registry.select(request, { engineId: "missing" }).selectedEngineId).toBeUndefined();
  });

  it("rejects duplicate engine IDs and invalid priorities", () => {
    const registry = new SolverEngineRegistry();
    const adapter = new TypeScriptContinuumSolverAdapter();
    registry.register(adapter);
    expect(() => registry.register(adapter)).toThrow(/already registered/);
    expect(() => registry.register(makeAdapter("bad-priority", vi.fn()), { priority: Number.NaN }))
      .toThrow(/priority must be finite/);
  });

  it("does not silently retry another engine after a numerical execution failure", async () => {
    const registry = new SolverEngineRegistry();
    const first = vi.fn(async () => {
      throw new Error("factorization failed");
    });
    const second = vi.fn(async (): Promise<SolverResultEnvelope> => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: request.requestId,
      modelId: request.model.modelId,
      engine: { engineId: "second", engineVersion: "0.1.0" },
      status: "failed",
      diagnostics: []
    }));
    registry.register(makeAdapter("first", first), { priority: 1 });
    registry.register(makeAdapter("second", second), { priority: 2 });
    const execution = await executeSolverRequest(registry, request);
    expect(execution.result.status).toBe("failed");
    expect(execution.result.diagnostics[0].code).toBe("solver-engine-execution-failed");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("rejects a completed response that omits converged solver diagnostics", async () => {
    const registry = new SolverEngineRegistry();
    const adapter = makeAdapter("malformed", async () => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: request.requestId,
      modelId: request.model.modelId,
      engine: { engineId: "malformed", engineVersion: "0.1.0" },
      status: "completed",
      diagnostics: []
    }));
    registry.register(adapter);
    const execution = await executeSolverRequest(registry, request);
    expect(execution.result.status).toBe("failed");
    expect(execution.result.diagnostics[0].code).toBe("invalid-solver-engine-response");
  });

  it("rejects a completed result whose matrix class is outside declared engine capabilities", async () => {
    const base = new TypeScriptContinuumSolverAdapter();
    const adapter = makeAdapter("matrix-class-mismatch", async input => {
      const result = await base.solve(input);
      if (result.status !== "completed" || !result.results) {
        return {
          ...result,
          engine: { engineId: "matrix-class-mismatch", engineVersion: base.capabilities.engineVersion }
        };
      }
      return {
        ...result,
        engine: { engineId: "matrix-class-mismatch", engineVersion: base.capabilities.engineVersion },
        results: {
          ...result.results,
          solverDiagnostics: {
            ...result.results.solverDiagnostics,
            matrixClass: "nonsymmetric"
          }
        }
      };
    });
    const registry = new SolverEngineRegistry();
    registry.register(adapter);
    const execution = await executeSolverRequest(registry, request);
    expect(execution.result.status).toBe("failed");
    expect(execution.result.diagnostics[0].code).toBe("invalid-solver-engine-response");
    expect(execution.result.diagnostics[0].message).toMatch(/matrix class.*declared capabilities/i);
  });

  it("rejects an invalid matrix-class evidence basis", async () => {
    const base = new TypeScriptContinuumSolverAdapter();
    const adapter = makeAdapter("invalid-matrix-class-basis", async input => {
      const result = await base.solve(input);
      if (result.status !== "completed" || !result.results) {
        return {
          ...result,
          engine: { engineId: "invalid-matrix-class-basis", engineVersion: base.capabilities.engineVersion }
        };
      }
      return {
        ...result,
        engine: { engineId: "invalid-matrix-class-basis", engineVersion: base.capabilities.engineVersion },
        results: {
          ...result.results,
          solverDiagnostics: {
            ...result.results.solverDiagnostics,
            matrixClassBasis: "formal-proof" as never
          }
        }
      };
    });
    const registry = new SolverEngineRegistry();
    registry.register(adapter);
    const execution = await executeSolverRequest(registry, request);
    expect(execution.result.status).toBe("failed");
    expect(execution.result.diagnostics[0].code).toBe("invalid-solver-engine-response");
    expect(execution.result.diagnostics[0].message).toMatch(/invalid matrix-class evidence basis/i);
  });

  it("rejects empty or invalid matrix-class capability declarations", () => {
    const base = new TypeScriptContinuumSolverAdapter();
    const empty: SolverEngineAdapter = {
      capabilities: { ...base.capabilities, engineId: "empty-matrix-classes", matrixClasses: [] },
      solve: base.solve.bind(base)
    };
    const invalid: SolverEngineAdapter = {
      capabilities: {
        ...base.capabilities,
        engineId: "invalid-matrix-class",
        matrixClasses: ["hermitian" as never]
      },
      solve: base.solve.bind(base)
    };
    const registry = new SolverEngineRegistry();
    expect(() => registry.register(empty)).toThrow(/valid matrix class capability/i);
    expect(() => registry.register(invalid)).toThrow(/valid matrix class capability/i);
  });
  it("keeps Rust Q4 experimental and lower priority while allowing explicit engine selection", () => {
    const registry = createCivilSolverRegistry();
    const defaultOptIn = registry.select(request, { allowExperimental: true });
    expect(defaultOptIn.selectedEngineId).toBe("typescript-fem-continuum");

    const withoutRustOptIn = registry.select(request, { engineId: "rust-faer-q4" });
    expect(withoutRustOptIn.selectedEngineId).toBeUndefined();
    expect(withoutRustOptIn.status).toBe("experimental-opt-in-required");

    const explicitRustOptIn = registry.select(request, {
      engineId: "rust-faer-q4",
      allowExperimental: true
    });
    expect(explicitRustOptIn.selectedEngineId).toBe("rust-faer-q4");
    expect(explicitRustOptIn.status).toBe("selected");
    expect(explicitRustOptIn.candidates[0].experimental).toBe(true);
    const luRequest = { ...request, solverPreferences: { algorithm: "sparse-direct-lu" as const } };
    expect(registry.select(luRequest, {
      engineId: "rust-faer-q4",
      allowExperimental: true
    }).selectedEngineId).toBe("rust-faer-q4");
  });

  it("dispatches an explicitly selected Rust Q4 adapter through the common orchestrator contract", async () => {
    const bridge = vi.fn(async (input: SolverRequest) => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: input.requestId,
      modelId: input.model.modelId,
      engine: { engineId: "rust-faer-q4", engineVersion: "0.1.0" },
      status: "completed",
      results: {
        solverDiagnostics: {
          method: "faer-sparse-llt",
          matrixClass: "spd",
          matrixClassBasis: "factorization-observed",
          relativeResidual: 1e-12,
          absoluteResidual: 1e-9,
          runtimeMs: 2,
          converged: true
        }
      },
      diagnostics: []
    } as unknown as SolverResultEnvelope));
    const registry = new SolverEngineRegistry();
    registry.register(new RustQ4WasmSolverAdapter(bridge));
    const execution = await executeSolverRequest(registry, {
      ...request,
      solverPreferences: { algorithm: "sparse-direct" }
    }, {
      engineId: "rust-faer-q4",
      allowExperimental: true
    });

    expect(bridge).toHaveBeenCalledTimes(1);
    expect(bridge).toHaveBeenCalledWith(expect.objectContaining({
      requestId: request.requestId,
      solverPreferences: { algorithm: "sparse-direct" }
    }));
    expect(execution.selection.selectedEngineId).toBe("rust-faer-q4");
    expect(execution.scopeAssessment.status).toBe("implemented-case-bounded");
    expect(execution.result.status).toBe("completed");
    expect(execution.result.engine.engineId).toBe("rust-faer-q4");
    expect(execution.result.diagnostics[0].code).toBe("solver-engine-selected");
  });

  it("does not advertise Rust Q4 for plane strain or non-standard element formulations", () => {
    const registry = createCivilSolverRegistry();
    const planeStrainRequest = {
      ...request,
      model: {
        ...request.model,
        analysis: {
          ...request.model.analysis,
          formulation: "plane-strain",
          elementFormulation: "bbar"
        }
      }
    } as unknown as SolverRequest;
    const selection = registry.select(planeStrainRequest, {
      engineId: "rust-faer-q4",
      allowExperimental: true
    });
    expect(selection.selectedEngineId).toBeUndefined();
    expect(selection.status).toBe("unsupported");
    expect(selection.candidates[0].reasons).toContain("formulation");
  });

});
