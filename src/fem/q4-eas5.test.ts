import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { computeQ4ElementMatrices } from "./q4-element";
import { getCSTConstitutiveMatrix } from "./plane-stress-cst";
import { computeQ4EAS5ElementMatrices, recoverQ4EAS5ElementState } from "./q4-eas5";

const material: PlaneStressMaterial2D = { id: "EAS5-M", E: 210e9, nu: 0.3, thickness: 0.2 };
type Quad = [Node2D, Node2D, Node2D, Node2D];

function affineDisplacement(nodes: Node2D[]): [number, number, number, number, number, number, number, number] {
  return nodes.flatMap(node => [
    1e-3 + 2e-4 * node.x + 3e-4 * node.y,
    -2e-3 - 1e-4 * node.x + 4e-4 * node.y
  ]) as [number, number, number, number, number, number, number, number];
}
function multiplyVector(matrix: number[][], vector: number[]): number[] {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}
function symmetricEigenvalues(matrix: number[][]): number[] {
  const scale = Math.max(...matrix.flat().map(Math.abs));
  const a = matrix.map(row => row.map(value => value / scale));
  for (let iteration = 0; iteration < 2000; iteration++) {
    let p = 0, q = 1, largest = 0;
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      if (Math.abs(a[i][j]) > largest) { largest = Math.abs(a[i][j]); p = i; q = j; }
    }
    if (largest < 1e-14) break;
    const tau = (a[q][q] - a[p][p]) / (2 * a[p][q]);
    const t = Math.sign(tau || 1) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t), s = t * c;
    const app = a[p][p], aqq = a[q][q], apq = a[p][q];
    a[p][p] = app - t * apq; a[q][q] = aqq + t * apq; a[p][q] = 0; a[q][p] = 0;
    for (let k = 0; k < a.length; k++) if (k !== p && k !== q) {
      const akp = a[k][p], akq = a[k][q];
      a[k][p] = c * akp - s * akq; a[p][k] = a[k][p];
      a[k][q] = s * akp + c * akq; a[q][k] = a[k][q];
    }
  }
  return a.map((row, index) => row[index]).sort((a, b) => a - b);
}
const geometries: [string, Quad][] = [
  ["rectangle", [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
    { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
  ]],
  ["skew quadrilateral", [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.3 },
    { id: "C", x: 2.2, y: 1.4 }, { id: "D", x: 0.1, y: 1 }
  ]],
  ["severely distorted convex quadrilateral", [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 4, y: 0 },
    { id: "C", x: 2.5, y: 0.45 }, { id: "D", x: -0.2, y: 1 }
  ]]
];

describe("Simo-Rifai five-parameter Q4 EAS5", () => {
  it.each(geometries)("passes the affine constant-strain patch on a %s", (_name, nodes) => {
    const displacement = affineDisplacement(nodes);
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const eas = computeQ4EAS5ElementMatrices(nodes, material, formulation);
      const compatible = computeQ4ElementMatrices(nodes, material, formulation);
      const forceEas = multiplyVector(eas.stiffness, displacement);
      const forceCompatible = multiplyVector(compatible.stiffness, displacement);
      for (let dof = 0; dof < 8; dof++) {
        expect(Math.abs(forceEas[dof] - forceCompatible[dof])).toBeLessThan(1e-9 * Math.max(1, Math.abs(forceCompatible[dof])));
      }
      const states = recoverQ4EAS5ElementState(eas, displacement, material, formulation);
      const expectedStrain = [2e-4, 4e-4, 2e-4];
      const D = getCSTConstitutiveMatrix(material, formulation);
      const expectedStress = D.map(row => row.reduce((sum, value, i) => sum + value * expectedStrain[i], 0));
      expect(states.integrationPoints).toHaveLength(4);
      for (const state of states.integrationPoints) {
        expect(state.strain.ex).toBeCloseTo(expectedStrain[0], 9);
        expect(state.strain.ey).toBeCloseTo(expectedStrain[1], 9);
        expect(state.strain.gammaXY).toBeCloseTo(expectedStrain[2], 9);
        expect(state.stress.sx).toBeCloseTo(expectedStress[0], 5);
        expect(state.stress.sy).toBeCloseTo(expectedStress[1], 5);
        expect(state.stress.txy).toBeCloseTo(expectedStress[2], 5);
      }
    }
  });

  it.each(geometries)("has exactly three rigid modes and five positive deformational modes on a %s", (_name, nodes) => {
    const stiffness = computeQ4EAS5ElementMatrices(nodes, material).stiffness;
    const eigenvalues = symmetricEigenvalues(stiffness);
    const scale = Math.max(...eigenvalues.map(Math.abs));
    expect(eigenvalues.slice(0, 3).every(value => Math.abs(value) / scale < 1e-9)).toBe(true);
    expect(eigenvalues[3] / scale).toBeGreaterThan(1e-10);
    expect(eigenvalues[7] / scale).toBeGreaterThan(1e-10);
  });

  it("is invariant to cyclic local node numbering with orientation preserved", () => {
    const nodes = geometries[1][1];
    const cyclicNodes = [nodes[1], nodes[2], nodes[3], nodes[0]] as Quad;
    const original = computeQ4EAS5ElementMatrices(nodes, material);
    const cyclic = computeQ4EAS5ElementMatrices(cyclicNodes, material);
    const oldDof = [2, 3, 4, 5, 6, 7, 0, 1];
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const expected = original.stiffness[oldDof[i]][oldDof[j]];
      expect(Math.abs(cyclic.stiffness[i][j] - expected))
        .toBeLessThan(1e-12 * Math.max(1, Math.abs(expected)));
    }
    const displacement = affineDisplacement(nodes);
    const cyclicDisplacement = oldDof.map(index => displacement[index]);
    const energy = (K: number[][], u: number[]) =>
      u.reduce((sum, value, i) => sum + value * K[i].reduce((row, kij, j) => row + kij * u[j], 0), 0);
    const originalEnergy = energy(original.stiffness, displacement);
    const cyclicEnergy = energy(cyclic.stiffness, cyclicDisplacement);
    expect(Math.abs(cyclicEnergy - originalEnergy))
      .toBeLessThan(1e-12 * Math.max(1, Math.abs(originalEnergy)));
  });

  it.each(geometries)("keeps the five-mode internal matrix positive definite on a %s", (_name, nodes) => {
    const eas = computeQ4EAS5ElementMatrices(nodes, material);
    const eigenvalues = symmetricEigenvalues(eas.internalH);
    expect(eigenvalues).toHaveLength(5);
    expect(eigenvalues.every(Number.isFinite)).toBe(true);
    expect(eigenvalues[0]).toBeGreaterThan(0);
    expect(eas.internalH.every((row, i) => row.every((value, j) =>
      Math.abs(value - eas.internalH[j][i]) <= 1e-12 * Math.max(1, Math.abs(value))
    ))).toBe(true);
  });

  it("is objective under a rigid 90-degree rotation of the element and displacement field", () => {
    const nodes = geometries[1][1];
    const rotatedNodes = nodes.map(node => ({ ...node, x: -node.y, y: node.x })) as Quad;
    const displacement = affineDisplacement(nodes);
    const rotatedDisplacement = displacement.flatMap((_, index) =>
      index % 2 === 0 ? [-displacement[index + 1]] : [displacement[index - 1]]);
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const original = computeQ4EAS5ElementMatrices(nodes, material, formulation);
      const rotated = computeQ4EAS5ElementMatrices(rotatedNodes, material, formulation);
      const energy = (K: number[][], u: number[]) =>
        u.reduce((sum, value, i) => sum + value * K[i].reduce((row, kij, j) => row + kij * u[j], 0), 0);
      expect(energy(rotated.stiffness, rotatedDisplacement))
        .toBeCloseTo(energy(original.stiffness, displacement), 8);
    }
  });

  it("condenses internal modes into a symmetric positive-semidefinite stiffness", () => {
    const nodes = geometries[1][1];
    const eas = computeQ4EAS5ElementMatrices(nodes, material);
    const standard = computeQ4ElementMatrices(nodes, material, "plane-stress");
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      expect(eas.stiffness[i][j]).toBeCloseTo(eas.stiffness[j][i], 10);
    }
    const probe = [0.3, -0.2, 0.7, 0.1, -0.4, 0.6, 0.2, -0.5];
    const energy = probe.reduce((sum, value, i) => sum + value * multiplyVector(eas.stiffness, probe)[i], 0);
    expect(energy).toBeGreaterThan(0);
    expect(eas.stiffness.flat().every(Number.isFinite)).toBe(true);
    expect(standard.stiffness.flat().every(Number.isFinite)).toBe(true);
  });

  it.each([
    ["plane-stress", 0], ["plane-stress", 0.3], ["plane-stress", 0.49],
    ["plane-strain", 0], ["plane-strain", 0.3], ["plane-strain", 0.45], ["plane-strain", 0.499]
  ] as const)("remains finite for %s with nu=%s", (formulation, nu) => {
    const testMaterial = { ...material, nu };
    const nodes = geometries[1][1];
    const matrices = computeQ4EAS5ElementMatrices(nodes, testMaterial, formulation);
    const states = recoverQ4EAS5ElementState(matrices, affineDisplacement(nodes), testMaterial, formulation);
    expect(matrices.stiffness.flat().every(Number.isFinite)).toBe(true);
    expect(states.integrationPoints.every(point => [
      point.strain.ex, point.strain.ey, point.strain.gammaXY,
      point.stress.sx, point.stress.sy, point.stress.txy, point.stress.sz, point.vonMises
    ].every(Number.isFinite))).toBe(true);
  });

  it("rejects inverted geometry and non-finite recovery inputs", () => {
    const inverted: Quad = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 0, y: 1 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 2, y: 0 }
    ];
    expect(() => computeQ4EAS5ElementMatrices(inverted, material)).toThrow(/Jacobian/);
    const valid = geometries[0][1];
    const matrices = computeQ4EAS5ElementMatrices(valid, material);
    expect(() => recoverQ4EAS5ElementState(
      matrices, [0, 0, 0, 0, 0, 0, Number.NaN, 0], material
    )).toThrow(/finite/);

  it.each(geometries)("preserves stiffness covariance under a 30-degree rigid rotation for %s", (_name, nodes) => {
    const angle = Math.PI / 6;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const rotatedNodes: Quad = nodes.map(node => ({
      ...node,
      x: c * node.x - s * node.y,
      y: s * node.x + c * node.y
    })) as Quad;
    const dofRotation = Array.from({ length: 8 }, () => Array(8).fill(0) as number[]);
    for (let node = 0; node < 4; node++) {
      dofRotation[2 * node][2 * node] = c;
      dofRotation[2 * node][2 * node + 1] = -s;
      dofRotation[2 * node + 1][2 * node] = s;
      dofRotation[2 * node + 1][2 * node + 1] = c;
    }
    const transpose = (matrix: number[][]) =>
      matrix[0].map((_, column) => matrix.map(row => row[column]));
    const multiply = (a: number[][], b: number[][]) =>
      a.map(row => b[0].map((_, column) =>
        row.reduce((sum, value, index) => sum + value * b[index][column], 0)
      ));
    const frobenius = (matrix: number[][]) =>
      Math.sqrt(matrix.flat().reduce((sum, value) => sum + value * value, 0));
    for (const formulation of ["plane-stress", "plane-strain"] as const) {
      const original = computeQ4EAS5ElementMatrices(nodes, material, formulation);
      const rotated = computeQ4EAS5ElementMatrices(rotatedNodes, material, formulation);
      const expectedRotated = multiply(
        dofRotation,
        multiply(original.stiffness, transpose(dofRotation))
      );
      const difference = rotated.stiffness.map((row, i) =>
        row.map((value, j) => value - expectedRotated[i][j])
      );
      expect(frobenius(difference) / frobenius(rotated.stiffness)).toBeLessThan(1e-10);
    }
  });
  });
});
