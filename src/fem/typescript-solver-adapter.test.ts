import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { TypeScriptContinuumSolverAdapter } from "./typescript-solver-adapter";
import { SOLVER_CONTRACT_VERSION, type SolverRequest } from "./solver-contract";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
  loads: [],
  supports: [
    { node: "A", ux: 0, uy: 0 },
    { node: "B", ux: 1e-4, uy: 0 },
    { node: "C", ux: 1e-4, uy: -1e-4 },
    { node: "D", ux: 0, uy: -1e-4 }
  ]
};

const request: SolverRequest = {
  requestId: "adapter-test-1",
  model: {
    contractVersion: SOLVER_CONTRACT_VERSION, modelId: "patch-1", units: "SI",
    analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
    model
  },
  quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 8 }
};

describe("TypeScript continuum engine adapter", () => {
  it("solves a Q4 patch and emits normalized contract results with Gauss-point metadata", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const result = await adapter.solve(request);
    expect(result.status).toBe("completed");
    expect(result.engine.engineId).toBe("typescript-fem-continuum");
    expect(result.results?.displacements).toHaveLength(4);
    expect(result.results?.reactions).toHaveLength(4);
    expect(result.results?.stresses).toHaveLength(4);
    expect(result.results?.stresses?.[0].location).toBe("gauss-point");
    expect(result.results?.solverDiagnostics.matrixClass).toBe("spd");
    expect(result.results?.solverDiagnostics.converged).toBe(true);
    expect(Number.isFinite(result.results?.solverDiagnostics.absoluteResidual)).toBe(true);
    expect(result.results?.equilibrium?.relativeForceImbalance).toBeLessThanOrEqual(1e-8);
  });

  it("returns explicit diagnostics for unsupported model families", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const trussRequest = {
      ...request,
      model: {
        ...request.model,
        analysis: { type: "linear-static", elementFamily: "truss-2d" },
        model: {
          nodes: [{ id: "T1", x: 0, y: 0 }, { id: "T2", x: 1, y: 0 }],
          members: [{ id: "bar", a: "T1", b: "T2", E: 200e9, A: 0.01 }],
          loads: [{ node: "T2", fx: 100, fy: 0 }],
          supports: [{ node: "T1", ux: true, uy: true }]
        }
      }
    } as unknown as SolverRequest;
    const result = await adapter.solve(trussRequest);
    expect(result.status).toBe("failed");
    expect(result.diagnostics[0].code).toBe("unsupported-capability");
    expect(result.results).toBeUndefined();
  });

  it("returns a failed result envelope for a physically unstable model instead of rejecting the promise", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const unstableRequest: SolverRequest = {
      ...request,
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION,
        modelId: "unstable-q4",
        units: "SI",
        analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
        model: { ...model, supports: [{ node: "A", ux: 0, uy: 0 }] }
      }
    };
    const result = await adapter.solve(unstableRequest);
    expect(result.status).toBe("failed");
    expect(result.results).toBeUndefined();
    expect(result.diagnostics[0].code).toBe("solver-execution-failed");
    expect(result.diagnostics[0].message.length).toBeGreaterThan(0);
  });

  it("returns an explicit failure envelope when actual DOFs exceed the declared resource budget", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const result = await adapter.solve({
      ...request, resourceLimits: { maxDof: 7 }
    });
    expect(result.status).toBe("failed");
    expect(result.diagnostics[0].message).toContain("request-dof-budget");
    expect(result.results).toBeUndefined();
  });
});
