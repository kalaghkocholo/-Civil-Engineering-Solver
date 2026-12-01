import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { TypeScriptContinuumSolverAdapter } from "./typescript-solver-adapter";
import { restoreQ4WorkspaceResult } from "./solver-client";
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
  requestId: "q4-workspace-contract-roundtrip",
  model: {
    contractVersion: SOLVER_CONTRACT_VERSION,
    modelId: "q4-workspace-contract-roundtrip",
    units: "SI",
    analysis: {
      type: "linear-static",
      elementFamily: "q4-2d",
      formulation: "plane-stress",
      elementFormulation: "eas5"
    },
    model
  },
  quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 8 },
  solverPreferences: { algorithm: "dense-direct" }
};

describe("Q4 contract workspace result reconstruction", () => {
  it("preserves all Gauss-point state and the legacy workspace diagnostics", async () => {
    const envelope = await new TypeScriptContinuumSolverAdapter().solve(request);
    expect(envelope.status).toBe("completed");
    const restored = restoreQ4WorkspaceResult(model, envelope.results!);

    expect(restored.elementFormulation).toBe("eas5");
    expect(restored.elements.Q1.area).toBeCloseTo(1, 12);
    expect(restored.elements.Q1.integrationPoints).toHaveLength(4);
    expect(restored.elements.Q1.integrationPoints[0].xi).toBeCloseTo(-1 / Math.sqrt(3), 14);
    expect(restored.elements.Q1.integrationPoints[0].eta).toBeCloseTo(-1 / Math.sqrt(3), 14);
    expect(restored.elements.Q1.integrationPoints[0].determinantJ).toBeCloseTo(0.25, 12);
    expect(restored.elements.Q1.integrationPoints[0].strain.ex).toBeCloseTo(1e-4, 10);
    expect(restored.displacement.B.ux).toBeCloseTo(1e-4, 12);
    expect(restored.solverSelection?.selectedBackend).toBe("dense");
    expect(restored.meshQuality.elementCount).toBe(1);
    expect(restored.solutionDiagnostics.status).toBe("pass");
  });
});
