import { describe, expect, it } from "vitest";
import { computeQ4ElementMatrices, evaluateQ4ElementStateAtNaturalPoint } from "./q4-element";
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

function expectedStressForPatch(
  strain: [number, number, number],
  formulation: "plane-stress" | "plane-strain"
): [number, number, number] {
  const { E, nu } = material;
  if (formulation === "plane-stress") {
    const factor = E / (1 - nu * nu);
    return [
      factor * (strain[0] + nu * strain[1]),
      factor * (nu * strain[0] + strain[1]),
      E / (2 * (1 + nu)) * strain[2]
    ];
  }
  const lambda = E * nu / ((1 + nu) * (1 - 2 * nu));
  const mu = E / (2 * (1 + nu));
  return [
    2 * mu * strain[0] + lambda * (strain[0] + strain[1]),
    2 * mu * strain[1] + lambda * (strain[0] + strain[1]),
    mu * strain[2]
  ];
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

  it.each(["plane-stress", "plane-strain"] as const)(
    "passes a distorted two-element affine patch with stress transfer in %s",
    formulation => {
      // Two convex, conforming quadrilaterals share the B-C edge. The single
      // global displacement vector enforces exact interface compatibility.
      const coordinates = [
        [0, 0], [1.1, 0.1], [1.0, 1.2], [-0.1, 0.9],
        [2.4, -0.05], [2.1, 1.5]
      ] as const;
      const nodes: Node2D[] = coordinates.map(([x, y], index) => ({
        id: String.fromCharCode(65 + index), x, y
      }));
      const left: [Node2D, Node2D, Node2D, Node2D] = [
        nodes[0], nodes[1], nodes[2], nodes[3]
      ];
      const right: [Node2D, Node2D, Node2D, Node2D] = [
        nodes[1], nodes[4], nodes[5], nodes[2]
      ];
      const dofs = nodes.flatMap(node => [
        1e-3 + 2e-4 * node.x + 3e-4 * node.y,
        -2e-3 - 1e-4 * node.x + 4e-4 * node.y
      ]);
      const globalForce = Array(nodes.length * 2).fill(0) as number[];
      const expectedStrain: [number, number, number] = [2e-4, 4e-4, 2e-4];
      const expectedStress = expectedStressForPatch(expectedStrain, formulation);

      for (const elementNodes of [left, right]) {
        const local = computeQ4PianSumiharaElementMatrices(elementNodes, material, formulation);
        const localDisplacement = elementNodes.flatMap(node => {
          const index = nodes.findIndex(candidate => candidate.id === node.id);
          return [dofs[2 * index], dofs[2 * index + 1]];
        }) as [number, number, number, number, number, number, number, number];
        const localForce = multiplyMatrixVector(local.stiffness, localDisplacement);
        elementNodes.forEach((node, localIndex) => {
          const globalIndex = nodes.findIndex(candidate => candidate.id === node.id);
          globalForce[2 * globalIndex] += localForce[2 * localIndex];
          globalForce[2 * globalIndex + 1] += localForce[2 * localIndex + 1];
        });

        const states = recoverQ4PianSumiharaElementState(
          local, localDisplacement, material, formulation
        );
        expect(states).toHaveLength(4);
        for (const state of states) {
          expect(state.strain.ex).toBeCloseTo(expectedStrain[0], 9);
          expect(state.strain.ey).toBeCloseTo(expectedStrain[1], 9);
          expect(state.strain.gammaXY).toBeCloseTo(expectedStrain[2], 9);
          expect(state.stress.sx).toBeCloseTo(expectedStress[0], 5);
          expect(state.stress.sy).toBeCloseTo(expectedStress[1], 5);
          expect(state.stress.txy).toBeCloseTo(expectedStress[2], 5);
        }
      }

      // The shared nodes are also on the patch's external boundary, so
      // their assembled forces are not zero. Compare the complete assembled
      // internal-force vector with the exact consistent nodal loads obtained
      // by integrating the constant analytical traction on the outer polygon.
      const boundary = [0, 1, 4, 5, 2, 3, 0];
      const expectedBoundaryForce = Array(nodes.length * 2).fill(0) as number[];
      for (let edge = 0; edge < boundary.length - 1; edge++) {
        const start = boundary[edge];
        const end = boundary[edge + 1];
        const dx = nodes[end].x - nodes[start].x;
        const dy = nodes[end].y - nodes[start].y;
        const length = Math.hypot(dx, dy);
        const normalX = dy / length;
        const normalY = -dx / length;
        const tractionX = expectedStress[0] * normalX + expectedStress[2] * normalY;
        const tractionY = expectedStress[2] * normalX + expectedStress[1] * normalY;
        const nodalScale = 0.5 * length * material.thickness;
        for (const nodeIndex of [start, end]) {
          expectedBoundaryForce[2 * nodeIndex] += tractionX * nodalScale;
          expectedBoundaryForce[2 * nodeIndex + 1] += tractionY * nodalScale;
        }
      }
      const forceScale = Math.max(1, ...expectedBoundaryForce.map(Math.abs));
      for (let dof = 0; dof < globalForce.length; dof++) {
        expect(Math.abs(globalForce[dof] - expectedBoundaryForce[dof]) / forceScale)
          .toBeLessThan(1e-9);
      }
      expect(globalForce.every(Number.isFinite)).toBe(true);
    }
  );

  it.each([
    ["plane-stress", 0.0],
    ["plane-stress", 0.3],
    ["plane-stress", 0.49],
    ["plane-strain", 0.0],
    ["plane-strain", 0.3],
    ["plane-strain", 0.45],
    ["plane-strain", 0.499]
  ] as const)(
    "keeps stiffness and recovered stress finite for %s with nu=%s",
    (formulation, nu) => {
      const nodes: [Node2D, Node2D, Node2D, Node2D] = [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0.3 },
        { id: "C", x: 2.2, y: 1.4 }, { id: "D", x: 0.1, y: 1 }
      ];
      const testMaterial = { ...material, E: 70e9, nu };
      const matrices = computeQ4PianSumiharaElementMatrices(nodes, testMaterial, formulation);
      const states = recoverQ4PianSumiharaElementState(
        matrices, affineDisplacement(nodes), testMaterial, formulation
      );
      expect(matrices.stiffness.flat().every(Number.isFinite)).toBe(true);
      expect(states.every(state => [
        state.strain.ex, state.strain.ey, state.strain.gammaXY,
        state.stress.sx, state.stress.sy, state.stress.txy,
        state.stress.sz, state.vonMises
      ].every(Number.isFinite))).toBe(true);
    }
  );

  it.each(["plane-stress", "plane-strain"] as const)(
    "passes an independent affine stress patch on a severely distorted convex Q4 in %s",
    formulation => {
      // Convex but strongly skewed quadrilateral. The minimum scaled
      // Jacobian over Gauss points and parent corners is about 0.090.
      const nodes: [Node2D, Node2D, Node2D, Node2D] = [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 4, y: 0 },
        { id: "C", x: 2.5, y: 0.45 },
        { id: "D", x: -0.2, y: 1 }
      ];
      const matrices = computeQ4PianSumiharaElementMatrices(nodes, material, formulation);
      const displacement = affineDisplacement(nodes);
      const states = recoverQ4PianSumiharaElementState(
        matrices, displacement, material, formulation
      );
      // Compare against the displacement Q4 path too: plane stress uses
      // standard Q4, while plane strain uses the project's B-bar Q4 path.
      const q4States = matrices.integrationPoints.map(point =>
        evaluateQ4ElementStateAtNaturalPoint(
          nodes, material, displacement, point.xi, point.eta, formulation
        )
      );
      const expectedStrain: [number, number, number] = [2e-4, 4e-4, 2e-4];
      const expectedStress = expectedStressForPatch(expectedStrain, formulation);
      // Include all four parent-domain corners as well as the 2x2 Gauss
      // points. A positive determinant only at integration points can miss
      // a folded bilinear map near a corner.
      const qualityPoints = [
        ...matrices.integrationPoints.map(({ xi, eta }) => ({ xi, eta })),
        { xi: -1, eta: -1 }, { xi: 1, eta: -1 },
        { xi: 1, eta: 1 }, { xi: -1, eta: 1 }
      ];
      const scaledJacobians = qualityPoints.map(({ xi, eta }) => {
        const dXi = [
          -0.25 * (1 - eta), 0.25 * (1 - eta),
          0.25 * (1 + eta), -0.25 * (1 + eta)
        ];
        const dEta = [
          -0.25 * (1 - xi), -0.25 * (1 + xi),
          0.25 * (1 + xi), 0.25 * (1 - xi)
        ];
        const xXi = dXi.reduce((sum, value, index) => sum + value * nodes[index].x, 0);
        const yXi = dXi.reduce((sum, value, index) => sum + value * nodes[index].y, 0);
        const xEta = dEta.reduce((sum, value, index) => sum + value * nodes[index].x, 0);
        const yEta = dEta.reduce((sum, value, index) => sum + value * nodes[index].y, 0);
        const determinant = xXi * yEta - xEta * yXi;
        return determinant / (Math.hypot(xXi, yXi) * Math.hypot(xEta, yEta));
      });
      expect(qualityPoints).toHaveLength(8);
      expect(scaledJacobians.every(Number.isFinite)).toBe(true);
      expect(Math.min(...scaledJacobians)).toBeGreaterThan(0);
      expect(Math.min(...scaledJacobians)).toBeLessThan(0.1);
      expect(matrices.integrationPoints.every(point => point.determinantJ > 0)).toBe(true);
      expect(states).toHaveLength(4);
      for (let index = 0; index < states.length; index++) {
        const state = states[index];
        const q4State = q4States[index];
        for (const recovered of [state, q4State]) {
          expect(recovered.strain.ex).toBeCloseTo(expectedStrain[0], 9);
          expect(recovered.strain.ey).toBeCloseTo(expectedStrain[1], 9);
          expect(recovered.strain.gammaXY).toBeCloseTo(expectedStrain[2], 9);
          expect(recovered.stress.sx).toBeCloseTo(expectedStress[0], 5);
          expect(recovered.stress.sy).toBeCloseTo(expectedStress[1], 5);
          expect(recovered.stress.txy).toBeCloseTo(expectedStress[2], 5);
        }
      }

      // The affine solution must also retain exactly three rigid modes.
      const eigenvalues = symmetricEigenvalues(matrices.stiffness);
      expect(eigenvalues.slice(0, 3).every(value => Math.abs(value) < 1e-9)).toBe(true);
      expect(eigenvalues[3]).toBeGreaterThan(1e-9);
      expect(eigenvalues[7]).toBeGreaterThan(1e-9);
    }
  );

});
