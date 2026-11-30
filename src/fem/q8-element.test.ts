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

  it("has three rigid-body null modes and positive strain energy", () => {
    const { stiffness } = computeQ8ElementMatrices(nodes, material);
    expect(stiffness).toHaveLength(16);
    let maxEntry = 0;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      expect(Number.isFinite(stiffness[i][j])).toBe(true);
      expect(stiffness[i][j]).toBeCloseTo(stiffness[j][i], 5);
      maxEntry = Math.max(maxEntry, Math.abs(stiffness[i][j]));
    }

    const rigidModes = [
      nodes.flatMap(() => [1, 0]),
      nodes.flatMap(() => [0, 1]),
      nodes.flatMap(node => [-node.y, node.x])
    ];
    for (const mode of rigidModes) {
      const product = stiffness.map(row => row.reduce((sum, value, i) => sum + value * mode[i], 0));
      const residual = Math.max(...product.map(Math.abs));
      const scale = maxEntry * Math.max(...mode.map(Math.abs)) * 16;
      expect(residual / scale).toBeLessThan(1e-12);
    }

    for (const vector of [
      Array.from({ length: 16 }, (_, i) => Math.sin(i + 0.3)),
      Array.from({ length: 16 }, (_, i) => Math.cos(0.7 * i)),
      Array.from({ length: 16 }, (_, i) => (i % 3) - 0.8)
    ]) {
      const energy = vector.reduce((sum, value, i) =>
        sum + value * stiffness[i].reduce((rowSum, entry, j) => rowSum + entry * vector[j], 0), 0);
      expect(energy).toBeGreaterThan(0);
    }
  });

  it("compares default 3x3 integration against a 5x5 reference on curved geometry", () => {
    const standard = computeQ8ElementMatrices(nodes, material, "plane-stress", 3);
    const reference = computeQ8ElementMatrices(nodes, material, "plane-stress", 5);
    expect(reference.integrationPoints).toHaveLength(25);
    expect(reference.area).toBeCloseTo(standard.area, 12);
    let differenceSquared = 0;
    let referenceSquared = 0;
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      differenceSquared += (standard.stiffness[i][j] - reference.stiffness[i][j]) ** 2;
      referenceSquared += reference.stiffness[i][j] ** 2;
    }
    const relativeDifference = Math.sqrt(differenceSquared / referenceSquared);
    // On this curved mapping, 3x3 differs from the 5x5 reference by about 0.47%.
    // This is a sensitivity bound, not a claim that 3x3 is exact for curved Q8 geometry.
    expect(relativeDifference).toBeLessThan(1e-2);
  });

  it("rejects an inverted or degenerate Q8 mapping", () => {
    const inverted = [...nodes] as typeof nodes;
    [inverted[1], inverted[3]] = [inverted[3], inverted[1]];
    expect(() => computeQ8ElementMatrices(inverted, material)).toThrow(/Jacobian/);
  });
});
