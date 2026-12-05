import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel } from "../domain/model";
import { solvePlaneStressCST } from "./plane-stress-cst";
import { solvePlaneStressCSTSparse } from "./plane-stress-cst-sparse";

const model: PlaneStressCSTModel = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
  materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "mat" }],
  loads: [],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "B", ux: 0, uy: 0 }, { node: "C", ux: 0, uy: 0 }],
  bodyForces: [{ id: "gravity-equivalent", element: "T1", bx: 1000, by: 2000 }]
};

describe("CST constant element body forces", () => {
  it("integrates constant body-force density to three equal nodal loads", () => {
    const result = solvePlaneStressCST(model);
    const expectedXReaction = -1000 * 0.01 * 0.5 / 3;
    const expectedYReaction = -2000 * 0.01 * 0.5 / 3;
    for (const node of model.nodes) {
      expect(result.reactions[node.id].rx).toBeCloseTo(expectedXReaction, 8);
      expect(result.reactions[node.id].ry).toBeCloseTo(expectedYReaction, 8);
    }
    expect(result.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
  });

  it("matches dense and sparse body-force reactions", () => {
    const dense = solvePlaneStressCST(model);
    const sparse = solvePlaneStressCSTSparse(model);
    for (const node of model.nodes) {
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 8);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 8);
    }
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(sparse.momentBalance.residual)).toBeLessThan(1e-8);
  });

  it("assembles body-force contributions from adjacent CST elements at shared nodes", () => {
    const patch: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
        { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
      ],
      materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
      elements: [
        { id: "T1", nodes: ["A", "B", "C"], material: "mat" },
        { id: "T2", nodes: ["A", "C", "D"], material: "mat" }
      ],
      loads: [],
      supports: ["A", "B", "C", "D"].map(node => ({ node, ux: 0, uy: 0 })),
      bodyForces: [
        { id: "BF1", element: "T1", bx: 1000, by: -500 },
        { id: "BF2", element: "T2", bx: 1000, by: -500 }
      ]
    };
    const dense = solvePlaneStressCST(patch);
    const sparse = solvePlaneStressCSTSparse(patch);
    const expected = {
      A: [-10 / 3, 5 / 3], B: [-5 / 3, 5 / 6],
      C: [-10 / 3, 5 / 3], D: [-5 / 3, 5 / 6]
    } as const;

    for (const result of [dense, sparse]) {
      for (const node of patch.nodes) {
        expect(result.reactions[node.id].rx).toBeCloseTo(expected[node.id as keyof typeof expected][0], 8);
        expect(result.reactions[node.id].ry).toBeCloseTo(expected[node.id as keyof typeof expected][1], 8);
      }
      expect(result.forceBalance.resultant).toBeLessThan(1e-8);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
    }
    for (const node of patch.nodes) {
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 8);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 8);
    }
  });

  it("rejects body forces referencing missing elements", () => {
    expect(() => solvePlaneStressCST({
      ...model, bodyForces: [{ id: "bad", element: "missing", bx: 1, by: 0 }]
    })).toThrow(/missing element/);
    expect(() => solvePlaneStressCSTSparse({
      ...model, bodyForces: [{ id: "bad", element: "T1", bx: Number.NaN, by: 0 }]
    })).toThrow(/non-finite/);
  });
});
