import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import { restoreCSTWorkspaceResult, restoreQ8GlobalSolveResult } from "./solver-client";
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

function largeAffineQ4(divisions: number): PlaneStressQ4Model {
  const nodes: PlaneStressQ4Model["nodes"] = [];
  const elements: PlaneStressQ4Model["elements"] = [];
  const id = (i: number, j: number) => `N${i}_${j}`;
  for (let j = 0; j <= divisions; j++) for (let i = 0; i <= divisions; i++) {
    nodes.push({ id: id(i, j), x: i / divisions, y: j / divisions });
  }
  for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
    elements.push({ id: `Q${elements.length + 1}`, nodes: [id(i,j), id(i+1,j), id(i+1,j+1), id(i,j+1)], material: "steel" });
  }
  const affine = (x: number, y: number) => ({ ux: 1e-4 * x + 5e-5 * y, uy: -1e-4 * y + 5e-5 * x });
  return {
    nodes, elements, materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }], loads: [],
    supports: nodes.filter(node => node.x === 0 || node.x === 1 || node.y === 0 || node.y === 1)
      .map(node => ({ node: node.id, ...affine(node.x, node.y) }))
  };
}

describe("TypeScript continuum engine adapter", () => {
  it("does not silently reinterpret the Rust-only sparse LU preference", async () => {
    const result = await new TypeScriptContinuumSolverAdapter().solve({
      ...request,
      requestId: "adapter-rust-lu-isolation",
      solverPreferences: { algorithm: "sparse-direct-lu" }
    });
    expect(result.status).toBe("failed");
    expect(result.diagnostics.some(item => item.severity === "error"
      && item.message.includes("experimental Rust Q4 bridge"))).toBe(true);
  });

  it("reports Q4 resource estimates and rejects an insufficient request memory budget", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const completed = await adapter.solve({ ...request, requestId: "adapter-q4-resource-report" });
    expect(completed.status).toBe("completed");
    expect(completed.results?.solverSelection?.resourceBudget).toMatchObject({
      algorithm: "dense-direct", status: "within-budget", measurementCoverage: "preflight-only"
    });
    expect(completed.results?.solverDiagnostics.estimatedMemoryBytes).toBeGreaterThan(0);
    expect(completed.results?.solverDiagnostics.memoryEstimateMethod)
      .toBe("typescript-q4-dense-direct-working-set-upper-bound-v1");

    const limited = await adapter.solve({
      ...request, requestId: "adapter-q4-resource-reject",
      resourceLimits: { ...request.resourceLimits, maxMemoryBytes: 1024 }
    });
    expect(limited.status).toBe("resource-limit");
    expect(limited.diagnostics[0]).toMatchObject({ code: "q4-resource-limit", severity: "error" });
  });
  it("propagates CST memory limits through the versioned solver contract", async () => {
    const cstModel: PlaneStressCSTModel = {
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
      materials: [{ id: "mat", E: 1000, nu: 0.25, thickness: 1 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "mat" }],
      loads: [],
      supports: [{ node: "A", ux: 0, uy: 0 }, { node: "B", ux: null, uy: 0 }]
    };
    const limited = await new TypeScriptContinuumSolverAdapter().solve({
      ...request,
      requestId: "adapter-cst-resource-reject",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION, modelId: "cst-resource-limit", units: "SI",
        analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-stress" },
        model: cstModel
      },
      resourceLimits: { maxDof: 6, maxMemoryBytes: 1 },
      solverPreferences: { algorithm: "sparse-pcg" }
    });
    expect(limited.status).toBe("resource-limit");
    expect(limited.diagnostics[0]).toMatchObject({ code: "cst-resource-limit", severity: "error" });
  });

  it("solves CST through the contract and round-trips its constant-strain centroid state", async () => {
    const ex = 1e-4, ey = -2e-4, gammaXY = 3e-4;
    const coordinates = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 },
      { id: "E", x: 1, y: 0.5 }
    ];
    const prescribed = (x: number, y: number) => ({
      ux: ex * x + gammaXY * y / 2,
      uy: ey * y + gammaXY * x / 2
    });
    const cstModel: PlaneStressCSTModel = {
      nodes: coordinates,
      materials: [{ id: "patch-material", E: 30e9, nu: 0.25, thickness: 0.2 }],
      elements: [
        { id: "T1", nodes: ["A", "B", "E"], material: "patch-material" },
        { id: "T2", nodes: ["B", "C", "E"], material: "patch-material" },
        { id: "T3", nodes: ["C", "D", "E"], material: "patch-material" },
        { id: "T4", nodes: ["D", "A", "E"], material: "patch-material" }
      ],
      loads: [],
      supports: coordinates.slice(0, 4).map(node => ({ node: node.id, ...prescribed(node.x, node.y) }))
    };
    const cstRequest: SolverRequest = {
      ...request,
      requestId: "adapter-cst-patch",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION, modelId: "cst-affine-patch", units: "SI",
        analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-stress" },
        model: cstModel
      },
      resourceLimits: { maxDof: 10 },
      solverPreferences: { algorithm: "dense-direct" }
    };
    const adapter = new TypeScriptContinuumSolverAdapter();
    const result = await adapter.solve(cstRequest);
    expect(result.status).toBe("completed");
    expect(result.results?.displacements).toHaveLength(5);
    expect(result.results?.reactions).toHaveLength(5);
    expect(result.results?.stresses).toHaveLength(4);
    expect(result.results?.strains).toHaveLength(4);
    expect(result.results?.elementResults).toHaveLength(4);
    for (const element of result.results!.elementResults!) {
      expect(element.integrationPoints).toHaveLength(1);
      expect(element.measure).toBeGreaterThan(0);
      expect(element.integrationPoints?.[0].naturalCoordinates).toEqual({ r: 1 / 3, s: 1 / 3 });
      expect(element.integrationPoints?.[0].strain?.xx).toBeCloseTo(ex, 10);
      expect(element.integrationPoints?.[0].strain?.yy).toBeCloseTo(ey, 10);
      expect(element.integrationPoints?.[0].strain?.xy).toBeCloseTo(gammaXY, 10);
    }
    expect(result.results?.solverSelection?.selectedBackend).toBe("dense");
    expect(result.results?.solverDiagnostics.converged).toBe(true);
    const restored = restoreCSTWorkspaceResult(cstModel, result.results!);
    expect(Object.keys(restored.elements)).toHaveLength(4);
    expect(restored.elements.T1.strain.ex).toBeCloseTo(ex, 10);
    expect(restored.elements.T1.strain.ey).toBeCloseTo(ey, 10);
    expect(restored.elements.T1.strain.gammaXY).toBeCloseTo(gammaXY, 10);
    expect(restored.solverSelection?.selectedBackend).toBe("dense");
    expect(restored.forceBalance.resultant).toBeLessThan(1e-5);
    expect(Math.abs(restored.momentBalance.residual)).toBeLessThan(1e-5);
  });



  it("solves an explicitly requested Q8 model and normalizes Gauss-point stress and strain", async () => {
    const nodes: Q8Model2D["nodes"] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
      { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
      { id: "AB", x: 0.5, y: 0 }, { id: "BC", x: 1, y: 0.5 },
      { id: "CD", x: 0.5, y: 1 }, { id: "DA", x: 0, y: 0.5 }
    ];
    const ex = 1e-3, ey = -5e-4, halfGamma = 1e-4;
    const model: Q8Model2D = {
      nodes,
      materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
      elements: [{ id: "Q8-1", nodes: ["A", "B", "C", "D", "AB", "BC", "CD", "DA"], material: "steel" }],
      loads: [],
      supports: nodes.map(node => ({
        node: node.id,
        ux: ex * node.x + halfGamma * node.y,
        uy: halfGamma * node.x + ey * node.y
      }))
    };
    const q8Request: SolverRequest = {
      ...request,
      requestId: "adapter-q8",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-affine-patch", units: "SI",
        analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress" },
        model
      },
      resourceLimits: { maxDof: 16 },
      solverPreferences: { algorithm: "sparse-direct", ordering: "minimum-degree" }
    };
    const adapter = new TypeScriptContinuumSolverAdapter();
    expect(adapter.capabilities.experimental).toBe(true);
    expect(adapter.capabilities.elementFamilies).toContain("q8-2d");
    const result = await adapter.solve(q8Request);
    expect(result.status).toBe("completed");
    expect(result.results?.displacements).toHaveLength(8);
    expect(result.results?.stresses).toHaveLength(9);
    expect(result.results?.strains).toHaveLength(9);
    expect(result.results?.elementResults).toHaveLength(1);
    expect(result.results?.elementResults?.[0].measure).toBeCloseTo(1, 12);
    expect(result.results?.elementResults?.[0].integrationPoints).toHaveLength(9);
    expect(result.results?.elementResults?.[0].integrationPoints?.[0].naturalCoordinates)
      .toEqual({ xi: -Math.sqrt(3 / 5), eta: -Math.sqrt(3 / 5) });
    expect(result.results?.elementResults?.[0].integrationPoints?.[0].position?.x).toBeCloseTo((1 - Math.sqrt(3 / 5)) / 2, 12);
    expect(result.results?.elementResults?.[0].integrationPoints?.[0].position?.y).toBeCloseTo((1 - Math.sqrt(3 / 5)) / 2, 12);
    expect(result.results?.solverDetails?.method).toBe("sparse-direct-cholesky");
    expect(result.results?.solverDetails?.ordering).toBe("minimum-degree");
    expect(result.results?.solverDetails?.factorNonzeros).toBeGreaterThanOrEqual(0);
    const restored = restoreQ8GlobalSolveResult(model, result.results!, 3);
    expect(restored.solver.method).toBe("sparse-cholesky");
    expect(restored.dofAccounting).toEqual({ nodalDofs: 16, dirichletConstrainedDofs: 16, solverDofs: 0 });
    expect(restored.meshQuality.jacobianStatus).toBe("valid");
    for (const strain of result.results!.strains!) {
      expect(strain.components.xx).toBeCloseTo(ex, 10);
      expect(strain.components.yy).toBeCloseTo(ey, 10);
      expect(strain.components.xy).toBeCloseTo(2 * halfGamma, 10);
    }
    expect(result.results?.solverDiagnostics.method).toBe("sparse-cholesky");
    expect(result.results?.solverDiagnostics.converged).toBe(true);
  });

  it("preserves all 25 Q8 integration-point states for fifth-order quadrature", async () => {
    const nodes: Q8Model2D["nodes"] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
      { id: "AB", x: 0.5, y: 0 }, { id: "BC", x: 1, y: 0.5 }, { id: "CD", x: 0.5, y: 1 }, { id: "DA", x: 0, y: 0.5 }
    ];
    const model: Q8Model2D = {
      nodes, materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
      elements: [{ id: "Q8-1", nodes: ["A", "B", "C", "D", "AB", "BC", "CD", "DA"], material: "steel" }],
      loads: [], supports: nodes.map(node => ({ node: node.id, ux: 1e-4 * node.x, uy: -2e-4 * node.y }))
    };
    const result = await new TypeScriptContinuumSolverAdapter().solve({
      ...request, requestId: "adapter-q8-order-5",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-order-5", units: "SI",
        analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress", integrationOrder: 5, boundaryIntegrationOrder: 5 },
        model
      },
      resourceLimits: { maxDof: 16 }, solverPreferences: { algorithm: "sparse-direct", ordering: "rcm" }
    });
    expect(result.status).toBe("completed");
    expect(result.results?.elementResults?.[0].integrationPoints).toHaveLength(25);
    expect(result.results?.stresses).toHaveLength(25);
    expect(result.results?.strains).toHaveLength(25);
    expect(result.results?.solverDiagnostics.converged).toBe(true);
    expect(restoreQ8GlobalSolveResult(model, result.results!, 5).solver.method).toBe("sparse-cholesky");
  });

  it("solves a Q4 patch and emits normalized contract results with Gauss-point metadata", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const result = await adapter.solve(request);
    expect(result.status).toBe("completed");
    expect(result.engine.engineId).toBe("typescript-fem-continuum");
    expect(result.results?.displacements).toHaveLength(4);
    expect(result.results?.reactions).toHaveLength(4);
    expect(result.results?.stresses).toHaveLength(4);
    expect(result.results?.stresses?.[0].location).toBe("gauss-point");
    expect(result.results?.elementResults).toHaveLength(1);
    expect(result.results?.elementResults?.[0].integrationPoints).toHaveLength(4);
    expect(result.results?.elementResults?.[0].integrationPoints?.[0].naturalCoordinates).toEqual({ xi: -1 / Math.sqrt(3), eta: -1 / Math.sqrt(3) });
    expect(result.results?.solverSelection?.selectedBackend).toBe("dense");
    expect(result.results?.elementFormulation).toBe("standard");
    expect(result.results?.solverDiagnostics.matrixClass).toBe("spd");
    expect(result.results?.solverDiagnostics.converged).toBe(true);
    expect(Number.isFinite(result.results?.solverDiagnostics.absoluteResidual)).toBe(true);
    expect(result.results?.equilibrium?.relativeForceImbalance).toBeLessThanOrEqual(1e-8);
    expect(Math.abs(result.results?.equilibrium?.momentResidualNm ?? Infinity)).toBeLessThan(1e-8);
  });

  it("honors the requested Q4 element formulation through the solver contract", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const result = await adapter.solve({
      ...request,
      requestId: "adapter-q4-eas5",
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION,
        modelId: "q4-eas5-patch",
        units: "SI",
        analysis: {
          type: "linear-static",
          elementFamily: "q4-2d",
          formulation: "plane-stress",
          elementFormulation: "eas5"
        },
        model
      },
      solverPreferences: { algorithm: "dense-direct" }
    });
    expect(result.status).toBe("completed");
    expect(result.results?.elementFormulation).toBe("eas5");
    expect(result.results?.solverSelection?.selectedBackend).toBe("dense");
    expect(result.results?.elementResults?.[0].integrationPoints).toHaveLength(4);
  });

  it("returns only the quantities of interest requested by the caller", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const result = await adapter.solve({ ...request, quantities: ["stress"] });
    expect(result.status).toBe("completed");
    expect(result.results?.stresses).toHaveLength(4);
    expect(result.results?.displacements).toBeUndefined();
    expect(result.results?.reactions).toBeUndefined();
    expect(result.results?.strains).toBeUndefined();
    expect(result.results?.equilibrium).toBeUndefined();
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

  it("passes the requested relative residual tolerance to the sparse backend", async () => {
    const adapter = new TypeScriptContinuumSolverAdapter();
    const tolerance = 1e-12;
    const largeRequest: SolverRequest = {
      ...request,
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION,
        modelId: "large-affine-q4",
        units: "SI",
        analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
        model: largeAffineQ4(12)
      },
      tolerances: { ...request.tolerances, relativeResidual: tolerance },
      resourceLimits: { maxDof: 400 }
    };
    const result = await adapter.solve(largeRequest);
    expect(result.status).toBe("completed");
    expect(result.results?.solverDiagnostics.relativeResidual).toBeLessThanOrEqual(tolerance);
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
    expect(result.diagnostics[0].code).toBe("singular-or-underconstrained-model");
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
