import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../../domain/model";
import { getCSTConstitutiveMatrix } from "../plane-stress-cst";
import { computeQ4EAS5ElementMatrices, recoverQ4EAS5ElementState } from "../q4-eas5";

const material: PlaneStressMaterial2D = {
  id: "EAS5-PATCH-M",
  E: 210e9,
  nu: 0.3,
  thickness: 0.02
};

type Quad = [Node2D, Node2D, Node2D, Node2D];

const nodes: Node2D[] = [
  { id: "n00", x: 0, y: 0 },
  { id: "n10", x: 1, y: 0 },
  { id: "n20", x: 2, y: 0 },
  { id: "n01", x: 0, y: 1 },
  { id: "n11", x: 1.35, y: 0.65 },
  { id: "n21", x: 2, y: 1 },
  { id: "n02", x: 0, y: 2 },
  { id: "n12", x: 1, y: 2 },
  { id: "n22", x: 2, y: 2 }
];

const nodeById = new Map(nodes.map(node => [node.id, node]));
const elements: [string, string, string, string][] = [
  ["n00", "n10", "n11", "n01"],
  ["n10", "n20", "n21", "n11"],
  ["n01", "n11", "n12", "n02"],
  ["n11", "n21", "n22", "n12"]
];

function displacementAt(node: Node2D): [number, number] {
  return [
    1e-3 + 2e-4 * node.x + 3e-4 * node.y,
    -2e-3 - 1e-4 * node.x + 4e-4 * node.y
  ];
}

function multiplyVector(matrix: number[][], vector: number[]): number[] {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function relativeError(actual: number, expected: number): number {
  return Math.abs(actual - expected) / Math.max(1, Math.abs(expected));
}

describe("Q4 EAS5 multi-element distorted patch", () => {
  it.each(["plane-stress", "plane-strain"] as const)(
    "preserves the affine patch, shared-node equilibrium and energy in %s",
    formulation => {
      const globalDofs = 2 * nodes.length;
      const globalStiffness = Array.from(
        { length: globalDofs },
        () => Array(globalDofs).fill(0) as number[]
      );
      const globalDisplacement = nodes.flatMap(displacementAt);
      const elementEnergy: number[] = [];
      const expectedStrain = [2e-4, 4e-4, 2e-4];
      const D = getCSTConstitutiveMatrix(material, formulation);
      const expectedStress = multiplyVector(D, expectedStrain);
      let totalArea = 0;
      let minimumGaussJacobian = Number.POSITIVE_INFINITY;

      for (const connectivity of elements) {
        const elementNodes = connectivity.map(id => nodeById.get(id)!) as Quad;
        const matrices = computeQ4EAS5ElementMatrices(elementNodes, material, formulation);
        const localDisplacement = elementNodes.flatMap(displacementAt);
        const localForce = multiplyVector(matrices.stiffness, localDisplacement);
        const localEnergy = 0.5 * localDisplacement.reduce(
          (sum, value, index) => sum + value * localForce[index], 0
        );
        elementEnergy.push(localEnergy);
        totalArea += matrices.area;
        minimumGaussJacobian = Math.min(
          minimumGaussJacobian,
          ...matrices.integrationPoints.map(point => point.determinantJ)
        );

        const states = recoverQ4EAS5ElementState(
          matrices,
          localDisplacement as [number, number, number, number, number, number, number, number],
          material,
          formulation
        );
        expect(states.integrationPoints).toHaveLength(4);
        for (const state of states.integrationPoints) {
          expect(state.strain.ex).toBeCloseTo(expectedStrain[0], 9);
          expect(state.strain.ey).toBeCloseTo(expectedStrain[1], 9);
          expect(state.strain.gammaXY).toBeCloseTo(expectedStrain[2], 9);
          expect(state.stress.sx).toBeCloseTo(expectedStress[0], 4);
          expect(state.stress.sy).toBeCloseTo(expectedStress[1], 4);
          expect(state.stress.txy).toBeCloseTo(expectedStress[2], 4);
        }

        const localDofMap = elementNodes.flatMap(node => {
          const index = nodes.findIndex(candidate => candidate.id === node.id);
          return [2 * index, 2 * index + 1];
        });
        for (let i = 0; i < 8; i++) {
          for (let j = 0; j < 8; j++) {
            globalStiffness[localDofMap[i]][localDofMap[j]] += matrices.stiffness[i][j];
          }
        }
      }

      const globalInternalForce = multiplyVector(globalStiffness, globalDisplacement);
      const centerIndex = nodes.findIndex(node => node.id === "n11");
      const centerForce = [
        globalInternalForce[2 * centerIndex],
        globalInternalForce[2 * centerIndex + 1]
      ];
      const forceScale = Math.max(1, ...globalInternalForce.map(Math.abs));
      expect(Math.abs(centerForce[0]) / forceScale).toBeLessThan(1e-10);
      expect(Math.abs(centerForce[1]) / forceScale).toBeLessThan(1e-10);

      const totalForceX = globalInternalForce.filter((_, index) => index % 2 === 0)
        .reduce((sum, value) => sum + value, 0);
      const totalForceY = globalInternalForce.filter((_, index) => index % 2 === 1)
        .reduce((sum, value) => sum + value, 0);
      const totalMoment = nodes.reduce((sum, node, index) =>
        sum + node.x * globalInternalForce[2 * index + 1]
          - node.y * globalInternalForce[2 * index], 0);
      const resultantScale = Math.max(1,
        globalInternalForce.reduce((sum, value) => sum + Math.abs(value), 0)
      );
      expect(Math.abs(totalForceX) / resultantScale).toBeLessThan(1e-10);
      expect(Math.abs(totalForceY) / resultantScale).toBeLessThan(1e-10);
      expect(Math.abs(totalMoment) / (2 * resultantScale)).toBeLessThan(1e-10);

      const globalEnergy = 0.5 * globalDisplacement.reduce(
        (sum, value, index) => sum + value * globalInternalForce[index], 0
      );
      const assembledElementEnergy = elementEnergy.reduce((sum, value) => sum + value, 0);
      const exactContinuumEnergy = 0.5 * expectedStrain.reduce(
        (sum, value, index) => sum + value * expectedStress[index], 0
      ) * material.thickness * 4;

      expect(totalArea).toBeCloseTo(4, 12);
      expect(minimumGaussJacobian).toBeGreaterThan(0);
      expect(relativeError(globalEnergy, assembledElementEnergy)).toBeLessThan(1e-12);
      expect(relativeError(globalEnergy, exactContinuumEnergy)).toBeLessThan(1e-9);
    }
  );
});
