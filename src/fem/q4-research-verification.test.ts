import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { solveQ4_2D } from "./plane-stress-q4";

const material = { id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 };

function fullyPrescribedSquare(): PlaneStressQ4Model {
  const nodes = [
    { id: "A", x: 0, y: 0 },
    { id: "B", x: 2, y: 0 },
    { id: "C", x: 2, y: 1 },
    { id: "D", x: 0, y: 1 }
  ];
  return {
    nodes,
    materials: [material],
    elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
    loads: [],
    // All four nodes are prescribed to a nonzero affine displacement field.
    supports: nodes.map(node => ({
      node: node.id,
      ux: 2e-5 + 1e-4 * node.x + 3e-5 * node.y,
      uy: -1e-5 - 2e-5 * node.x + 4e-5 * node.y
    }))
  };
}

describe("Q4 research-derived load, boundary and equilibrium regressions", () => {
  it("uses the documented counter-clockwise edge map for all four edges", () => {
    const base = fullyPrescribedSquare();
    const expectedLengths = [2, 1, 2, 1];
    for (const edge of [0, 1, 2, 3] as const) {
      const result = solveQ4_2D({
        ...base,
        edgeTractions: [{ id: `T${edge}`, element: "Q1", edge, tx: 125, ty: -40 }]
      });
      const rx = Object.values(result.reactions).reduce((sum, reaction) => sum + reaction.rx, 0);
      const ry = Object.values(result.reactions).reduce((sum, reaction) => sum + reaction.ry, 0);
      const edgeLength = expectedLengths[edge];
      expect(rx).toBeCloseTo(-edgeLength * material.thickness * 125, 10);
      expect(ry).toBeCloseTo(-edgeLength * material.thickness * -40, 10);
      expect(result.forceBalance.resultant).toBeLessThan(1e-8);
      expect(result.displacement.A.ux).toBeCloseTo(2e-5, 14);
      expect(result.displacement.C.uy).toBeCloseTo(-1e-5 - 2e-5 * 2 + 4e-5, 14);
    }
  });

  it("balances combined body-force and edge-traction resultants and moments", () => {
    const base = fullyPrescribedSquare();
    const result = solveQ4_2D({
      ...base,
      bodyForces: [{ id: "gravity", element: "Q1", bx: 1000, by: -500 }],
      edgeTractions: [
        { id: "right-traction", element: "Q1", edge: 1, tx: 300, ty: 400 },
        { id: "top-traction", element: "Q1", edge: 2, tx: 0, ty: 100 }
      ]
    });
    // Body resultant: (40,-20) N; right edge: (6,8) N; top edge: (0,4) N.
    const expectedAppliedX = 46;
    const expectedAppliedY = -8;
    const reactionX = Object.values(result.reactions).reduce((sum, reaction) => sum + reaction.rx, 0);
    const reactionY = Object.values(result.reactions).reduce((sum, reaction) => sum + reaction.ry, 0);
    expect(reactionX).toBeCloseTo(-expectedAppliedX, 9);
    expect(reactionY).toBeCloseTo(-expectedAppliedY, 9);
    expect(result.forceBalance.resultant).toBeLessThan(1e-8);
    // Independent moment about the origin: body -40, right edge +13, top edge +4 N·m.
    expect(result.momentBalance.residual).toBeLessThan(1e-8);
  });

  it("preserves prescribed nonzero displacement values exactly and reports finite reactions", () => {
    const result = solveQ4_2D(fullyPrescribedSquare());
    for (const support of fullyPrescribedSquare().supports) {
      expect(result.displacement[support.node].ux).toBeCloseTo(support.ux as number, 14);
      expect(result.displacement[support.node].uy).toBeCloseTo(support.uy as number, 14);
      expect(Number.isFinite(result.reactions[support.node].rx)).toBe(true);
      expect(Number.isFinite(result.reactions[support.node].ry)).toBe(true);
    }
    expect(result.freeDofResidual).toBe(0);
  });
});
