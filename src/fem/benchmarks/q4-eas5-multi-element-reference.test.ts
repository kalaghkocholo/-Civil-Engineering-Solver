import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../../domain/model";
import {
  computeQ4EAS5ElementMatrices,
  evaluateQ4EAS5StateAtNaturalPoint,
  recoverQ4EAS5ElementState
} from "../q4-eas5";

// Vitest runs this file in Node; the project TS config intentionally omits @types/node.
declare const process: { env: Record<string, string | undefined> };

type Quad = [Node2D, Node2D, Node2D, Node2D];

const material: PlaneStressMaterial2D = {
  id: "EAS5-PATCH-M",
  E: 210e9,
  nu: 0.3,
  thickness: 0.02
};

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

const connectivity: Array<[string, string, string, string]> = [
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

function gaussPoints(order: 2 | 3): number[] {
  return order === 2
    ? [-1 / Math.sqrt(3), 1 / Math.sqrt(3)]
    : [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)];
}

describe("Q4 EAS5 multi-element distorted patch independent-reference export", () => {
  it.each(["plane-stress", "plane-strain"] as const)(
    "exports the assembled %s patch for an independent NumPy comparison",
    formulation => {
      const nodeById = new Map(nodes.map(node => [node.id, node]));
      const globalDisplacement = nodes.flatMap(displacementAt);
      const globalDofs = globalDisplacement.length;
      const globalStiffness = Array.from(
        { length: globalDofs },
        () => Array(globalDofs).fill(0) as number[]
      );
      const expectedStrain = [2e-4, 4e-4, 2e-4];
      const elementResults = [];
      let totalArea = 0;

      for (let elementIndex = 0; elementIndex < connectivity.length; elementIndex++) {
        const nodeIds = connectivity[elementIndex];
        const elementNodes = nodeIds.map(id => nodeById.get(id)!) as Quad;
        const localDisplacement = elementNodes.flatMap(displacementAt);
        const matrices = computeQ4EAS5ElementMatrices(elementNodes, material, formulation);
        const localInternalForce = multiplyVector(matrices.stiffness, localDisplacement);
        const localEnergy = 0.5 * localDisplacement.reduce(
          (sum, value, index) => sum + value * localInternalForce[index], 0
        );
        const recovered = recoverQ4EAS5ElementState(
          matrices,
          localDisplacement as [number, number, number, number, number, number, number, number],
          material,
          formulation
        );
        const reportingSamples2x2 = recovered.integrationPoints;
        const stiffnessSamples3x3 = gaussPoints(3).flatMap(xi => gaussPoints(3).map(eta =>
          evaluateQ4EAS5StateAtNaturalPoint(
            elementNodes,
            matrices,
            localDisplacement as [number, number, number, number, number, number, number, number],
            material,
            xi,
            eta,
            formulation
          )
        ));

        const localDofMap = elementNodes.flatMap(node => {
          const index = nodes.findIndex(candidate => candidate.id === node.id);
          return [2 * index, 2 * index + 1];
        });
        for (let row = 0; row < 8; row++) {
          for (let column = 0; column < 8; column++) {
            globalStiffness[localDofMap[row]][localDofMap[column]] += matrices.stiffness[row][column];
          }
        }

        totalArea += matrices.area;
        elementResults.push({
          id: `Q${elementIndex + 1}`,
          nodeIds,
          stiffness: matrices.stiffness,
          localDisplacement,
          internalForce: localInternalForce,
          energy: localEnergy,
          area: matrices.area,
          reportingSamples2x2,
          stiffnessSamples3x3
        });
      }

      const globalInternalForce = multiplyVector(globalStiffness, globalDisplacement);
      const centerIndex = nodes.findIndex(node => node.id === "n11");
      const forceScale = Math.max(1, ...globalInternalForce.map(Math.abs));
      const resultantScale = Math.max(
        1,
        globalInternalForce.reduce((sum, value) => sum + Math.abs(value), 0)
      );
      const totalForceX = globalInternalForce.filter((_, index) => index % 2 === 0)
        .reduce((sum, value) => sum + value, 0);
      const totalForceY = globalInternalForce.filter((_, index) => index % 2 === 1)
        .reduce((sum, value) => sum + value, 0);
      const totalMoment = nodes.reduce((sum, node, index) =>
        sum + node.x * globalInternalForce[2 * index + 1]
          - node.y * globalInternalForce[2 * index], 0);
      const globalEnergy = 0.5 * globalDisplacement.reduce(
        (sum, value, index) => sum + value * globalInternalForce[index], 0
      );

      expect(elementResults).toHaveLength(4);
      expect(totalArea).toBeCloseTo(4, 12);
      expect(Math.abs(globalInternalForce[2 * centerIndex]) / forceScale).toBeLessThan(1e-10);
      expect(Math.abs(globalInternalForce[2 * centerIndex + 1]) / forceScale).toBeLessThan(1e-10);
      expect(Math.abs(totalForceX) / resultantScale).toBeLessThan(1e-10);
      expect(Math.abs(totalForceY) / resultantScale).toBeLessThan(1e-10);
      expect(Math.abs(totalMoment) / (2 * resultantScale)).toBeLessThan(1e-10);

      if (process.env.EAS5_MULTI_PATCH_EMIT === "1") {
        console.log("EAS5_MULTI_PATCH_JSON " + JSON.stringify({
          id: formulation,
          formulation,
          material,
          nodes,
          elements: elementResults,
          globalDisplacement,
          globalStiffness,
          globalInternalForce,
          globalEnergy,
          totalArea,
          expectedStrain
        }));
      }
    }
  );
});
