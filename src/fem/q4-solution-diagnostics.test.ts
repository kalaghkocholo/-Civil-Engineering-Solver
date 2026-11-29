import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import {
  assessQ4SolutionEquilibrium,
  compareQ4DisplacementsAcrossMeshes
} from "./q4-solution-diagnostics";

function model(): PlaneStressQ4Model {
  return {
    nodes: [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
    ],
    materials: [{ id: "m", E: 2e11, nu: 0.3, thickness: 0.2 }],
    elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" }],
    loads: [{ node: "C", fx: 0, fy: -100 }],
    supports: [{ node: "A", ux: 0, uy: 0 }]
  };
}

function result(overrides: Record<string, unknown> = {}) {
  return {
    displacement: {
      A: { ux: 0, uy: 0 }, B: { ux: 1e-6, uy: 0 },
      C: { ux: 1e-6, uy: -2e-6 }, D: { ux: 0, uy: -2e-6 }
    },
    reactions: { A: { rx: 100, ry: 100 }, B: { rx: 0, ry: 0 }, C: { rx: 0, ry: 0 }, D: { rx: 0, ry: 0 } },
    freeDofResidual: 1e-10,
    forceBalance: { x: 0, y: 0, resultant: 1e-10 },
    momentBalance: { appliedMoment: -200, nodalResidualMoment: 200, residual: 1e-10 },
    meshQuality: { warningCount: 0, warningElementIds: [] },
    ...overrides
  };
}

describe("Q4 solution diagnostics", () => {
  it("passes when free residual and global force/moment balance are within tolerance", () => {
    const diagnostic = assessQ4SolutionEquilibrium(model(), result());
    expect(diagnostic.status).toBe("pass");
    expect(diagnostic.relativeFreeDofResidual).toBeLessThan(1e-8);
    expect(diagnostic.relativeForceImbalance).toBeLessThan(1e-8);
    expect(diagnostic.relativeMomentImbalance).toBeLessThan(1e-8);
  });

  it("fails a materially unbalanced solution and identifies the failed checks", () => {
    const diagnostic = assessQ4SolutionEquilibrium(model(), result({
      freeDofResidual: 1,
      forceBalance: { x: 0, y: 1, resultant: 1 },
      momentBalance: { appliedMoment: -200, nodalResidualMoment: 201, residual: 1 }
    }));
    expect(diagnostic.status).toBe("fail");
    expect(diagnostic.failedChecks).toEqual([
      "free-dof-residual", "global-force-balance", "global-moment-balance"
    ]);
  });

  it("surfaces mesh warnings without misclassifying equilibrium as failed", () => {
    const diagnostic = assessQ4SolutionEquilibrium(model(), result({
      meshQuality: { warningCount: 1, warningElementIds: ["Q1"] }
    }));
    expect(diagnostic.status).toBe("warning");
    expect(diagnostic.meshWarningCount).toBe(1);
    expect(diagnostic.warnings.join(" ")).toMatch(/Q1/);
  });

  it("rejects invalid tolerances and non-finite solver residuals", () => {
    expect(() => assessQ4SolutionEquilibrium(model(), result(), {
      passTolerance: 1e-4, failTolerance: 1e-5
    })).toThrow(/greater than/);
    expect(() => assessQ4SolutionEquilibrium(model(), result({ freeDofResidual: Number.NaN })))
      .toThrow(/invalid solver residuals/);
  });

  it("compares displacement on shared nodes of nested meshes without claiming proof of convergence", () => {
    const coarse = model();
    const fine: PlaneStressQ4Model = {
      ...coarse,
      nodes: [...coarse.nodes, { id: "E", x: 1, y: 0.5 }],
      elements: [
        { id: "Q1a", nodes: ["A", "B", "E", "D"], material: "m" },
        { id: "Q1b", nodes: ["B", "C", "D", "E"], material: "m" }
      ]
    };
    const coarseU = result().displacement as ReturnType<typeof result>["displacement"];
    const fineU = {
      ...coarseU,
      B: { ux: 1.01e-6, uy: 0 },
      C: { ux: 1.01e-6, uy: -2.02e-6 },
      D: { ux: 0, uy: -2.02e-6 },
      E: { ux: 0.5e-6, uy: -1e-6 }
    };
    const comparison = compareQ4DisplacementsAcrossMeshes(coarse, coarseU, fine, fineU);
    expect(comparison.status).toBe("good-agreement");
    expect(comparison.coarseNodesContainedInFine).toBe(true);
    expect(comparison.commonNodeCount).toBe(4);
    expect(comparison.isMeshConvergenceProof).toBe(false);
    expect(comparison.problemDefinitionVerified).toBe(false);
  });

  it("warns for non-nested meshes and rejects mismatched shared-node coordinates", () => {
    const coarse = model();
    const nonNested: PlaneStressQ4Model = {
      ...coarse,
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "C", x: 2, y: 1 },
        { id: "X", x: 1, y: 0.5 }, { id: "Y", x: 0, y: 1 }
      ]
    };
    const u = result().displacement as ReturnType<typeof result>["displacement"];
    const comparison = compareQ4DisplacementsAcrossMeshes(coarse, u, nonNested, {
      A: u.A, C: u.C, Y: u.D, X: { ux: 0, uy: 0 }
    });
    expect(comparison.coarseNodesContainedInFine).toBe(false);
    expect(comparison.warnings.join(" ")).toMatch(/not nested/);

    const movedNode = {
      ...nonNested,
      nodes: nonNested.nodes.map(node => node.id === "C" ? { ...node, x: 2.1 } : node)
    };
    expect(() => compareQ4DisplacementsAcrossMeshes(coarse, u, movedNode, {
      A: u.A, C: u.C, Y: u.D, X: { ux: 0, uy: 0 }
    })).toThrow(/inconsistent coordinates/);
  });
});
