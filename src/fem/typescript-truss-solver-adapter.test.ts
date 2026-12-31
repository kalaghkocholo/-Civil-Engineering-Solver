import { describe, expect, it } from "vitest";
import type { SolverRequest } from "./solver-contract";
import type { Model } from "../domain/model";
import { SOLVER_CONTRACT_VERSION } from "./solver-contract";
import { createCivilSolverRegistry, executeSolverRequest } from "./solver-orchestrator";
import { TypeScriptTrussSolverAdapter } from "./typescript-truss-solver-adapter";

const model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
  members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
  loads: [{ node: "B", fx: 10000, fy: 0 }],
  supports: [
    { node: "A", ux: true, uy: true },
    { node: "B", ux: false, uy: true }
  ]
};

const request: SolverRequest = {
  requestId: "truss-axial-bar",
  model: {
    contractVersion: SOLVER_CONTRACT_VERSION,
    modelId: "truss-axial-bar-model",
    units: "SI",
    analysis: { type: "linear-static", elementFamily: "truss-2d" },
    model
  },
  quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 4 }
};

describe("TypeScript truss solver contract adapter", () => {
  it("declares the legacy dense truss limits and keeps the engine experimental", () => {
    const adapter = new TypeScriptTrussSolverAdapter();
    expect(adapter.capabilities.engineId).toBe("typescript-truss-dense");
    expect(adapter.capabilities.maxDof).toBe(300);
    expect(adapter.capabilities.experimental).toBe(true);
  });

  it("returns displacement, reaction, axial stress/strain, energy and equilibrium in SI", async () => {
    const result = await new TypeScriptTrussSolverAdapter().solve(request);
    expect(result.status).toBe("completed");
    expect(result.results?.displacements?.find(item => item.entityId === "B")?.ux).toBeCloseTo(1e-5, 12);
    expect(result.results?.reactions?.find(item => item.entityId === "A")?.rx).toBeCloseTo(-10000, 6);
    expect(result.results?.stresses?.[0].components.xx).toBeCloseTo(1e6, 5);
    expect(result.results?.strains?.[0].components.xx).toBeCloseTo(5e-6, 12);
    expect(result.results?.strainEnergyJ).toBeCloseTo(0.05, 10);
    expect(result.results?.equilibrium?.forceResidualN).toBeLessThan(1e-8);
    expect(result.results?.equilibrium?.forceBalanceReferenceN).toBeCloseTo(10000, 8);
    expect(result.results?.equilibrium?.forceResidualComponentsN?.x).toBeCloseTo(0, 8);
    expect(result.results?.equilibrium?.forceResidualComponentsN?.y).toBeCloseTo(0, 8);
    expect(result.results?.equilibrium?.momentBalance?.appliedMomentNm).toBeCloseTo(0, 8);
    expect(result.results?.equilibrium?.momentBalance?.nodalResidualMomentNm).toBeCloseTo(0, 8);
    expect(result.results?.equilibrium?.momentBalance?.residualNm).toBeCloseTo(0, 8);
    expect(result.results?.solverDiagnostics.converged).toBe(true);
  });


  it("keeps relative force balance invariant under load scaling and fails outside small-displacement limits", async () => {
    const scales = [1e-6, 1e-3, 1, 1e3, 1e6];
    const observations = [];
    for (const scale of scales) {
      const scaledModel: Model = {
        ...model,
        loads: model.loads.map(load => ({
          ...load, fx: load.fx * scale, fy: load.fy * scale
        }))
      };
      const scaledRequest: SolverRequest = {
        ...request,
        requestId: `truss-scale-${scale}`,
        model: {
          contractVersion: SOLVER_CONTRACT_VERSION,
          modelId: `truss-scale-model-${scale}`,
          units: "SI",
          analysis: { type: "linear-static", elementFamily: "truss-2d" },
          model: scaledModel
        }
      };
      const result = await new TypeScriptTrussSolverAdapter().solve(scaledRequest);
      expect(result.status).toBe(scale === 1e6 ? "failed" : "completed");
      if (scale === 1e6) expect(result.diagnostics.map(item => item.code)).toEqual(["truss-small-displacement-invalid"]);
      const relative = result.results?.equilibrium?.relativeForceImbalance;
      expect(Number.isFinite(relative)).toBe(true);
      expect(relative!).toBeLessThanOrEqual(1e-10);
      observations.push({ scale, relativeForceImbalance: relative });
    }
    console.info("TRUSS_FORCE_BALANCE_SCALE_STUDY=" + JSON.stringify(observations));
  });

  it("is discoverable and selected by the common registry only with experimental opt-in", () => {
    const registry = createCivilSolverRegistry();
    expect(registry.select(request).selectedEngineId).toBeUndefined();
    expect(registry.select(request, { allowExperimental: true }).selectedEngineId)
      .toBe("typescript-truss-dense");
  });

  it("executes a truss request through the common orchestrator", async () => {
    const execution = await executeSolverRequest(createCivilSolverRegistry(), request, {
      allowExperimental: true
    });
    expect(execution.result.status).toBe("completed");
    expect(execution.result.engine.engineId).toBe("typescript-truss-dense");
    expect(execution.result.results?.solverDiagnostics.method).toBe("dense-jacobi-scaled-cholesky");
  });

  it("returns a normalized failure for unstable truss models", async () => {
    const unstable: SolverRequest = {
      ...request,
      requestId: "unstable-truss",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION,
        modelId: "unstable-truss-model",
        units: "SI",
        analysis: { type: "linear-static", elementFamily: "truss-2d" },
        model: { ...model, supports: [{ node: "A", ux: true, uy: false }] }
      }
    };
    const result = await new TypeScriptTrussSolverAdapter().solve(unstable);
    expect(result.status).toBe("failed");
    expect(result.diagnostics[0].code).toBe("truss-mechanism");
  });
});
