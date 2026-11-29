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
  edgeTractions: [{ id: "pressure", element: "T1", edge: 0, tx: 1000, ty: 2000 }]
};

describe("CST constant edge traction loads", () => {
  it("integrates constant traction consistently to the two edge nodes in the dense solver", () => {
    const result = solvePlaneStressCST(model);
    expect(result.reactions.A.rx).toBeCloseTo(-5, 8);
    expect(result.reactions.A.ry).toBeCloseTo(-10, 8);
    expect(result.reactions.B.rx).toBeCloseTo(-5, 8);
    expect(result.reactions.B.ry).toBeCloseTo(-10, 8);
    expect(result.reactions.C.rx).toBeCloseTo(0, 8);
    expect(result.reactions.C.ry).toBeCloseTo(0, 8);
    expect(result.forceBalance.x).toBeCloseTo(0, 8);
    expect(result.forceBalance.y).toBeCloseTo(0, 8);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
  });

  it("produces the same edge-load equilibrium in the sparse solver", () => {
    const dense = solvePlaneStressCST(model);
    const sparse = solvePlaneStressCSTSparse(model);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(sparse.momentBalance.residual)).toBeLessThan(1e-8);
    for (const node of model.nodes) {
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 7);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 7);
    }
  });

  it("rejects invalid edge traction references and values", () => {
    expect(() => solvePlaneStressCST({
      ...model, edgeTractions: [{ id: "bad", element: "missing", edge: 0, tx: 1, ty: 0 }]
    })).toThrow(/missing element/);
    expect(() => solvePlaneStressCSTSparse({
      ...model, edgeTractions: [{ id: "bad", element: "T1", edge: 0, tx: Number.NaN, ty: 0 }]
    })).toThrow(/non-finite/);
  });
});
