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
  it.each([
    { edge: 0 as const, nodes: ["A", "B"], length: 1 },
    { edge: 1 as const, nodes: ["B", "C"], length: Math.SQRT2 },
    { edge: 2 as const, nodes: ["C", "A"], length: 1 }
  ])("integrates edge $edge traction to the correct endpoint forces and moment in dense and sparse solvers", fixture => {
    const loadedModel = {
      ...model,
      edgeTractions: [{ id: "edge", element: "T1", edge: fixture.edge, tx: 1000, ty: 2000 }]
    };
    const dense = solvePlaneStressCST(loadedModel);
    const sparse = solvePlaneStressCSTSparse(loadedModel);
    const expectedHalfForceX = 1000 * fixture.length * 0.01 / 2;
    const expectedHalfForceY = 2000 * fixture.length * 0.01 / 2;

    for (const result of [dense, sparse]) {
      for (const node of model.nodes) {
        const loaded = fixture.nodes.includes(node.id);
        expect(result.reactions[node.id].rx).toBeCloseTo(loaded ? -expectedHalfForceX : 0, 8);
        expect(result.reactions[node.id].ry).toBeCloseTo(loaded ? -expectedHalfForceY : 0, 8);
      }
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
    }
    expect(dense.forceBalance.x).toBeCloseTo(0, 8);
    expect(dense.forceBalance.y).toBeCloseTo(0, 8);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-8);
  });

  it("superposes nodal, body and edge loads without losing force or moment in dense and sparse solvers", () => {
    const combined: PlaneStressCSTModel = {
      ...model,
      loads: [{ node: "C", fx: 3, fy: 4 }],
      bodyForces: [{ id: "body", element: "T1", bx: 100, by: -50 }],
      edgeTractions: [{ id: "edge", element: "T1", edge: 0, tx: 1000, ty: 2000 }]
    };
    const dense = solvePlaneStressCST(combined);
    const sparse = solvePlaneStressCSTSparse(combined);

    for (const result of [dense, sparse]) {
      const reactionX = Object.values(result.reactions).reduce((sum, value) => sum + value.rx, 0);
      const reactionY = Object.values(result.reactions).reduce((sum, value) => sum + value.ry, 0);
      const reactionMoment = model.nodes.reduce((sum, node) =>
        sum + node.x * result.reactions[node.id].ry - node.y * result.reactions[node.id].rx, 0);
      // Applied force: nodal (3,4) + body (0.5,-0.25) + edge (10,20) N.
      expect(reactionX).toBeCloseTo(-13.5, 8);
      expect(reactionY).toBeCloseTo(-23.75, 8);
      // Applied moment: nodal -3 + body -0.25 + edge +10 = +6.75 N·m.
      expect(reactionMoment).toBeCloseTo(-6.75, 8);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
    }
    for (const node of model.nodes) {
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 8);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 8);
    }
    expect(dense.forceBalance.x).toBeCloseTo(0, 8);
    expect(dense.forceBalance.y).toBeCloseTo(0, 8);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-8);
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
