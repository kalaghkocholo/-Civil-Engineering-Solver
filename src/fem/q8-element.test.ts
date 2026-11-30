import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import {
  computeQ8ElementMatrices,
  evaluateQ8ElementStateAtNaturalPoint,
  evaluateQ8ElementStateAtPhysicalPoint,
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

function symmetricEigenvalues(matrix: number[][]): number[] {
  const a = matrix.map(row => [...row]);
  const n = a.length;
  const tolerance = Math.max(...a.flat().map(Math.abs)) * 1e-13;
  for (let iteration = 0; iteration < 100 * n * n; iteration++) {
    let p = 0, q = 1, largest = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (Math.abs(a[i][j]) > largest) {
        largest = Math.abs(a[i][j]);
        p = i;
        q = j;
      }
    }
    if (largest <= tolerance) return a.map((row, i) => row[i]).sort((x, y) => x - y);
    const angle = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(angle), sn = Math.sin(angle);
    const app = a[p][p], aqq = a[q][q], apq = a[p][q];
    for (let k = 0; k < n; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p], akq = a[k][q];
      a[k][p] = a[p][k] = c * akp - sn * akq;
      a[k][q] = a[q][k] = sn * akp + c * akq;
    }
    a[p][p] = c * c * app - 2 * sn * c * apq + sn * sn * aqq;
    a[q][q] = sn * sn * app + 2 * sn * c * apq + c * c * aqq;
    a[p][q] = a[q][p] = 0;
  }
  throw new Error("Jacobi eigenvalue iteration did not converge.");
}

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
        const expectedSx = material.E / (1 - material.nu ** 2) * (0.03 + material.nu * 0.08);
        const expectedSy = material.E / (1 - material.nu ** 2) * (material.nu * 0.03 + 0.08);
        const expectedTxy = material.E / (2 * (1 + material.nu)) * 0.03;
        expect(state.stress.sx).toBeCloseTo(expectedSx, 2);
        expect(state.stress.sy).toBeCloseTo(expectedSy, 2);
        expect(state.stress.txy).toBeCloseTo(expectedTxy, 2);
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

  it("has exactly three near-zero eigenvalues and thirteen positive eigenvalues", () => {
    const { stiffness } = computeQ8ElementMatrices(nodes, material);
    const eigenvalues = symmetricEigenvalues(stiffness);
    const spectralScale = Math.max(...eigenvalues.map(Math.abs));
    const zeroTolerance = spectralScale * 1e-9;
    expect(eigenvalues.filter(value => Math.abs(value) <= zeroTolerance)).toHaveLength(3);
    expect(eigenvalues[3]).toBeGreaterThan(zeroTolerance);
    expect(eigenvalues[0]).toBeGreaterThan(-zeroTolerance);
  });

  it("matches 3x3 and 5x5 stiffness integration on an affine rectangular Q8 mapping", () => {
    const rectangle: typeof nodes = [
      { id: "r1", x: 0, y: 0 }, { id: "r2", x: 4, y: 0 },
      { id: "r3", x: 4, y: 2 }, { id: "r4", x: 0, y: 2 },
      { id: "r5", x: 2, y: 0 }, { id: "r6", x: 4, y: 1 },
      { id: "r7", x: 2, y: 2 }, { id: "r8", x: 0, y: 1 }
    ];
    const standard = computeQ8ElementMatrices(rectangle, material, "plane-stress", 3);
    const reference = computeQ8ElementMatrices(rectangle, material, "plane-stress", 5);
    expect(standard.area).toBeCloseTo(8, 12);
    expect(reference.area).toBeCloseTo(8, 12);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      expect(standard.stiffness[i][j]).toBeCloseTo(reference.stiffness[i][j], 5);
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

  it("recovers the exact Q8 state at a physical point through inverse isoparametric mapping", () => {
    const displacement = nodes.flatMap(node => [
      0.7 + 0.03 * node.x - 0.02 * node.y,
      -0.4 + 0.05 * node.x + 0.08 * node.y
    ]) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    const xi = 0.31, eta = -0.27;
    const shape = q8ShapeFunctions(xi, eta);
    const x = shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0);
    const y = shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0);
    const state = evaluateQ8ElementStateAtPhysicalPoint(nodes, material, displacement, x, y);
    expect(state.naturalCoordinates.xi).toBeCloseTo(xi, 10);
    expect(state.naturalCoordinates.eta).toBeCloseTo(eta, 10);
    expect(state.mappingResidual).toBeLessThan(1e-10);
    expect(state.physicalPoint.x).toBe(x);
    expect(state.physicalPoint.y).toBe(y);
    expect(state.strain.ex).toBeCloseTo(0.03, 11);
    expect(state.strain.ey).toBeCloseTo(0.08, 11);
    expect(state.strain.gammaXY).toBeCloseTo(0.03, 11);
  });


  it("recovers physical points robustly when the element is far from the global origin", () => {
    const translatedNodes = nodes.map(node => ({
      ...node, x: node.x + 1e9, y: node.y - 1e9
    })) as typeof nodes;
    const displacement = nodes.flatMap(node => [
      0.7 + 0.03 * node.x - 0.02 * node.y,
      -0.4 + 0.05 * node.x + 0.08 * node.y
    ]) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    const xi = 0.31, eta = -0.27;
    const shape = q8ShapeFunctions(xi, eta);
    const x = shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0) + 1e9;
    const y = shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0) - 1e9;
    const state = evaluateQ8ElementStateAtPhysicalPoint(
      translatedNodes, material, displacement, x, y
    );
    expect(state.naturalCoordinates.xi).toBeCloseTo(xi, 5);
    expect(state.naturalCoordinates.eta).toBeCloseTo(eta, 5);
    expect(state.mappingResidual).toBeLessThan(1e-6);
    expect(state.strain.ex).toBeCloseTo(0.03, 5);
    expect(state.strain.ey).toBeCloseTo(0.08, 5);
  });

  it("rejects a malformed displacement vector for physical-point recovery", () => {
    expect(() => evaluateQ8ElementStateAtPhysicalPoint(
      nodes, material, [0, 1] as unknown as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number], 0, 0
    )).toThrow(/exactly 16 finite values/);
  });

  it("rejects physical points outside the isoparametric element", () => {
    const displacement = Array(16).fill(0) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    expect(() => evaluateQ8ElementStateAtPhysicalPoint(
      nodes, material, displacement, 10, 10
    )).toThrow();
  });

});
