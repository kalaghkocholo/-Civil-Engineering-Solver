import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel } from "../domain/model";
import { solvePlaneStrainCST, solvePlaneStressCST } from "./plane-stress-cst";
import { solvePlaneStrainCSTSparse, solvePlaneStressCSTSparse } from "./plane-stress-cst-sparse";

const patchModel = (): PlaneStressCSTModel => {
  const ex = 1e-4, ey = -2e-4, gamma = 3e-4;
  const nodes = [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
    { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "E", x: 1, y: 0.5 }
  ];
  const prescribed = (x: number, y: number) => ({
    ux: ex * x + gamma * y / 2, uy: ey * y + gamma * x / 2
  });
  return {
    nodes,
    materials: [{ id: "mat", E: 30e9, nu: 0.25, thickness: 0.2 }],
    elements: [
      { id: "T1", nodes: ["A", "B", "E"], material: "mat" },
      { id: "T2", nodes: ["B", "C", "E"], material: "mat" },
      { id: "T3", nodes: ["C", "D", "E"], material: "mat" },
      { id: "T4", nodes: ["D", "A", "E"], material: "mat" }
    ],
    loads: [],
    supports: nodes.slice(0, 4).map(node => ({ node: node.id, ...prescribed(node.x, node.y) }))
  };
};

function largeRectangularPatch(divisions: number): PlaneStressCSTModel {
  const nodes = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) nodes.push({ id: `N${i}_${j}`, x: i, y: j });
  }
  const elements: PlaneStressCSTModel["elements"] = [];
  const id = (i: number, j: number) => `N${i}_${j}`;
  for (let j = 0; j < divisions; j++) {
    for (let i = 0; i < divisions; i++) {
      elements.push({ id: `T${elements.length + 1}`, nodes: [id(i,j), id(i+1,j), id(i+1,j+1)], material: "mat" });
      elements.push({ id: `T${elements.length + 1}`, nodes: [id(i,j), id(i+1,j+1), id(i,j+1)], material: "mat" });
    }
  }
  const supports: PlaneStressCSTModel["supports"] = [];
  for (let j = 0; j <= divisions; j++) supports.push({ node: id(0,j), ux: 0, uy: j === 0 ? 0 : null });
  const loads = Array.from({ length: divisions + 1 }, (_, j) => ({
    node: id(divisions,j), fx: 1000 / (divisions + 1), fy: 0
  }));
  return {
    nodes, elements, supports, loads,
    materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }]
  };
}

describe("Sparse plane-stress CST solver", () => {
  it("rejects sparse CST before allocating stiffness row Maps when memory preflight fails", () => {
    expect(() => solvePlaneStressCSTSparse(patchModel(), { maxMemoryBytes: 1 }))
      .toThrow(/resource preflight rejected the solve before sparse matrix assembly/);
  });

  it("matches the dense solver for an affine constant-strain patch", () => {
    const model = patchModel();
    const dense = solvePlaneStressCST(model);
    const sparse = solvePlaneStressCSTSparse(model);
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 11);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 11);
    }
    for (const element of model.elements) {
      expect(sparse.elements[element.id].stress.sx).toBeCloseTo(dense.elements[element.id].stress.sx, 3);
      expect(sparse.elements[element.id].stress.sy).toBeCloseTo(dense.elements[element.id].stress.sy, 3);
      expect(sparse.elements[element.id].stress.txy).toBeCloseTo(dense.elements[element.id].stress.txy, 3);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(sparse.freeDofResidual).toBeLessThan(1e-5);
  });

  it("solves a model above the dense 300-DOF cap without allocating a dense global matrix", () => {
    const model = largeRectangularPatch(12);
    expect(model.nodes.length * 2).toBe(338);
    expect(() => solvePlaneStressCST(model)).toThrow(/maximum is 300/);
    const result = solvePlaneStressCSTSparse(model, { tolerance: 1e-9 });
    expect(result.solver.method).toBe("jacobi-preconditioned-conjugate-gradient");
    expect(result.solver.iterations).toBeGreaterThan(0);
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-9);
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-4);
    expect(result.displacement.N12_6.ux).toBeGreaterThan(0);
  });

  it("matches the analytical resultant of a constant edge traction", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 1, y: 0 },
        { id: "C", x: 0, y: 1 }
      ],
      materials: [{ id: "traction-mat", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "traction-mat" }],
      loads: [],
      supports: [
        { node: "A", ux: 0, uy: 0 },
        { node: "B", ux: null, uy: 0 }
      ],
      edgeTractions: [{ id: "Q1", element: "T1", edge: 0, tx: 10, ty: 0 }]
    };
    const result = solvePlaneStressCSTSparse(model);
    const reactionX = Object.values(result.reactions).reduce((sum, value) => sum + value.rx, 0);
    expect(reactionX).toBeCloseTo(-2, 9);
    expect(result.forceBalance.resultant).toBeLessThan(1e-8);
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });

  it("matches the analytical resultant of constant element body-force density", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 1, y: 0 },
        { id: "C", x: 0, y: 1 }
      ],
      materials: [{ id: "body-mat", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "body-mat" }],
      loads: [],
      supports: [
        { node: "A", ux: 0, uy: 0 },
        { node: "B", ux: null, uy: 0 }
      ],
      bodyForces: [{ id: "BF1", element: "T1", bx: 10, by: 0 }]
    };
    const result = solvePlaneStressCSTSparse(model);
    const reactionX = Object.values(result.reactions).reduce((sum, value) => sum + value.rx, 0);
    expect(reactionX).toBeCloseTo(-1, 9);
    expect(result.forceBalance.resultant).toBeLessThan(1e-8);
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });

  it("rejects unsupported rigid-body modes and isolated nodes", () => {
    const unstable = patchModel();
    unstable.supports = [];
    expect(() => solvePlaneStressCSTSparse(unstable)).toThrow(/rigid-body modes/);
    const isolated = patchModel();
    isolated.nodes.push({ id: "ISO", x: 5, y: 5 });
    expect(() => solvePlaneStressCSTSparse(isolated)).toThrow(/isolated nodes/);
  });

  it("checks rigid-body restraints with component-local length scales", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1e8, y: 0 }, { id: "C", x: 0, y: 1e8 },
        { id: "D", x: 2e8, y: 0 }, { id: "E", x: 2e8 + 1e-3, y: 0 }, { id: "F", x: 2e8, y: 1e-3 }
      ],
      materials: [{ id: "mat", E: 1e9, nu: 0.25, thickness: 0.1 }],
      elements: [
        { id: "large", nodes: ["A", "B", "C"], material: "mat" },
        { id: "small", nodes: ["D", "E", "F"], material: "mat" }
      ],
      loads: [],
      supports: [
        { node: "A", ux: 0, uy: 0 }, { node: "B", ux: null, uy: 0 },
        { node: "D", ux: 0, uy: 0 }, { node: "E", ux: null, uy: 0 }
      ]
    };
    const result = solvePlaneStressCSTSparse(model);
    expect(result.solver.relativeResidual).toBe(0);
    expect(result.displacement.F.ux).toBe(0);
  });

  it("rejects invalid iterative solver controls", () => {
    expect(() => solvePlaneStressCSTSparse(patchModel(), { tolerance: 0 }))
      .toThrow(/tolerance/);
    expect(() => solvePlaneStressCSTSparse(patchModel(), { maxIterations: 0 }))
      .toThrow(/maxIterations/);
  });

  it("matches dense and sparse plane-strain solutions on the same affine patch", () => {
    const model = patchModel();
    const dense = solvePlaneStrainCST(model);
    const sparse = solvePlaneStrainCSTSparse(model);
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 10);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 10);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 3);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 3);
    }
    for (const element of model.elements) {
      expect(sparse.elements[element.id].stress.sx).toBeCloseTo(dense.elements[element.id].stress.sx, 3);
      expect(sparse.elements[element.id].stress.sy).toBeCloseTo(dense.elements[element.id].stress.sy, 3);
      expect(sparse.elements[element.id].stress.sz ?? 0).toBeCloseTo(dense.elements[element.id].stress.sz ?? 0, 3);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-5);
  });
});
