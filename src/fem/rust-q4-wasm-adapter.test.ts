import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { SOLVER_CONTRACT_VERSION, type SolverRequest } from "./solver-contract";
import { RustQ4WasmSolverAdapter } from "./rust-q4-wasm-adapter";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
  loads: [],
  supports: [
    { node: "A", ux: 0, uy: 0 }, { node: "B", ux: 1e-4, uy: 0 },
    { node: "C", ux: 1e-4, uy: -1e-4 }, { node: "D", ux: 0, uy: -1e-4 }
  ]
};

const request: SolverRequest = {
  requestId: "rust-adapter-resource-test",
  model: {
    contractVersion: SOLVER_CONTRACT_VERSION, modelId: "rust-resource-patch", units: "SI",
    analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
    model
  },
  quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 100 }
};

describe("Rust Q4 adapter resource admission", () => {
  it("rejects an insufficient memory budget before transferring the request to the Worker", async () => {
    let calls = 0;
    const adapter = new RustQ4WasmSolverAdapter(async () => {
      calls++;
      throw new Error("Worker must not be invoked for a rejected resource budget.");
    });
    const result = await adapter.solve({
      ...request,
      resourceLimits: { ...request.resourceLimits, maxMemoryBytes: 1024 }
    });
    expect(result.status).toBe("resource-limit");
    expect(result.diagnostics[0]).toMatchObject({ code: "q4-resource-limit", severity: "error" });
    expect(result.diagnostics[0].message).toMatch(/before Worker transfer/);
    expect(calls).toBe(0);
  });

  it("attaches the algorithm-specific preflight assessment to successful Rust results", async () => {
    const adapter = new RustQ4WasmSolverAdapter(async current => ({
      contractVersion: SOLVER_CONTRACT_VERSION,
      requestId: current.requestId,
      modelId: current.model.modelId,
      engine: { engineId: "rust-faer-q4", engineVersion: "0.1.0" },
      status: "completed",
      results: {
        solverDiagnostics: {
          matrixClass: "spd", matrixClassBasis: "factorization-observed",
          method: "faer-sparse-llt", relativeResidual: 1e-12, absoluteResidual: 1e-12,
          runtimeMs: 1, estimatedMemoryBytes: 2_000_000,
          memoryEstimateMethod: "conservative-q4-preflight-estimate-v2",
          estimatedFactorNonzeros: 10, inputMatrixNonzeros: 8, estimatedFillRatio: 1.25,
          fillEstimateMethod: "min-degree-symmetric-graph-simulation-v1",
          conditionEstimate1: 2, conditionEstimateMethod: "hager-higham-1-norm-iterative-v1",
          peakWasmLinearMemoryBytes: 16 * 1024 * 1024, converged: true
        }
      },
      diagnostics: []
    }));
    const result = await adapter.solve(request);
    expect(result.status).toBe("completed");
    expect(result.results?.solverSelection?.resourceBudget).toMatchObject({
      algorithm: "sparse-direct-llt", status: "within-budget",
      measurementCoverage: "preflight-plus-wasm-linear-memory-after-solve"
    });
  });
});
