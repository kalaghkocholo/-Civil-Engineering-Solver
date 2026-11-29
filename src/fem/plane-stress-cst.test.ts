import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressCSTModel } from "../domain/model";
import { computeCSTElementMatrices, solvePlaneStressCST } from "./plane-stress-cst";

const material = { id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 };

describe("CST plane-stress element formulation", () => {
  it("forms the constant-strain B matrix and symmetric element stiffness", () => {
    const element = computeCSTElementMatrices([
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 1, y: 0 },
      { id: "C", x: 0, y: 1 }
    ], material);

    expect(element.area).toBeCloseTo(0.5, 14);
    expect(element.B[0]).toEqual([-1, 0, 1, 0, 0, 0]);
    expect(element.B[1]).toEqual([0, -1, 0, 0, 0, 1]);
    expect(element.B[2]).toEqual([-1, -1, 0, 1, 1, 0]);

    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        expect(element.stiffness[i][j]).toBeCloseTo(element.stiffness[j][i], 5);
      }
    }
    // Rigid-body translations must produce zero element internal force.
    for (let row = 0; row < 6; row++) {
      const translationX = element.stiffness[row][0] + element.stiffness[row][2] + element.stiffness[row][4];
      const translationY = element.stiffness[row][1] + element.stiffness[row][3] + element.stiffness[row][5];
      expect(translationX).toBeCloseTo(0, 5);
      expect(translationY).toBeCloseTo(0, 5);
    }
  });

  it("computes CST area from local coordinate differences at large global offsets", () => {
    const nodes: [Node2D, Node2D, Node2D] = [
      { id: "A", x: 1e9, y: 1e9 },
      { id: "B", x: 1e9 + 1e-3, y: 1e9 },
      { id: "C", x: 1e9, y: 1e9 + 1e-3 }
    ];
    const expectedArea = Math.abs(
      (nodes[1].x - nodes[0].x) * (nodes[2].y - nodes[0].y)
      - (nodes[1].y - nodes[0].y) * (nodes[2].x - nodes[0].x)
    ) / 2;
    const result = computeCSTElementMatrices(nodes, material);
    expect(result.area).toBeCloseTo(expectedArea, 18);
  });

  it("rejects degenerate triangle geometry and invalid plane-stress material", () => {
    expect(() => computeCSTElementMatrices([
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 1, y: 1 },
      { id: "C", x: 2, y: 2 }
    ], material)).toThrow(/zero or invalid area/);
    expect(() => computeCSTElementMatrices([
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 1, y: 0 },
      { id: "C", x: 0, y: 1 }
    ], { ...material, nu: 0.5 })).toThrow(/-1 < nu < 0.5/);
  });
});

describe("Plane-stress CST solver — constant-strain patch verification", () => {
  it("reproduces a uniform affine strain field on a four-triangle patch", () => {
    const ex = 1e-4;
    const ey = -2e-4;
    const gammaXY = 3e-4;
    const coordinates = [
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 },
      { id: "D", x: 0, y: 1 },
      { id: "E", x: 1, y: 0.5 }
    ];
    const prescribed = (x: number, y: number) => ({
      ux: ex * x + gammaXY * y / 2,
      uy: ey * y + gammaXY * x / 2
    });
    const model: PlaneStressCSTModel = {
      nodes: coordinates,
      materials: [{ id: "patch-material", E: 30e9, nu: 0.25, thickness: 0.2 }],
      elements: [
        { id: "T1", nodes: ["A", "B", "E"], material: "patch-material" },
        { id: "T2", nodes: ["B", "C", "E"], material: "patch-material" },
        { id: "T3", nodes: ["C", "D", "E"], material: "patch-material" },
        { id: "T4", nodes: ["D", "A", "E"], material: "patch-material" }
      ],
      loads: [],
      supports: coordinates.slice(0, 4).map(node => ({
        node: node.id,
        ...prescribed(node.x, node.y)
      }))
    };

    const result = solvePlaneStressCST(model);
    const factor = 30e9 / (1 - 0.25 ** 2);
    const expected = {
      sx: factor * (ex + 0.25 * ey),
      sy: factor * (ey + 0.25 * ex),
      txy: factor * (1 - 0.25) / 2 * gammaXY
    };

    for (const element of Object.values(result.elements)) {
      expect(element.strain.ex).toBeCloseTo(ex, 11);
      expect(element.strain.ey).toBeCloseTo(ey, 11);
      expect(element.strain.gammaXY).toBeCloseTo(gammaXY, 11);
      expect(element.stress.sx).toBeCloseTo(expected.sx, 3);
      expect(element.stress.sy).toBeCloseTo(expected.sy, 3);
      expect(element.stress.txy).toBeCloseTo(expected.txy, 3);
      expect(element.vonMises).toBeGreaterThan(0);
    }
    expect(result.displacement.E.ux).toBeCloseTo(prescribed(1, 0.5).ux, 12);
    expect(result.displacement.E.uy).toBeCloseTo(prescribed(1, 0.5).uy, 12);
    expect(result.freeDofResidual).toBeLessThan(1e-5);
    expect(result.forceBalance.resultant).toBeLessThan(1e-5);
  });

  it("integrates constant global traction consistently along a CST edge", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 1, y: 0 },
        { id: "C", x: 0, y: 1 }
      ],
      materials: [{ id: "traction-mat", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "traction-mat" }],
      loads: [],
      supports: [
        { node: "A", ux: 0, uy: 0 },
        { node: "B", ux: null, uy: 0 }
      ],
      edgeTractions: [{ id: "Q1", element: "T1", edge: 0, tx: 10, ty: 0 }]
    };
    const result = solvePlaneStressCST(model);
    const reactionX = Object.values(result.reactions).reduce((sum, value) => sum + value.rx, 0);
    const reactionY = Object.values(result.reactions).reduce((sum, value) => sum + value.ry, 0);
    // Resultant = traction * edge length * thickness = 10 * 1 * 0.2 = 2 N.
    expect(reactionX).toBeCloseTo(-2, 10);
    expect(reactionY).toBeCloseTo(0, 10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-10);
  });

  it("integrates constant body-force density over CST area and thickness", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 1, y: 0 },
        { id: "C", x: 0, y: 1 }
      ],
      materials: [{ id: "body-mat", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "body-mat" }],
      loads: [],
      supports: [
        { node: "A", ux: 0, uy: 0 },
        { node: "B", ux: null, uy: 0 }
      ],
      bodyForces: [{ id: "BF1", element: "T1", bx: 10, by: 0 }]
    };
    const result = solvePlaneStressCST(model);
    const reactionX = Object.values(result.reactions).reduce((sum, value) => sum + value.rx, 0);
    // Resultant = density * area * thickness = 10 * 0.5 * 0.2 = 1 N.
    expect(reactionX).toBeCloseTo(-1, 10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-10);
  });

  it("detects an unconstrained rigid-body mode", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 1, y: 0 },
        { id: "C", x: 0, y: 1 }
      ],
      materials: [material],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
      loads: [{ node: "C", fx: 1, fy: 0 }],
      supports: []
    };
    expect(() => solvePlaneStressCST(model)).toThrow(/Singular|ill-conditioned/);
  });
});
