import { describe, expect, it } from "vitest";
import type { Model } from "../domain/model";
import {
  TRUSS_CONDITION_RAW_WARN, TRUSS_DISPLACEMENT_RATIO_FAIL,
  estimateInverseOneNorm, factorTrussStiffnessCholesky, solveCholesky, solveTruss2D
} from "../solver";
import { SOLVER_CONTRACT_VERSION, type SolverRequest } from "./solver-contract";
import { TypeScriptTrussSolverAdapter } from "./typescript-truss-solver-adapter";

function request(model: Model): SolverRequest {
  return {
    requestId: "truss-hardening-fix-request",
    model: {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "truss-hardening-fix-model",
      modelRevisionId: "revision-1", units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" }, model
    },
    quantities: ["displacement", "reaction", "stress", "strain", "strain-energy", "equilibrium"],
    tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
    resourceLimits: { maxDof: 300 }
  };
}

/**
 * Hand-derived reference (not from a textbook): joint P (0,0) with members to A (-3,4) and B (4,3),
 * both of length 5, E = 1000 Pa, A = 1 m^2, load (400,-600) N, A and B fully fixed.
 * K_PP = (EA/L) * sum(c c^T) = 200 * I, so u_P = (2, -3) m (METRES).
 * Extensions: PA = 3.6 m, PB = 0.2 m, hence N_PA = 720 N and N_PB = 40 N.
 * Reactions: A = (-432, 576) N, B = (32, 24) N.
 */
const nonorthogonal = (E: number): Model => ({
  nodes: [{ id: "P", x: 0, y: 0 }, { id: "A", x: -3, y: 4 }, { id: "B", x: 4, y: 3 }],
  members: [{ id: "PA", a: "P", b: "A", E, A: 1 }, { id: "PB", a: "P", b: "B", E, A: 1 }],
  loads: [{ node: "P", fx: 400, fy: -600 }],
  supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: true, uy: true }]
});

describe("hand-derived nonorthogonal joint keeps its original reference numbers", () => {
  it("reproduces u = (2, -3) m, N = 720/40 N and the reactions in the kernel with the ORIGINAL model", () => {
    const solved = solveTruss2D(nonorthogonal(1000));
    expect(solved.u.P.ux).toBeCloseTo(2, 12);
    expect(solved.u.P.uy).toBeCloseTo(-3, 12);
    expect(solved.axialForce.PA).toBeCloseTo(720, 9);
    expect(solved.axialForce.PB).toBeCloseTo(40, 9);
    expect(solved.reactions.A.rx).toBeCloseTo(-432, 9);
    expect(solved.reactions.A.ry).toBeCloseTo(576, 9);
    expect(solved.reactions.B.rx).toBeCloseTo(32, 9);
    expect(solved.reactions.B.ry).toBeCloseTo(24, 9);
  });

  it("is rejected by the contract adapter as physically outside the small-displacement range", async () => {
    // Member relative end displacement is sqrt(13)/5 = 0.7211 >> 0.1: a mathematically exact but
    // physically meaningless result for a linear small-displacement truss.
    const result = await new TypeScriptTrussSolverAdapter().solve(request(nonorthogonal(1000)));
    expect(result.status).toBe("failed");
    expect(result.diagnostics.map(item => item.code)).toEqual(["truss-small-displacement-invalid"]);
    expect(result.results?.solverDiagnostics.maximumMemberDisplacementRatio).toBeCloseTo(Math.sqrt(13) / 5, 12);
    expect(Math.sqrt(13) / 5).toBeGreaterThan(TRUSS_DISPLACEMENT_RATIO_FAIL);
  });

  it("passes through the adapter once E is scaled by 1e6, with consistently scaled references", async () => {
    // u scales by 1e-6 while forces and reactions are unchanged (N = EA/L * extension).
    const result = await new TypeScriptTrussSolverAdapter().solve(request(nonorthogonal(1e9)));
    expect(result.status).toBe("completed");
    expect(result.diagnostics).toEqual([]);
    const at = (id: string) => result.results!.displacements!.find(item => item.entityId === id)!;
    expect(at("P").ux).toBeCloseTo(2e-6, 15);
    expect(at("P").uy).toBeCloseTo(-3e-6, 15);
    const force = (id: string) => result.results!.memberForces!.find(item => item.entityId === id)!.axialForceN;
    expect(force("PA")).toBeCloseTo(720, 6);
    expect(force("PB")).toBeCloseTo(40, 6);
    const reaction = (id: string) => result.results!.reactions!.find(item => item.entityId === id)!;
    expect(reaction("A").rx).toBeCloseTo(-432, 6);
    expect(reaction("A").ry).toBeCloseTo(576, 6);
    expect(reaction("B").rx).toBeCloseTo(32, 6);
    expect(reaction("B").ry).toBeCloseTo(24, 6);
    expect(result.results!.solverDiagnostics.maximumMemberDisplacementRatio).toBeCloseTo(Math.sqrt(13) / 5 * 1e-6, 15);
  });
});

describe("condition estimates are never below 1 (regression: well-conditioned joints were rejected by the result validator)", () => {
  // For K = c*I the exact condition number is 1, and rounding made the estimate 0.9999999999999998
  // for about 13 % of E values, which the validator then treated as an invalid result.
  const energies = Array.from({ length: 180 }, (_, index) => Math.pow(10, 3 + 0.05 * index));

  it("kernel estimates are >= 1 for 180 values of E on the nonorthogonal joint", () => {
    for (const E of energies) {
      const diagnostics = solveTruss2D(nonorthogonal(E)).numericalDiagnostics!;
      expect(diagnostics.conditionEstimate1Raw).toBeGreaterThanOrEqual(1);
      expect(diagnostics.conditionEstimate1Scaled).toBeGreaterThanOrEqual(1);
    }
  });

  it("the adapter never answers 'truss-solve-failed' for a stable, well-conditioned joint in the valid range", async () => {
    for (const E of energies.filter(value => value >= 1e9)) {
      const result = await new TypeScriptTrussSolverAdapter().solve(request(nonorthogonal(E)));
      expect(result.diagnostics.map(item => item.code)).toEqual([]);
      expect(result.status).toBe("completed");
    }
  });
});

describe("conditioning diagnostics are complementary, not interchangeable", () => {
  it("near-mechanism: Jacobi scaling hides the soft DOF (cond_scaled ~ 5.8) while cond_raw is ~ 4e14", async () => {
    const angle = 1e-7;
    const model: Model = {
      nodes: [{ id: "P", x: 0, y: 0 }, { id: "A", x: 1, y: 0 }, { id: "B", x: Math.cos(angle), y: Math.sin(angle) }],
      members: [{ id: "PA", a: "P", b: "A", E: 1e6, A: 1 }, { id: "PB", a: "P", b: "B", E: 1e6, A: 1 }],
      loads: [{ node: "P", fx: 1, fy: 1 }],
      supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: true, uy: true }]
    };
    const result = await new TypeScriptTrussSolverAdapter().solve(request(model));
    const diagnostics = result.results!.solverDiagnostics;
    expect(diagnostics.conditionEstimate1Scaled!).toBeGreaterThan(1);
    expect(diagnostics.conditionEstimate1Scaled!).toBeLessThan(10);
    expect(diagnostics.conditionEstimate1Raw!).toBeGreaterThan(1e13);
    expect(diagnostics.conditionEstimate1Raw!).toBeGreaterThanOrEqual(TRUSS_CONDITION_RAW_WARN);
    // The decisive failure is the displacement ratio, not the scaled condition number.
    expect(result.status).toBe("failed");
    expect(diagnostics.maximumMemberDisplacementRatio!).toBeGreaterThanOrEqual(TRUSS_DISPLACEMENT_RATIO_FAIL);
    expect(result.diagnostics.map(item => item.code)).toEqual(["truss-small-displacement-invalid", "truss-stiffness-contrast-warning"]);
  });

  it("ordinary models carry no stiffness-contrast warning", async () => {
    const result = await new TypeScriptTrussSolverAdapter().solve(request(nonorthogonal(1e9)));
    expect(result.diagnostics.some(item => item.code === "truss-stiffness-contrast-warning")).toBe(false);
  });
});

/** Explicit inverse 1-norm of a small dense matrix (Gauss-Jordan with partial pivoting); test-only. */
function exactInverseOneNorm(matrix: number[][]): number {
  const n = matrix.length;
  const a = matrix.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  let best = 0;
  for (let j = 0; j < n; j++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Math.abs(a[i][n + j]);
    best = Math.max(best, sum);
  }
  return best;
}

describe("Hager/Higham inverse 1-norm estimator", () => {
  const estimateOf = (matrix: number[][]) => {
    const lower = factorTrussStiffnessCholesky(matrix);
    return estimateInverseOneNorm(matrix.length, rhs => solveCholesky(lower, rhs));
  };

  it("never exceeds the exact value (regression: an unnormalised +/-1 seed overstated it n-fold)", () => {
    // Jacobi-scaled stiffness of two members 1e-2 rad apart, E ratio 1.3e7: exact cond_1 = 5.2e7, not 1.04e8.
    const rho = 0.9999999615346173;
    const matrix = [[1, rho], [rho, 1]];
    const exact = exactInverseOneNorm(matrix);
    const estimate = estimateOf(matrix);
    expect(estimate).toBeLessThanOrEqual(exact * (1 + 1e-9));
    expect(estimate).toBeGreaterThanOrEqual(exact * 0.99);
  });

  it("stays a tight lower bound on 100 reproducible random SPD matrices", () => {
    let state = 12345;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
    for (let trial = 0; trial < 100; trial++) {
      const n = 2 + Math.floor(random() * 10);
      const b = Array.from({ length: n }, () => Array.from({ length: n }, () => random() * 2 - 1));
      const matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) =>
        b[i].reduce((sum, _value, k) => sum + b[i][k] * b[j][k], 0) + (i === j ? 1e-3 * random() : 0)));
      const exact = exactInverseOneNorm(matrix);
      const estimate = estimateOf(matrix);
      expect(estimate).toBeLessThanOrEqual(exact * (1 + 1e-9));
      expect(estimate).toBeGreaterThanOrEqual(exact * 0.5);
    }
  });
});

describe("dense kernel near its size limit", () => {
  it("solves a 276-free-DOF ladder cantilever (n^2 = 76 176 entries, beyond 65 536 spread arguments)", () => {
    const columns = 70, E = 2e11, A = 1e-2, tip = 1000;
    const nodes: Model["nodes"] = [];
    const members: Model["members"] = [];
    for (let c = 0; c < columns; c++) {
      nodes.push({ id: `T${c}`, x: c, y: 1 }, { id: `B${c}`, x: c, y: 0 });
    }
    for (let c = 0; c < columns; c++) {
      members.push({ id: `V${c}`, a: `B${c}`, b: `T${c}`, E, A });
      if (c < columns - 1) {
        members.push({ id: `TC${c}`, a: `T${c}`, b: `T${c + 1}`, E, A });
        members.push({ id: `BC${c}`, a: `B${c}`, b: `B${c + 1}`, E, A });
        members.push({ id: `D${c}`, a: `B${c}`, b: `T${c + 1}`, E, A });
      }
    }
    const model: Model = {
      nodes, members,
      loads: [{ node: `T${columns - 1}`, fx: 0, fy: -tip }],
      supports: [{ node: "T0", ux: true, uy: true }, { node: "B0", ux: true, uy: true }]
    };
    expect(2 * nodes.length - 4).toBe(276);
    const solved = solveTruss2D(model);
    const diagnostics = solved.numericalDiagnostics!;
    expect(Number.isFinite(solved.u[`T${columns - 1}`].uy)).toBe(true);
    expect(solved.u[`T${columns - 1}`].uy).toBeLessThan(0);
    // Rounding-noise bounds relative to the 1000 N load (observed about 2e-10 and 1e-9).
    expect(solved.freeDofResidual / tip).toBeLessThan(1e-7);
    expect(solved.forceBalance.resultant / tip).toBeLessThan(1e-7);
    const reactionY = Object.values(solved.reactions).reduce((sum, value) => sum + value.ry, 0);
    expect(reactionY).toBeCloseTo(tip, 4);
    expect(Number.isFinite(diagnostics.conditionEstimate1Scaled)).toBe(true);
    expect(diagnostics.maxMemberDisplacementRatio).toBeLessThan(1e-2);
  });
});
