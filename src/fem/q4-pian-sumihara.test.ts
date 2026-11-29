import { describe, expect, it } from "vitest";
import { computeQ4ElementMatrices } from "./q4-element";
import {
  computeQ4PianSumiharaElementMatrices,
  recoverQ4PianSumiharaElementState
} from "./q4-pian-sumihara";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";

const material: PlaneStressMaterial2D = { id: "PS-M", E: 210e9, nu: 0.3, thickness: 0.2 };

function affineDisplacement(nodes: Node2D[]): [number, number, number, number, number, number, number, number] {
  return nodes.flatMap(node => [
    1e-3 + 2e-4 * node.x + 3e-4 * node.y,
    -2e-3 - 1e-4 * node.x + 4e-4 * node.y
  ]) as [number, number, number, number, number, number, number, number];
}

function multiplyMatrixVector(matrix: number[][], vector: number[]) {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function symmetricEigenvalues(matrix: number[][]): number[] {
  const scale = Math.max(...matrix.flat().map(value => Math.abs(value)));
  const a = matrix.map(row => row.map(value => value / scale));
  for (let iteration = 0; iteration < 2000; iteration++) {
    let p = 0, q = 1, largest = 0;
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      if (Math.abs(a[i][j]) > largest) {
        largest = Math.abs(a[i][j]);
        p = i;
        q = j;
      }
    }
    if (largest < 1e-14) break;
    const tau = (a[q][q] - a[p][p]) / (2 * a[p][q]);
    const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    const app = a[p][p], aqq = a[q][q], apq = a[p][q];
    a[p][p] = app - t * apq;
    a[q][q] = aqq + t * apq;
    a[p][q] = 0;
    a[q][p] = 0;
    for (let k = 0; k < a.length; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p], akq = a[k][q];
      a[k][p] = c * akp - s * akq;
      a[p][k] = a[k][p];
      a[k][q] = s * akp + c * akq;
      a[q][k] = a[k][q];
    }
  }
  return a.map((row, index) => row[index]).sort((left, right) => left - right);
}

describe("Pian-Sumihara five-parameter Q4", () => {
  it.each([
    ["rectangle", [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
    ]],
    ["skew quadrilateral", [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.3 },
      { id: "C", x: 2.2, y: 1.4 }, { id: "D", x: 0.1, y: 1 }
    ]],
    ["distorted convex quadrilateral", [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2.6, y: 1.2 }, { id: "D", x: 0.2, y: 0.8 }
    ]]
  ])("passes a constant-strain patch on a %s", (_name, nodes) => {
    const quad = nodes as [Node2D, Node2D, Node2D, Node2D];
    const displacement = affineDisplacement(quad);
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const ps = computeQ4PianSumiharaElementMatrices(quad, material, formulation);
      const standard = computeQ4ElementMatrices(quad, material, formulation);
      const recovered = recoverQ4PianSumiharaElementState(ps, displacement, material, formulation);
      const standardForce = multiplyMatrixVector(standard.stiffness, displacement);
      const psForce = multiplyMatrixVector(ps.stiffness, displacement);
      for (let i = 0; i < 8; i++) {
        const scale = Math.max(1, Math.abs(standardForce[i]));
        expect(Math.abs(psForce[i] - standardForce[i]) / scale).toBeLessThan(1e-10);
      }
      for (const point of recovered) {
        expect(point.strain.ex).toBeCloseTo(2e-4, 9);
        expect(point.strain.ey).toBeCloseTo(4e-4, 9);
        expect(point.strain.gammaXY).toBeCloseTo(2e-4, 9);
      }
      const expectedStress = ps.D.map(row => row.reduce((sum, value, index) =>
        sum + value * [2e-4, 4e-4, 2e-4][index], 0));
      for (const point of recovered) {
        expect(point.stress.sx).toBeCloseTo(expectedStress[0], 5);
        expect(point.stress.sy).toBeCloseTo(expectedStress[1], 5);
        expect(point.stress.txy).toBeCloseTo(expectedStress[2], 5);
      }
    }
  });

  it.each([
    ["rectangle", [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
    ]],
    ["skew quadrilateral", [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.3 },
      { id: "C", x: 2.2, y: 1.4 }, { id: "D", x: 0.1, y: 1 }
    ]],
    ["distorted convex quadrilateral", [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2.6, y: 1.2 }, { id: "D", x: 0.2, y: 0.8 }
    ]]
  ])("has exactly three rigid-body modes and five positive deformational modes on a %s", (_name, nodes) => {
    const quad = nodes as [Node2D, Node2D, Node2D, Node2D];
    const stiffness = computeQ4PianSumiharaElementMatrices(quad, material).stiffness;
    const eigenvalues = symmetricEigenvalues(stiffness);
    expect(eigenvalues.slice(0, 3).every(value => Math.abs(value) < 1e-9)).toBe(true);
    expect(eigenvalues[3]).toBeGreaterThan(1e-9);
    expect(eigenvalues[7]).toBeGreaterThan(1e-9);

    const centerX = quad.reduce((sum, node) => sum + node.x, 0) / 4;
    const centerY = quad.reduce((sum, node) => sum + node.y, 0) / 4;
    const length = Math.max(
      Math.hypot(Math.max(...quad.map(node => node.x)) - Math.min(...quad.map(node => node.x)),
        Math.max(...quad.map(node => node.y)) - Math.min(...quad.map(node => node.y))),
      Number.MIN_VALUE
    );
    const rigidModes = [
      quad.flatMap(() => [1, 0]),
      quad.flatMap(() => [0, 1]),
      quad.flatMap(node => [-(node.y - centerY) / length, (node.x - centerX) / length])
    ];
    const stiffnessScale = Math.max(...stiffness.flat().map(value => Math.abs(value)));
    for (const mode of rigidModes) {
      const residual = multiplyMatrixVector(stiffness, mode);
      expect(Math.max(...residual.map(value => Math.abs(value))) / stiffnessScale).toBeLessThan(1e-10);
    }
  });

  it("returns a symmetric condensed stiffness with nonnegative strain energy", () => {
    const nodes: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2.2, y: 1.4 }, { id: "D", x: 0.1, y: 1 }
    ];
    const matrices = computeQ4PianSumiharaElementMatrices(nodes, material);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      expect(matrices.stiffness[i][j]).toBeCloseTo(matrices.stiffness[j][i], 10);
    }
    const probe = [0.3, -0.2, 0.7, 0.1, -0.4, 0.6, 0.2, -0.5];
    const force = multiplyMatrixVector(matrices.stiffness, probe);
    const energy = probe.reduce((sum, value, index) => sum + value * force[index], 0);
    expect(energy).toBeGreaterThan(0);
  });

  it("remains finite for a near-incompressible plane-strain patch", () => {
    const nearIncompressible = { ...material, nu: 0.499 };
    const nodes: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.3 },
      { id: "C", x: 2.2, y: 1.4 }, { id: "D", x: 0.1, y: 1 }
    ];
    const matrices = computeQ4PianSumiharaElementMatrices(nodes, nearIncompressible, "plane-strain");
    const recovered = recoverQ4PianSumiharaElementState(
      matrices, affineDisplacement(nodes), nearIncompressible, "plane-strain"
    );
    expect(matrices.stiffness.flat().every(Number.isFinite)).toBe(true);
    expect(recovered).toHaveLength(4);
    for (const point of recovered) {
      expect(Number.isFinite(point.stress.sx)).toBe(true);
      expect(Number.isFinite(point.stress.sy)).toBe(true);
      expect(Number.isFinite(point.stress.sz)).toBe(true);
      expect(Number.isFinite(point.vonMises)).toBe(true);
    }
  });
  it("rejects inverted geometry and non-finite recovery input", () => {
    const inverted: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 0, y: 1 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 2, y: 0 }
    ];
    expect(() => computeQ4PianSumiharaElementMatrices(inverted, material)).toThrow(/Jacobian/);
    const valid: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
    ];
    const matrices = computeQ4PianSumiharaElementMatrices(valid, material);
    expect(() => recoverQ4PianSumiharaElementState(
      matrices, [0, 0, 0, 0, 0, 0, Number.NaN, 0], material
    )).toThrow(/finite/);
  });
});
