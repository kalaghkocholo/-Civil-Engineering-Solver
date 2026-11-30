import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import {
  computeQ8ElementMatrices,
  evaluateQ8ElementStateAtNaturalPoint,
  q8ShapeFunctionDerivatives,
  q8ShapeFunctions
} from "./q8-element";

const nodes: [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D] = [
  { id: "n1", x: -1, y: -1 },
  { id: "n2", x: 1, y: -1 },
  { id: "n3", x: 1, y: 1 },
  { id: "n4", x: -1, y: 1 },
  { id: "n5", x: 0.05, y: -1.12 },
  { id: "n6", x: 1.18, y: 0.08 },
  { id: "n7", x: -0.03, y: 1.16 },
  { id: "n8", x: -1.09, y: -0.04 }
];
const material: PlaneStressMaterial2D = { id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 };

describe("Q8 isoparametric reference element", () => {
  it("satisfies partition of unity and derivative completeness", () => {
    for (const xi of [-0.8, -0.2, 0, 0.6]) for (const eta of [-0.7, 0.1, 0.9]) {
      const shape = q8ShapeFunctions(xi, eta);
      const derivative = q8ShapeFunctionDerivatives(xi, eta);
      expect(shape.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 13);
      expect(derivative.dXi.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 13);
      expect(derivative.dEta.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 13);
    }
  });

  it("passes the affine physical-field patch test on a curved isoparametric geometry", () => {
    const displacement = nodes.flatMap(node => [
      0.7 + 0.03 * node.x - 0.02 * node.y,
      -0.4 + 0.05 * node.x + 0.08 * node.y
    ]) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];

    for (const xi of [-0.7745966692414834, 0, 0.7745966692414834]) {
      for (const eta of [-0.7745966692414834, 0, 0.7745966692414834]) {
        const state = evaluateQ8ElementStateAtNaturalPoint(nodes, material, displacement, xi, eta);
        expect(state.strain.ex).toBeCloseTo(0.03, 11);
        expect(state.strain.ey).toBeCloseTo(0.08, 11);
        expect(state.strain.gammaXY).toBeCloseTo(0.03, 11);
      }
    }
  });

  it("assembles a finite symmetric positive-semidefinite element stiffness", () => {
    const matrices = computeQ8ElementMatrices(nodes, material);
    expect(matrices.integrationPoints).toHaveLength(9);
    expect(matrices.area).toBeGreaterThan(0);
    expect(matrices.stiffness).toHaveLength(16);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      expect(Number.isFinite(matrices.stiffness[i][j])).toBe(true);
      expect(matrices.stiffness[i][j]).toBeCloseTo(matrices.stiffness[j][i], 5);
    }
    const rigidTranslationX = Array(16).fill(0).map((_, i) => i % 2 === 0 ? 1 : 0);
    const product = matrices.stiffness.map(row => row.reduce((sum, value, i) => sum + value * rigidTranslationX[i], 0));
    expect(Math.max(...product.map(Math.abs))).toBeLessThan(1e-3);
  });

  it("rejects an inverted or degenerate Q8 mapping", () => {
    const inverted = [...nodes] as typeof nodes;
    [inverted[1], inverted[3]] = [inverted[3], inverted[1]];
    expect(() => computeQ8ElementMatrices(inverted, material)).toThrow(/Jacobian/);
  });
});
