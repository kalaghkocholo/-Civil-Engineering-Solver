import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { computeCSTElementMatrices } from "./plane-stress-cst";
import { computeQ4ElementMatrices, q4ShapeFunctions } from "./q4-element";

const material: PlaneStressMaterial2D = {
  id: "element-kinematics-material",
  E: 70e9,
  nu: 0.29,
  thickness: 0.008
};

const triangle: [Node2D, Node2D, Node2D] = [
  { id: "1", x: -0.3, y: 0.2 },
  { id: "2", x: 2.1, y: 0.35 },
  { id: "3", x: 0.15, y: 1.8 }
];

const quadrilateral: [Node2D, Node2D, Node2D, Node2D] = [
  { id: "1", x: -0.2, y: 0.1 },
  { id: "2", x: 2.0, y: 0.0 },
  { id: "3", x: 2.35, y: 1.45 },
  { id: "4", x: 0.1, y: 1.2 }
];

const affine = {
  ux: (x: number, y: number) => 0.003 + 0.002 * x - 0.001 * y,
  uy: (x: number, y: number) => -0.004 + 0.0007 * x + 0.0015 * y,
  strain: [0.002, 0.0015, -0.0003]
};

function maxAbs(values: number[]): number {
  return Math.max(0, ...values.map(Math.abs));
}

function multiply(matrix: number[][], vector: number[]): number[] {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function affineDofs(nodes: Node2D[]): number[] {
  return nodes.flatMap(node => [affine.ux(node.x, node.y), affine.uy(node.x, node.y)]);
}

function expectVectorClose(actual: number[], expected: number[], tolerance = 1e-11): void {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(Math.abs(actual[i] - expected[i])).toBeLessThan(tolerance);
  }
}

function expectSymmetric(matrix: number[][]): void {
  const scale = maxAbs(matrix.flat());
  for (let i = 0; i < matrix.length; i++) {
    for (let j = 0; j < matrix.length; j++) {
      expect(Math.abs(matrix[i][j] - matrix[j][i])).toBeLessThan(scale * 1e-12);
    }
  }
}

describe("VER-ELEMENT — independent kinematics and geometry identities", () => {
  it("CST B matrix reproduces an arbitrary affine displacement field exactly", () => {
    const element = computeCSTElementMatrices(triangle, material);
    const strain = multiply(element.B, affineDofs(triangle));
    expectVectorClose(strain, affine.strain);
    expect(element.area).toBeGreaterThan(0);
    expectSymmetric(element.stiffness);
  });

  it("CST stiffness is invariant under clockwise reordering after the matching DOF permutation", () => {
    const ccw = computeCSTElementMatrices(triangle, material);
    const cwNodes: [Node2D, Node2D, Node2D] = [triangle[0], triangle[2], triangle[1]];
    const cw = computeCSTElementMatrices(cwNodes, material);
    const permutation = [0, 1, 4, 5, 2, 3];
    const scale = maxAbs(ccw.stiffness.flat());
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        expect(Math.abs(cw.stiffness[i][j] - ccw.stiffness[permutation[i]][permutation[j]]))
          .toBeLessThan(scale * 1e-12);
      }
    }
  });

  it("rejects a degenerate CST triangle", () => {
    const degenerate: [Node2D, Node2D, Node2D] = [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 1, y: 1 },
      { id: "c", x: 2, y: 2 }
    ];
    expect(() => computeCSTElementMatrices(degenerate, material)).toThrow(/zero or invalid area/i);
  });

  it("Q4 shape functions reproduce physical coordinates throughout a distorted parent element", () => {
    const points = [
      [-1, -1], [1, -1], [1, 1], [-1, 1],
      [0, 0], [-0.81, 0.27], [0.42, -0.63], [0.9, 0.75]
    ] as const;
    for (const [xi, eta] of points) {
      const N = q4ShapeFunctions(xi, eta);
      const x = N.reduce((sum, value, index) => sum + value * quadrilateral[index].x, 0);
      const y = N.reduce((sum, value, index) => sum + value * quadrilateral[index].y, 0);
      expect(N.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 14);
      if (xi === -1 && eta === -1) {
        expect(x).toBeCloseTo(quadrilateral[0].x, 14);
        expect(y).toBeCloseTo(quadrilateral[0].y, 14);
      }
      if (xi === 1 && eta === -1) {
        expect(x).toBeCloseTo(quadrilateral[1].x, 14);
        expect(y).toBeCloseTo(quadrilateral[1].y, 14);
      }
      if (xi === 1 && eta === 1) {
        expect(x).toBeCloseTo(quadrilateral[2].x, 14);
        expect(y).toBeCloseTo(quadrilateral[2].y, 14);
      }
      if (xi === -1 && eta === 1) {
        expect(x).toBeCloseTo(quadrilateral[3].x, 14);
        expect(y).toBeCloseTo(quadrilateral[3].y, 14);
      }
      if (xi === 0 && eta === 0) {
        expect(x).toBeCloseTo(quadrilateral.reduce((sum, node) => sum + node.x, 0) / 4, 14);
        expect(y).toBeCloseTo(quadrilateral.reduce((sum, node) => sum + node.y, 0) / 4, 14);
      }
    }
  });

  it.each(["plane-stress", "plane-strain"] as const)(
    "Q4 %s B matrices reproduce the same affine strain at every Gauss point",
    formulation => {
      const element = computeQ4ElementMatrices(quadrilateral, material, formulation);
      const ue = affineDofs(quadrilateral);
      expect(element.integrationPoints).toHaveLength(4);
      for (const point of element.integrationPoints) {
        expectVectorClose(multiply(point.B, ue), affine.strain);
      }
      expectSymmetric(element.stiffness);
    }
  );

  it("rejects a clockwise Q4 mapping with a negative Jacobian", () => {
    const clockwise: [Node2D, Node2D, Node2D, Node2D] = [
      quadrilateral[0], quadrilateral[3], quadrilateral[2], quadrilateral[1]
    ];
    expect(() => computeQ4ElementMatrices(clockwise, material)).toThrow(/non-positive.*Jacobian/i);
  });
});
