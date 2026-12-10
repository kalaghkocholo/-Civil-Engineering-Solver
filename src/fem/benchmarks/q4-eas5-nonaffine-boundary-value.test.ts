import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D } from "../../domain/model";

declare const process: { env: Record<string, string | undefined> };
import {
  computeQ4EAS5ElementMatrices,
  evaluateQ4EAS5StateAtNaturalPoint
} from "../q4-eas5";

type Quad = [Node2D, Node2D, Node2D, Node2D];

const nodes: Node2D[] = [
  { id: "n1", x: 0, y: 0 }, { id: "n2", x: 1, y: 0 }, { id: "n3", x: 2, y: 0 },
  { id: "n4", x: 0, y: 1 }, { id: "n5", x: 1.35, y: 0.65 }, { id: "n6", x: 2, y: 1 },
  { id: "n7", x: 0, y: 2 }, { id: "n8", x: 1, y: 2 }, { id: "n9", x: 2, y: 2 }
];
const connectivity: string[][] = [
  ["n1", "n2", "n5", "n4"], ["n2", "n3", "n6", "n5"],
  ["n4", "n5", "n8", "n7"], ["n5", "n6", "n9", "n8"]
];
const material: PlaneStressMaterial2D = {
  id: "steel", E: 210e9, nu: 0.3, thickness: 0.02
};
const appliedLoads: Record<string, [number, number]> = {
  n3: [1500, -12000],
  n6: [-500, -18000],
  n9: [2000, -9000]
};
const fixedDofs = [0, 1, 6, 7, 12, 13];

function solveDense(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  const scale = Math.max(Number.MIN_VALUE, ...matrix.flat().map(Math.abs));
  for (let column = 0; column < n; column++) {
    let pivot = column;
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row;
    }
    if (Math.abs(a[pivot][column]) <= 1e-13 * scale) {
      throw new Error("EAS5 boundary-value reference matrix is singular.");
    }
    [a[column], a[pivot]] = [a[pivot], a[column]];
    const diagonal = a[column][column];
    for (let j = column; j <= n; j++) a[column][j] /= diagonal;
    for (let row = 0; row < n; row++) {
      if (row === column) continue;
      const factor = a[row][column];
      for (let j = column; j <= n; j++) a[row][j] -= factor * a[column][j];
    }
  }
  return a.map(row => row[n]);
}

function multiplyVector(matrix: number[][], vector: number[]): number[] {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function relativeNorm(actual: number[], expected: number[]): number {
  const difference = Math.sqrt(actual.reduce((sum, value, index) => sum + (value - expected[index]) ** 2, 0));
  const reference = Math.sqrt(expected.reduce((sum, value) => sum + value * value, 0));
  return difference / Math.max(reference, 1);
}

describe("Q4 EAS5 non-affine distorted multi-element boundary-value reference", () => {
  it.each(["plane-stress", "plane-strain"] as const)(
    "solves the supported loaded patch in %s and exports an independent NumPy comparison",
    formulation => {
      const nodeById = new Map(nodes.map(node => [node.id, node]));
      const totalDofs = 2 * nodes.length;
      const globalStiffness = Array.from({ length: totalDofs }, () => Array(totalDofs).fill(0) as number[]);
      const elementResults = [];

      for (let elementIndex = 0; elementIndex < connectivity.length; elementIndex++) {
        const nodeIds = connectivity[elementIndex];
        const elementNodes = nodeIds.map(id => nodeById.get(id)!) as Quad;
        const matrices = computeQ4EAS5ElementMatrices(elementNodes, material, formulation);
        const dofMap = elementNodes.flatMap(node => {
          const index = nodes.findIndex(candidate => candidate.id === node.id);
          return [2 * index, 2 * index + 1];
        });
        for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
          globalStiffness[dofMap[row]][dofMap[column]] += matrices.stiffness[row][column];
        }
        elementResults.push({
          id: "Q" + (elementIndex + 1),
          nodeIds,
          stiffness: matrices.stiffness
        });
      }

      const loadVector = Array(totalDofs).fill(0) as number[];
      for (const [nodeId, load] of Object.entries(appliedLoads)) {
        const index = nodes.findIndex(node => node.id === nodeId);
        loadVector[2 * index] = load[0];
        loadVector[2 * index + 1] = load[1];
      }
      const fixed = new Set(fixedDofs);
      const freeDofs = Array.from({ length: totalDofs }, (_, index) => index).filter(index => !fixed.has(index));
      const reducedStiffness = freeDofs.map(row => freeDofs.map(column => globalStiffness[row][column]));
      const reducedLoads = freeDofs.map(index => loadVector[index]);
      const reducedDisplacement = solveDense(reducedStiffness, reducedLoads);
      const displacement = Array(totalDofs).fill(0) as number[];
      freeDofs.forEach((dof, index) => { displacement[dof] = reducedDisplacement[index]; });

      const internalForce = multiplyVector(globalStiffness, displacement);
      const reactions = internalForce.map((value, index) => value - loadVector[index]);
      const freeResidual = relativeNorm(freeDofs.map(index => internalForce[index]), reducedLoads);
      const energy = 0.5 * displacement.reduce(
        (sum, value, index) => sum + value * internalForce[index], 0
      );

      const gaussStates = elementResults.map(element => {
        const elementNodes = element.nodeIds.map(id => nodeById.get(id)!) as Quad;
        const dofMap = elementNodes.flatMap(node => {
          const index = nodes.findIndex(candidate => candidate.id === node.id);
          return [2 * index, 2 * index + 1];
        });
        const localDisplacement = dofMap.map(index => displacement[index]) as
          [number, number, number, number, number, number, number, number];
        const matrices = computeQ4EAS5ElementMatrices(elementNodes, material, formulation);
        const points = [-Math.sqrt(1 / 3), Math.sqrt(1 / 3)].flatMap(xi =>
          [-Math.sqrt(1 / 3), Math.sqrt(1 / 3)].map(eta =>
            evaluateQ4EAS5StateAtNaturalPoint(
              elementNodes, matrices, localDisplacement, material, xi, eta, formulation
            )
          )
        );
        return { id: element.id, nodeIds: element.nodeIds, localDisplacement, gaussStates: points };
      });

      const sumApplied = [0, 0];
      for (const load of Object.values(appliedLoads)) {
        sumApplied[0] += load[0];
        sumApplied[1] += load[1];
      }
      const supportReaction = fixedDofs.map(index => reactions[index]);
      const supportResultant = [
        supportReaction.filter((_, index) => index % 2 === 0).reduce((sum, value) => sum + value, 0),
        supportReaction.filter((_, index) => index % 2 === 1).reduce((sum, value) => sum + value, 0)
      ];
      const strainSamples = gaussStates.flatMap(element => element.gaussStates.map(point => point.strain));
      const exRange = Math.max(...strainSamples.map(value => value.ex)) - Math.min(...strainSamples.map(value => value.ex));
      const eyRange = Math.max(...strainSamples.map(value => value.ey)) - Math.min(...strainSamples.map(value => value.ey));

      expect(elementResults).toHaveLength(4);
      expect(freeDofs).toHaveLength(12);
      expect(freeResidual).toBeLessThan(1e-10);
      expect(fixedDofs.every(index => displacement[index] === 0)).toBe(true);
      expect(gaussStates).toHaveLength(4);
      expect(gaussStates.every(element => element.gaussStates.length === 4)).toBe(true);
      expect(gaussStates.flatMap(element => element.gaussStates).every(point => point.determinantJ > 0)).toBe(true);
      expect(exRange).toBeGreaterThan(1e-8);
      expect(eyRange).toBeGreaterThan(1e-8);
      expect(Math.abs(supportResultant[0] + sumApplied[0])).toBeLessThan(1e-6);
      expect(Math.abs(supportResultant[1] + sumApplied[1])).toBeLessThan(1e-6);
      expect(energy).toBeGreaterThan(0);

      if (process.env.EAS5_NONAFFINE_EMIT === "1") {
        console.log("EAS5_NONAFFINE_JSON " + JSON.stringify({
          formulation, material, nodes, elements: elementResults, appliedLoads,
          fixedDofs, freeDofs, globalStiffness, loadVector, displacement,
          internalForce, reactions, energy, freeResidual, gaussStates,
          supportResultant, appliedResultant: sumApplied, strainRange: { ex: exRange, ey: eyRange }
        }));
      }
    }
  );
});
