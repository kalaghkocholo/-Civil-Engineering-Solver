import { describe, expect, it } from "vitest";
import type { Model } from "../domain/model";
import {
  TRUSS_CONDITION_FAIL, TRUSS_CONDITION_WARN,
  TRUSS_DISPLACEMENT_RATIO_FAIL, TRUSS_DISPLACEMENT_RATIO_WARN,
  factorTrussStiffnessCholesky, TrussSolveError
} from "../solver";
import { SOLVER_CONTRACT_VERSION, type SolverRequest, type SolverResultEnvelope } from "./solver-contract";
import { TypeScriptTrussSolverAdapter } from "./typescript-truss-solver-adapter";
import { validateTrussRequestResult } from "./truss-result-validator";
import { restoreTrussWorkspaceResult } from "./solver-client";

const bar: Model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }],
  members: [{ id: "AB", a: "A", b: "B", E: 1e6, A: 1 }],
  loads: [{ node: "B", fx: 1000, fy: 0 }],
  supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
};

function request(model: Model = bar): SolverRequest {
  return {
    requestId: "truss-hardening-request",
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "truss-hardening-model",
      modelRevisionId: "revision-1", units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" }, model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: 4 }
  };
}

async function solveAtRatio(ratio: number): Promise<SolverResultEnvelope> {
  const model = { ...bar, loads: [{ node: "B", fx: ratio * 1e6, fy: 0 }] };
  return new TypeScriptTrussSolverAdapter().solve(request(model));
}

describe("truss Cholesky, condition and physical validity diagnostics", () => {
  it("reports observed Cholesky factorization and both deterministic condition estimates", async () => {
    const result = await new TypeScriptTrussSolverAdapter().solve(request());
    expect(result.status).toBe("completed");
    expect(result.results?.solverDiagnostics.factorizationStatus).toBe("success");
    expect(result.results?.solverDiagnostics.matrixClassBasis).toBe("factorization-observed");
    expect(result.results?.solverDiagnostics.conditionEstimate1Raw).toBeCloseTo(1, 12);
    expect(result.results?.solverDiagnostics.conditionEstimate1Scaled).toBeCloseTo(1, 12);
  });

  it("applies displacement warning and failure thresholds to relative member movement", async () => {
    expect(TRUSS_DISPLACEMENT_RATIO_WARN).toBe(1e-2);
    expect(TRUSS_DISPLACEMENT_RATIO_FAIL).toBe(1e-1);
    expect((await solveAtRatio(0.005)).status).toBe("completed");
    const atWarn = await solveAtRatio(TRUSS_DISPLACEMENT_RATIO_WARN);
    expect(atWarn.status).toBe("completed");
    expect(atWarn.diagnostics.map(item => item.code)).toEqual(["truss-small-displacement-warning"]);
    expect((await solveAtRatio(0.05)).status).toBe("completed");
    for (const ratio of [TRUSS_DISPLACEMENT_RATIO_FAIL, 0.2]) {
      const failed = await solveAtRatio(ratio);
      expect(failed.status).toBe("failed");
      expect(failed.diagnostics.map(item => item.code)).toEqual(["truss-small-displacement-invalid"]);
      expect(failed.results?.solverDiagnostics.criticalMemberId).toBe("AB");
      expect(failed.results?.solverDiagnostics.maximumMemberDisplacementRatio).toBeCloseTo(ratio, 10);
    }
  });

  it("allows a long flexible member when relative movement remains below the warning threshold", async () => {
    const long = { ...bar, nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1e6, y: 0 }], loads: [{ node: "B", fx: 5000, fy: 0 }] };
    const result = await new TypeScriptTrussSolverAdapter().solve(request(long));
    expect(result.status).toBe("completed");
    expect(result.results?.displacements?.find(item => item.entityId === "B")?.ux).toBeGreaterThan(1000);
    expect(result.results?.solverDiagnostics.maximumMemberDisplacementRatio).toBeCloseTo(0.005, 12);
  });

  it("fails the required near-mechanism fixture with a physical-validity diagnostic", async () => {
    const angle = 1e-7;
    const nearMechanism: Model = {
      nodes: [{ id: "P", x: 0, y: 0 }, { id: "A", x: 1, y: 0 }, { id: "B", x: Math.cos(angle), y: Math.sin(angle) }],
      members: [{ id: "PA", a: "P", b: "A", E: 1e6, A: 1 }, { id: "PB", a: "P", b: "B", E: 1e6, A: 1 }],
      loads: [{ node: "P", fx: 1, fy: 1 }],
      supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: true, uy: true }]
    };
    const result = await new TypeScriptTrussSolverAdapter().solve(request(nearMechanism));
    expect(result.status).toBe("failed");
    // The failure comes from the displacement ratio; the raw-stiffness warning is attached as context.
    expect(result.diagnostics.map(item => item.code)).toEqual(["truss-small-displacement-invalid", "truss-stiffness-contrast-warning"]);
    expect(result.results?.solverDiagnostics.maximumMemberDisplacementRatio).toBeGreaterThanOrEqual(TRUSS_DISPLACEMENT_RATIO_FAIL);
  });

  it("keeps successful factorization distinct from a high condition estimate failure", async () => {
    const angle = 1e-7;
    const mechanism: Model = {
      nodes: [{ id: "P", x: 0, y: 0 }, { id: "A", x: 1, y: 0 }, { id: "B", x: Math.cos(angle), y: Math.sin(angle) }],
      members: [{ id: "PA", a: "P", b: "A", E: 1e6, A: 1 }, { id: "PB", a: "P", b: "B", E: 1e18, A: 1 }],
      loads: [{ node: "P", fx: 1, fy: 1 }],
      supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: true, uy: true }]
    };
    const result = await new TypeScriptTrussSolverAdapter().solve(request(mechanism));
    expect(result.status).toBe("failed");
    expect(result.diagnostics.map(item => item.code)).toEqual([
      "truss-condition-estimate-failed", "truss-small-displacement-invalid", "truss-solver-tolerance-not-met"
    ]);
    expect(result.results?.solverDiagnostics.factorizationStatus).toBe("success");
    expect(result.results?.solverDiagnostics.conditionEstimate1Scaled).toBeGreaterThanOrEqual(TRUSS_CONDITION_FAIL);
    expect(TRUSS_CONDITION_WARN).toBe(1e8);
  });

  it("warns on a scaled condition estimate in the screening band without failing the solve", async () => {
    const angle = 1e-2;
    const illConditioned: Model = {
      nodes: [{ id: "P", x: 0, y: 0 }, { id: "A", x: 1, y: 0 }, { id: "B", x: Math.cos(angle), y: Math.sin(angle) }],
      members: [{ id: "PA", a: "P", b: "A", E: 1e6, A: 1 }, { id: "PB", a: "P", b: "B", E: 3e13, A: 1 }],
      loads: [{ node: "P", fx: 1e-12, fy: 1e-12 }],
      supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: true, uy: true }]
    };
    const conditionRequest = request(illConditioned);
    const result = await new TypeScriptTrussSolverAdapter().solve({
      ...conditionRequest,
      tolerances: { ...conditionRequest.tolerances, forceBalanceRelative: 1e-2 }
    });
    expect(result.status).toBe("completed");
    expect(result.results?.solverDiagnostics.conditionEstimate1Scaled).toBeGreaterThanOrEqual(TRUSS_CONDITION_WARN);
    expect(result.results?.solverDiagnostics.conditionEstimate1Scaled).toBeLessThan(TRUSS_CONDITION_FAIL);
    expect(result.diagnostics.map(item => item.code)).toEqual(["truss-condition-estimate-warning"]);
  });

  it("reports symmetry, non-positive pivot and near-zero pivot factorization failures", () => {
    expect(() => factorTrussStiffnessCholesky([[1, 0.1], [0, 1]])).toThrow(TrussSolveError);
    expect(() => factorTrussStiffnessCholesky([[1, 2], [2, 1]])).toThrow(/non-positive pivot/i);
    expect(() => factorTrussStiffnessCholesky([[1, 0], [0, 1e-16]])).toThrow(/near-zero relative pivot/i);
  });
});


describe("statically indeterminate truss analytical benchmark", () => {
  it("matches the compatibility solution for two parallel axial members", async () => {
    const P = 10_000;
    const L = 2;
    const E1 = 200e9, A1 = 0.01;
    const E2 = 100e9, A2 = 0.02;
    const model: Model = {
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: L, y: 0 }],
      members: [
        { id: "AB-1", a: "A", b: "B", E: E1, A: A1 },
        { id: "AB-2", a: "A", b: "B", E: E2, A: A2 },
      ],
      loads: [{ node: "B", fx: P, fy: 0 }],
      supports: [
        { node: "A", ux: true, uy: true },
        { node: "B", ux: false, uy: true },
      ],
    };
    const req = request(model);
    const result = await new TypeScriptTrussSolverAdapter().solve(req);
    const displacement = P * L / (E1 * A1 + E2 * A2);
    const force1 = E1 * A1 * displacement / L;
    const force2 = E2 * A2 * displacement / L;
    expect(result.status).toBe("completed");
    expect(result.results?.displacements?.find(item => item.entityId === "B")?.ux).toBeCloseTo(displacement, 13);
    expect(result.results?.memberForces?.find(item => item.entityId === "AB-1")?.axialForceN).toBeCloseTo(force1, 8);
    expect(result.results?.memberForces?.find(item => item.entityId === "AB-2")?.axialForceN).toBeCloseTo(force2, 8);
    expect(force1 + force2).toBeCloseTo(P, 10);
    expect(result.results?.reactions?.find(item => item.entityId === "A")?.rx).toBeCloseTo(-P, 8);
    validateTrussRequestResult(req, result);
  });
});

describe("reusable truss result validation", () => {
  it("rejects malformed dimensions, non-finite fields, bad IDs, free reactions and stale identities", async () => {
    const req = request();
    const good = await new TypeScriptTrussSolverAdapter().solve(req);
    expect(good.status).toBe("completed");
    const mutate = (change: (result: SolverResultEnvelope) => void) => {
      const copy = structuredClone(good);
      change(copy);
      expect(() => validateTrussRequestResult(req, copy)).toThrow();
    };
    mutate(result => { result.results!.displacements!.pop(); });
    mutate(result => { result.results!.displacements![0].ux = Number.NaN; });
    mutate(result => { result.results!.reactions![0].ry = Number.POSITIVE_INFINITY; });
    mutate(result => { result.results!.reactions!.pop(); });
    mutate(result => { result.results!.stresses!.pop(); });
    mutate(result => { result.results!.memberForces!.pop(); });
    mutate(result => { result.results!.memberForces![0].axialForceN = Number.NEGATIVE_INFINITY; });
    mutate(result => { result.results!.memberForces![0].axialForceN += 1; });
    mutate(result => { result.results!.strains!.pop(); });
    mutate(result => { result.results!.displacements![1].entityId = "A"; });
    mutate(result => { result.results!.displacements![1].entityId = "missing"; });
    mutate(result => { result.results!.displacements!.push({ entityId: "EXTRA", ux: 0, uy: 0 }); });
    mutate(result => { result.results!.reactions!.find(item => item.entityId === "B")!.rx = 1; });
    mutate(result => { result.requestId = "other-request"; });
    mutate(result => { result.modelRevisionId = "revision-2"; });
    mutate(result => { result.results!.solverDiagnostics.converged = false; });
    mutate(result => { result.diagnostics[0] = { code: "", severity: "error", message: "invalid" }; });
  });

  it("validates independently on the workspace result restore path", async () => {
    const req = request();
    const good = await new TypeScriptTrussSolverAdapter().solve(req);
    expect(good.status).toBe("completed");
    const identity = {
      requestId: req.requestId, modelId: req.model.modelId, modelRevisionId: req.model.modelRevisionId,
      resultRequestId: good.requestId, resultModelId: good.modelId, resultModelRevisionId: good.modelRevisionId,
      diagnostics: good.diagnostics
    };
    expect(restoreTrussWorkspaceResult(bar, good.results!, identity).u.B.ux).toBeCloseTo(0.001, 12);
    expect(() => restoreTrussWorkspaceResult(bar, good.results!, { ...identity, resultRequestId: "stale" })).toThrow(/identity|revision/i);
  });
});
