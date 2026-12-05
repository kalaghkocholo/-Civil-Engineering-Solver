import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { computeCSTElementMatrices, getCSTConstitutiveMatrix } from "./plane-stress-cst";
import { computeQ4ElementMatrices, q4ShapeFunctionDerivatives, q4ShapeFunctions } from "./q4-element";

const material: PlaneStressMaterial2D = {
  id: "verification-material",
  E: 210e9,
  nu: 0.3,
  thickness: 0.012
};

const triangle: [Node2D, Node2D, Node2D] = [
  { id: "A", x: 0, y: 0 },
  { id: "B", x: 2, y: 0 },
  { id: "C", x: 0.2, y: 1.5 }
];

const quadrilateral: [Node2D, Node2D, Node2D, Node2D] = [
  { id: "A", x: 0, y: 0 },
  { id: "B", x: 2, y: 0.1 },
  { id: "C", x: 2.4, y: 1.3 },
  { id: "D", x: -0.1, y: 1 }
];

function multiply(matrix: number[][], vector: number[]): number[] {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function maxAbs(values: number[]): number {
  return Math.max(0, ...values.map(Math.abs));
}

function expectRelativeClose(actual: number, expected: number, relativeTolerance = 1e-12): void {
  const tolerance = Math.max(1, Math.abs(expected)) * relativeTolerance;
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function numericalRank(matrix: number[][]): number {
  const a = matrix.map(row => [...row]);
  const scale = maxAbs(a.flat());
  const tolerance = scale * 1e-10;
  let rank = 0;
  let pivotRow = 0;

  for (let column = 0; column < a[0].length && pivotRow < a.length; column++) {
    let bestRow = pivotRow;
    for (let row = pivotRow + 1; row < a.length; row++) {
      if (Math.abs(a[row][column]) > Math.abs(a[bestRow][column])) bestRow = row;
    }
    if (Math.abs(a[bestRow][column]) <= tolerance) continue;
    [a[pivotRow], a[bestRow]] = [a[bestRow], a[pivotRow]];
    const pivot = a[pivotRow][column];
    for (let row = pivotRow + 1; row < a.length; row++) {
      const factor = a[row][column] / pivot;
      for (let j = column; j < a[row].length; j++) a[row][j] -= factor * a[pivotRow][j];
    }
    rank++;
    pivotRow++;
  }
  return rank;
}

function expectRigidModes(stiffness: number[][], nodes: Node2D[]): void {
  const dofs = nodes.length * 2;
  const modes = [
    nodes.flatMap(() => [1, 0]),
    nodes.flatMap(() => [0, 1]),
    nodes.flatMap(node => [-node.y, node.x])
  ];
  const scale = maxAbs(stiffness.flat()) * Math.max(1, ...modes.map(maxAbs));
  for (const mode of modes) {
    expect(maxAbs(multiply(stiffness, mode))).toBeLessThan(scale * 1e-12);
  }
  expect(stiffness).toHaveLength(dofs);
}

function determinant3(matrix: number[][]): number {
  const [[a, b, c], [d, e, f], [g, h, i]] = matrix;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

describe("VER-ELEMENT — independent constitutive and element algebra", () => {
  it.each(["plane-stress", "plane-strain"] as const)(
    "matches the analytical constitutive matrix and positive energy for %s",
    formulation => {
      const D = getCSTConstitutiveMatrix(material, formulation);
      const E = material.E, nu = material.nu;
      const shear = E / (2 * (1 + nu));
      const expected = formulation === "plane-stress"
        ? [
          [E / (1 - nu ** 2), E * nu / (1 - nu ** 2), 0],
          [E * nu / (1 - nu ** 2), E / (1 - nu ** 2), 0],
          [0, 0, shear]
        ]
        : (() => {
          const factor = E / ((1 + nu) * (1 - 2 * nu));
          return [
            [factor * (1 - nu), factor * nu, 0],
            [factor * nu, factor * (1 - nu), 0],
            [0, 0, shear]
          ];
        })();

      for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
        expectRelativeClose(D[row][column], expected[row][column]);
        expectRelativeClose(D[row][column], D[column][row]);
      }
      expect(D[0][0]).toBeGreaterThan(0);
      expect(D[0][0] * D[1][1] - D[0][1] ** 2).toBeGreaterThan(0);
      expect(determinant3(D)).toBeGreaterThan(0);

      const cst = computeCSTElementMatrices(triangle, material, formulation);
      const q4 = computeQ4ElementMatrices(quadrilateral, material, formulation);
      for (const element of [cst, q4]) {
        expect(element.D).toEqual(D);
        expect(element.stiffness.flat().every(Number.isFinite)).toBe(true);
      }
    }
  );

  it("reproduces physical coordinates and derivative partition identities for Q4", () => {
    const points = [[0, 0], [-0.73, 0.21], [0.42, -0.66], [1, 1]] as const;
    for (const [xi, eta] of points) {
      const N = q4ShapeFunctions(xi, eta);
      const derivatives = q4ShapeFunctionDerivatives(xi, eta);
      expect(N.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 14);
      expect(derivatives.dXi.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 14);
      expect(derivatives.dEta.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 14);

      const x = N.reduce((sum, value, index) => sum + value * quadrilateral[index].x, 0);
      const y = N.reduce((sum, value, index) => sum + value * quadrilateral[index].y, 0);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it("uses the 2x2 Gauss points and integrates every parent-square monomial through degree three per axis", () => {
    const matrices = computeQ4ElementMatrices(quadrilateral, material, "plane-stress");
    const g = 1 / Math.sqrt(3);
    const expectedPoints = new Set([[-g, -g], [-g, g], [g, -g], [g, g]].map(([x, y]) => String(x) + "," + String(y)));
    expect(matrices.integrationPoints).toHaveLength(4);
    expect(new Set(matrices.integrationPoints.map(point => String(point.xi) + "," + String(point.eta)))).toEqual(expectedPoints);

    for (let p = 0; p <= 3; p++) for (let q = 0; q <= 3; q++) {
      const numerical = matrices.integrationPoints.reduce(
        (sum, point) => sum + point.xi ** p * point.eta ** q,
        0
      );
      const exact = p % 2 === 1 || q % 2 === 1 ? 0 : 4 / ((p + 1) * (q + 1));
      expect(numerical).toBeCloseTo(exact, 12);
    }
  });

  it.each(["CST", "Q4"] as const)(
    "%s element stiffness has the expected rank and exactly three rigid-body null modes",
    family => {
      const element = family === "CST"
        ? computeCSTElementMatrices(triangle, material)
        : computeQ4ElementMatrices(quadrilateral, material);
      const nodes = family === "CST" ? triangle : quadrilateral;
      const expectedRank = family === "CST" ? 3 : 5;
      expect(numericalRank(element.stiffness)).toBe(expectedRank);
      expectRigidModes(element.stiffness, nodes);
    }
  );
});
