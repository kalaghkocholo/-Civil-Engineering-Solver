import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressQ4Model } from "../domain/model";
import { computeQ4ElementMatrices } from "./q4-element";
import { solveQ4_2D } from "./plane-stress-q4";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";

/**
 * Independent reference for the affine MPC algebra.
 *
 * Element stiffnesses are assembled into the unreduced global system. The
 * reference then constructs T and g explicitly from the two constraint rows,
 * forms T^T K T and T^T(F-Kg), and solves the resulting dense system with a
 * small pivoted Gaussian eliminator. It does not call either production MPC
 * transformation builder.
 */
function solveReferenceSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let column = 0; column < n; column++) {
    let pivot = column;
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row;
    }
    if (Math.abs(a[pivot][column]) < 1e-12) throw new Error("Reference system is singular.");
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

function multiply(matrix: number[][], vector: number[]): number[] {
  return matrix.map(row => row.reduce((sum, value, column) => sum + value * vector[column], 0));
}

function transposeMultiply(matrix: number[][], vector: number[]): number[] {
  return Array.from({ length: matrix[0].length }, (_, column) =>
    matrix.reduce((sum, row, index) => sum + row[column] * vector[index], 0));
}

describe("Q4 affine MPC independent reference", () => {
  it("matches an independently reduced affine reference system, including support reactions", () => {
    const model: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "N", x: 0.5, y: 0 },
        { id: "M", x: 1, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "A1", x: 0, y: 1 }, { id: "N1", x: 0.5, y: 1 },
        { id: "M1", x: 1, y: 1 }, { id: "B1", x: 2, y: 1 }
      ],
      materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 1 }],
      elements: [
        { id: "Q1", nodes: ["A", "N", "N1", "A1"], material: "m" },
        { id: "Q2", nodes: ["N", "M", "M1", "N1"], material: "m" },
        { id: "Q3", nodes: ["M", "B", "B1", "M1"], material: "m" }
      ],
      loads: [{ node: "B", fx: 10, fy: 0 }, { node: "B1", fx: 10, fy: 0 }],
      supports: [{ node: "A", ux: 0, uy: 0 }, { node: "A1", ux: 0, uy: 0 }]
    };
    const constraints = [
      {
        slaveNodeId: "M", x: 1, y: 0,
        masterNodeIds: ["A", "B"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        offsets: [0.02, -0.01] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q3", coarseElementId: "Q1", edgeKey: "A|B"
      },
      {
        slaveNodeId: "N", x: 0.5, y: 0,
        masterNodeIds: ["A", "M"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        offsets: [0.01, 0.03] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q1", coarseElementId: "Q2", edgeKey: "A|M"
      }
    ];

    const nodeIndex = new Map(model.nodes.map((node, index) => [node.id, index]));
    const dofCount = model.nodes.length * 2;
    const globalK = Array.from({ length: dofCount }, () => Array(dofCount).fill(0) as number[]);
    const globalF = Array(dofCount).fill(0) as number[];
    const material = model.materials[0];

    for (const element of model.elements) {
      const elementNodes = element.nodes.map(id => model.nodes[nodeIndex.get(id)!]) as
        [Node2D, Node2D, Node2D, Node2D];
      const ke = computeQ4ElementMatrices(elementNodes, material, "plane-stress").stiffness;
      const dofs = element.nodes.flatMap(id => {
        const index = nodeIndex.get(id)!;
        return [2 * index, 2 * index + 1];
      });
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) globalK[dofs[i]][dofs[j]] += ke[i][j];
      }
    }
    for (const load of model.loads) {
      const index = nodeIndex.get(load.node)!;
      globalF[2 * index] += load.fx;
      globalF[2 * index + 1] += load.fy;
    }

    const indexOf = (nodeId: string, component: 0 | 1) => 2 * nodeIndex.get(nodeId)! + component;
    const slaveDofs = new Set([
      indexOf("M", 0), indexOf("M", 1), indexOf("N", 0), indexOf("N", 1)
    ]);
    const independentDofs = Array.from({ length: dofCount }, (_, dof) => dof)
      .filter(dof => !slaveDofs.has(dof));
    const reducedIndex = new Map(independentDofs.map((dof, index) => [dof, index]));
    const T = Array.from({ length: dofCount }, () => Array(independentDofs.length).fill(0) as number[]);
    const g = Array(dofCount).fill(0) as number[];
    for (const dof of independentDofs) T[dof][reducedIndex.get(dof)!] = 1;

    // M = 0.5 A + 0.5 B + offsetM.
    // N = 0.5 A + 0.5 M + offsetN, hence
    // N = 0.75 A + 0.25 B + 0.5 offsetM + offsetN.
    for (const component of [0, 1] as const) {
      const a = indexOf("A", component), b = indexOf("B", component);
      const m = indexOf("M", component), n = indexOf("N", component);
      const offsetM = constraints[0].offsets[component];
      const offsetN = constraints[1].offsets[component];
      T[m][reducedIndex.get(a)!] = 0.5;
      T[m][reducedIndex.get(b)!] = 0.5;
      g[m] = offsetM;
      T[n][reducedIndex.get(a)!] = 0.75;
      T[n][reducedIndex.get(b)!] = 0.25;
      g[n] = 0.5 * offsetM + offsetN;
    }

    const KtimesG = multiply(globalK, g);
    const shiftedForce = globalF.map((value, dof) => value - KtimesG[dof]);
    const reducedK = Array.from({ length: independentDofs.length }, (_, row) =>
      Array.from({ length: independentDofs.length }, (_, column) =>
        T.reduce((sum, tRow, globalRow) =>
          sum + tRow[row] * globalK[globalRow].reduce((inner, value, globalColumn) =>
            inner + value * T[globalColumn][column], 0), 0)));
    const reducedF = transposeMultiply(T, shiftedForce);
    const fixed = new Set([
      reducedIndex.get(indexOf("A", 0))!,
      reducedIndex.get(indexOf("A", 1))!,
      reducedIndex.get(indexOf("A1", 0))!,
      reducedIndex.get(indexOf("A1", 1))!
    ]);
    const free = Array.from({ length: independentDofs.length }, (_, index) => index)
      .filter(index => !fixed.has(index));
    const freeK = free.map(row => free.map(column => reducedK[row][column]));
    const freeF = free.map(index => reducedF[index]);
    const freeSolution = solveReferenceSystem(freeK, freeF);
    const q = Array(independentDofs.length).fill(0) as number[];
    free.forEach((index, position) => { q[index] = freeSolution[position]; });
    const referenceU = multiply(T, q).map((value, dof) => value + g[dof]);
    const referenceResidual = multiply(globalK, referenceU).map((value, dof) => value - globalF[dof]);
    const referenceProjectedResidual = transposeMultiply(T, referenceResidual);

    const dense = solveQ4_2D(model, "plane-stress", constraints);
    const pcg = solveQ4_2DSparse(model, "plane-stress", { tolerance: 1e-10 }, constraints);
    const direct = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    }, constraints);
    for (const result of [dense, pcg, direct]) {
      for (const node of model.nodes) {
        const index = nodeIndex.get(node.id)!;
        expect(result.displacement[node.id].ux).toBeCloseTo(referenceU[2 * index], 8);
        expect(result.displacement[node.id].uy).toBeCloseTo(referenceU[2 * index + 1], 8);
      }
      for (const nodeId of ["A", "A1"]) {
        const index = nodeIndex.get(nodeId)!;
        expect(result.reactions[nodeId].rx).toBeCloseTo(referenceProjectedResidual[reducedIndex.get(2 * index)!], 7);
        expect(result.reactions[nodeId].ry).toBeCloseTo(referenceProjectedResidual[reducedIndex.get(2 * index + 1)!], 7);
      }
      expect(result.freeDofResidual).toBeLessThan(1e-7);
      expect(result.forceBalance.resultant).toBeLessThan(1e-7);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-7);
    }
    expect(pcg.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(direct.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });
});
