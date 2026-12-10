import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2D } from "../plane-stress-q4";

const youngsModulus = 210e9;
const poissonRatio = 0.3;
const thickness = 0.01;
const strain = {
  exx: 1.0e-4,
  eyy: -2.0e-5,
  gammaXY: 3.0e-5
};
const center = { x: 1.35, y: 0.65 };

function affineDisplacement(x: number, y: number) {
  return {
    ux: strain.exx * x + 0.5 * strain.gammaXY * y,
    uy: strain.eyy * y + 0.5 * strain.gammaXY * x
  };
}

function relativeError(actual: number, expected: number) {
  return Math.abs(actual - expected) / Math.max(Math.abs(expected), 1e-30);
}

describe("Distorted Q4 quadrilateral — affine patch verification", () => {
  it("reproduces the exact affine field on a valid distorted 2x2 patch", () => {
    const nodes = Array.from({ length: 9 }, (_, index) => {
      const i = index % 3;
      const j = Math.floor(index / 3);
      return {
        id: "n" + (index + 1),
        x: i === 1 && j === 1 ? center.x : i,
        y: i === 1 && j === 1 ? center.y : j
      };
    });
    const elements = [
      { id: "Q1", nodes: ["n1", "n2", "n5", "n4"] as [string, string, string, string], material: "steel" },
      { id: "Q2", nodes: ["n2", "n3", "n6", "n5"] as [string, string, string, string], material: "steel" },
      { id: "Q3", nodes: ["n4", "n5", "n8", "n7"] as [string, string, string, string], material: "steel" },
      { id: "Q4", nodes: ["n5", "n6", "n9", "n8"] as [string, string, string, string], material: "steel" }
    ];
    const boundaryNodes = nodes.filter((node, index) => {
      const i = index % 3;
      const j = Math.floor(index / 3);
      return i === 0 || i === 2 || j === 0 || j === 2;
    });
    const model: PlaneStressQ4Model = {
      nodes,
      materials: [{ id: "steel", E: youngsModulus, nu: poissonRatio, thickness }],
      elements,
      loads: [],
      supports: boundaryNodes.map(node => ({
        node: node.id,
        ...affineDisplacement(node.x, node.y)
      }))
    };

    const result = solveQ4_2D(model, "plane-stress");
    const factor = youngsModulus / (1 - poissonRatio * poissonRatio);
    const shearModulus = youngsModulus / (2 * (1 + poissonRatio));
    const expectedStress = {
      sxx: factor * (strain.exx + poissonRatio * strain.eyy),
      syy: factor * (poissonRatio * strain.exx + strain.eyy),
      txy: shearModulus * strain.gammaXY
    };
    const integrationPoints = elements.flatMap(element =>
      result.elements[element.id].integrationPoints
    );
    const area = 4;
    const expectedEnergy = 0.5 * (
      expectedStress.sxx * strain.exx
      + expectedStress.syy * strain.eyy
      + expectedStress.txy * strain.gammaXY
    ) * area * thickness;
    const computedEnergy = integrationPoints.reduce((sum, point) =>
      sum + 0.5 * (
        point.stress.sx * point.strain.ex
        + point.stress.sy * point.strain.ey
        + point.stress.txy * point.strain.gammaXY
      ) * point.determinantJ * thickness, 0);

    expect(nodes).toHaveLength(9);
    expect(elements).toHaveLength(4);
    expect(boundaryNodes).toHaveLength(8);
    expect(model.supports).toHaveLength(8);
    expect(model.supports.some(support => support.node === "n5")).toBe(false);
    expect(result.dofAccounting.solverDofs).toBe(2);

    for (const node of nodes) {
      const expected = affineDisplacement(node.x, node.y);
      expect(relativeError(result.displacement[node.id].ux, expected.ux)).toBeLessThan(1e-10);
      expect(relativeError(result.displacement[node.id].uy, expected.uy)).toBeLessThan(1e-10);
    }

    expect(integrationPoints).toHaveLength(16);
    for (const point of integrationPoints) {
      expect(point.determinantJ).toBeGreaterThan(0);
      expect(relativeError(point.strain.ex, strain.exx)).toBeLessThan(1e-10);
      expect(relativeError(point.strain.ey, strain.eyy)).toBeLessThan(1e-10);
      expect(relativeError(point.strain.gammaXY, strain.gammaXY)).toBeLessThan(1e-10);
      expect(relativeError(point.stress.sx, expectedStress.sxx)).toBeLessThan(1e-10);
      expect(relativeError(point.stress.sy, expectedStress.syy)).toBeLessThan(1e-10);
      expect(relativeError(point.stress.txy, expectedStress.txy)).toBeLessThan(1e-10);
    }

    expect(result.meshQuality.elementCount).toBe(4);
    expect(result.meshQuality.warningCount).toBe(0);
    expect(result.meshQuality.minScaledJacobian).toBeGreaterThan(0.5);
    expect(result.meshQuality.maxAspectRatio).toBeLessThan(2);
    expect(result.meshQuality.maxSkewness).toBeGreaterThan(0.8);
    expect(result.meshQuality.elements.every(element => element.minJacobian > 0)).toBe(true);
    expect(Math.abs(computedEnergy - expectedEnergy) / expectedEnergy).toBeLessThan(1e-10);
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-4);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-4);
  });
});
