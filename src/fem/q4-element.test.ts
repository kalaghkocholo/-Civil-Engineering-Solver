import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import {
  computeQ4ElementMatrices, evaluateQ4ElementStateAtNaturalPoint, q4ShapeFunctionDerivatives, q4ShapeFunctions, recoverQ4ElementState
} from "./q4-element";

const nodes: [Node2D, Node2D, Node2D, Node2D] = [
  { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
  { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
];
const material: PlaneStressMaterial2D = { id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 };

describe("Bilinear Q4 quadrilateral element", () => {
  it("satisfies shape-function partition of unity and derivative completeness", () => {
    for (const [xi, eta] of [[0, 0], [-0.4, 0.7], [1, -1]] as const) {
      const N = q4ShapeFunctions(xi, eta);
      const derivatives = q4ShapeFunctionDerivatives(xi, eta);
      expect(N.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 14);
      expect(derivatives.dXi.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 14);
      expect(derivatives.dEta.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 14);
    }
    expect(q4ShapeFunctions(0, 0)).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it("integrates a rectangular Q4 element with symmetric stiffness", () => {
    const matrices = computeQ4ElementMatrices(nodes, material);
    expect(matrices.area).toBeCloseTo(2, 12);
    expect(matrices.integrationPoints).toHaveLength(4);
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) expect(matrices.stiffness[i][j]).toBeCloseTo(matrices.stiffness[j][i], 5);
    }
  });

  it("rejects a concave element whose corner Jacobian is non-positive", () => {
    const concave: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 2 }, { id: "D", x: 1, y: 0.8 }
    ];
    expect(() => computeQ4ElementMatrices(concave, material)).toThrow(/Jacobian/);
  });

  it("rejects non-finite TypeScript displacement data", () => {
    const matrices = computeQ4ElementMatrices(nodes, material);
    expect(() => recoverQ4ElementState(matrices, [NaN, 0, 0, 0, 0, 0, 0, 0], material))
      .toThrow(/finite/);
  });

  it("has zero internal force for rigid translations", () => {
    const matrices = computeQ4ElementMatrices(nodes, material);
    const displacement = [0.012, -0.004, 0.012, -0.004, 0.012, -0.004, 0.012, -0.004];
    const internal = matrices.stiffness.map(row => row.reduce((sum, value, index) => sum + value * displacement[index], 0));
    expect(Math.max(...internal.map(Math.abs))).toBeLessThan(1e-5);
  });

  it("recovers constant affine strain and plane-stress response at all Gauss points", () => {
    const ex = 1e-4, ey = -2e-4, gamma = 3e-4;
    const displacement = nodes.flatMap(node => [
      ex * node.x + gamma * node.y / 2,
      ey * node.y + gamma * node.x / 2
    ]) as [number, number, number, number, number, number, number, number];
    const matrices = computeQ4ElementMatrices(nodes, material);
    const state = recoverQ4ElementState(matrices, displacement, material);
    const factor = material.E / (1 - material.nu ** 2);
    const expectedSx = factor * (ex + material.nu * ey);
    const expectedSy = factor * (material.nu * ex + ey);
    const expectedTxy = material.E / (2 * (1 + material.nu)) * gamma;
    expect(state.integrationPoints).toHaveLength(4);
    for (const point of state.integrationPoints) {
      expect(point.strain.ex).toBeCloseTo(ex, 12);
      expect(point.strain.ey).toBeCloseTo(ey, 12);
      expect(point.strain.gammaXY).toBeCloseTo(gamma, 12);
      expect(point.stress.sx).toBeCloseTo(expectedSx, 3);
      expect(point.stress.sy).toBeCloseTo(expectedSy, 3);
      expect(point.stress.txy).toBeCloseTo(expectedTxy, 3);
      expect(point.stress.sz).toBe(0);
    }
  });

  it("passes an affine patch on a skewed parallelogram Jacobian", () => {
    const skewed: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.2 },
      { id: "C", x: 2.5, y: 1.2 }, { id: "D", x: 0.5, y: 1 }
    ];
    const ex = 2e-4, ey = -1e-4, gamma = 4e-4;
    const displacement = skewed.flatMap(node => [
      ex * node.x + gamma * node.y / 2,
      ey * node.y + gamma * node.x / 2
    ]) as [number, number, number, number, number, number, number, number];
    const matrices = computeQ4ElementMatrices(skewed, material);
    const state = recoverQ4ElementState(matrices, displacement, material);
    for (const point of state.integrationPoints) {
      expect(point.strain.ex).toBeCloseTo(ex, 11);
      expect(point.strain.ey).toBeCloseTo(ey, 11);
      expect(point.strain.gammaXY).toBeCloseTo(gamma, 11);
    }
  });

  it("uses a constant element-averaged volumetric B operator for plane-strain Q4", () => {
    const distorted: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.2 },
      { id: "C", x: 2.5, y: 1.2 }, { id: "D", x: 0.5, y: 1 }
    ];
    const matrices = computeQ4ElementMatrices(distorted, material, "plane-strain");
    const volumetricRows = matrices.integrationPoints.map(point =>
      point.B[0].map((value, index) => value + point.B[1][index])
    );
    for (let point = 1; point < volumetricRows.length; point++) {
      for (let dof = 0; dof < 8; dof++) {
        expect(volumetricRows[point][dof]).toBeCloseTo(volumetricRows[0][dof], 12);
      }
    }
  });

  it("keeps exact natural-point recovery consistent with B-bar Gauss-point states", () => {
    const distorted: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.2 },
      { id: "C", x: 2.5, y: 1.2 }, { id: "D", x: 0.5, y: 1 }
    ];
    const displacement: [number, number, number, number, number, number, number, number] =
      [0, 0, 1e-3, 2e-4, 1.4e-3, -1e-4, 2e-4, 7e-4];
    const matrices = computeQ4ElementMatrices(distorted, material, "plane-strain");
    const recovered = recoverQ4ElementState(matrices, displacement, material, "plane-strain");
    for (const point of recovered.integrationPoints) {
      const evaluated = evaluateQ4ElementStateAtNaturalPoint(
        distorted, material, displacement, point.xi, point.eta, "plane-strain"
      );
      expect(evaluated.strain.ex).toBeCloseTo(point.strain.ex, 12);
      expect(evaluated.strain.ey).toBeCloseTo(point.strain.ey, 12);
      expect(evaluated.strain.gammaXY).toBeCloseTo(point.strain.gammaXY, 12);
      expect(evaluated.stress.sx).toBeCloseTo(point.stress.sx, 6);
      expect(evaluated.stress.sy).toBeCloseTo(point.stress.sy, 6);
      expect(evaluated.stress.txy).toBeCloseTo(point.stress.txy, 6);
    }
  });

  it("recovers out-of-plane stress and three-dimensional von Mises for plane strain", () => {
    const displacement = nodes.flatMap(node => [
      1e-4 * node.x + 1.5e-4 * node.y,
      -2e-4 * node.y + 1.5e-4 * node.x
    ]) as [number, number, number, number, number, number, number, number];
    const matrices = computeQ4ElementMatrices(nodes, material, "plane-strain");
    const state = recoverQ4ElementState(matrices, displacement, material, "plane-strain");
    for (const point of state.integrationPoints) {
      expect(point.stress.sz).toBeCloseTo(material.nu * (point.stress.sx + point.stress.sy), 5);
      expect(point.vonMises).toBeGreaterThan(0);
    }
  });

  it("rejects non-finite stiffness and recovered stress caused by extreme magnitudes", () => {
    expect(() => computeQ4ElementMatrices(nodes, { ...material, thickness: Number.MAX_VALUE }))
      .toThrow(/non-finite/);
    const matrices = computeQ4ElementMatrices(nodes, material);
    expect(() => recoverQ4ElementState(
      matrices,
      [Number.MAX_VALUE, 0, -Number.MAX_VALUE, 0, Number.MAX_VALUE, 0, -Number.MAX_VALUE, 0],
      material
    )).toThrow(/non-finite/);
  });

  it("rejects inverted, degenerate and invalid Q4 elements", () => {
    expect(() => computeQ4ElementMatrices([nodes[0], nodes[3], nodes[2], nodes[1]], material))
      .toThrow(/non-positive or invalid Jacobian/);
    const degenerate: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
      { id: "C", x: 2, y: 0 }, { id: "D", x: 3, y: 0 }
    ];
    expect(() => computeQ4ElementMatrices(degenerate, material)).toThrow(/Jacobian/);
    const foldedBetweenGaussPoints: [Node2D, Node2D, Node2D, Node2D] = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: -1, y: -1 },
      { id: "C", x: 0, y: -1 }, { id: "D", x: 2, y: 3 }
    ];
    expect(() => computeQ4ElementMatrices(foldedBetweenGaussPoints, material))
      .toThrow(/Jacobian determinant/);
    expect(() => computeQ4ElementMatrices(nodes, { ...material, nu: 0.5 }, "plane-strain"))
      .toThrow(/material/);
  });
});
