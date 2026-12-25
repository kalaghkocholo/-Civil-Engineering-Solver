import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { solveQ4_2D } from "./plane-stress-q4";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";

const E = 200e9, nu = 0.3, thickness = 0.01;
const affine = (x: number, y: number) => ({ ux: 1e-4 * x + 1.5e-4 * y, uy: -2e-4 * y + 1.5e-4 * x });

function rectangularPatch(divisions: number): PlaneStressQ4Model {
  const nodes = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) nodes.push({ id: `N${i}_${j}`, x: i / divisions * 2, y: j / divisions });
  }
  const id = (i: number, j: number) => `N${i}_${j}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
    elements.push({ id: `Q${elements.length + 1}`, nodes: [id(i,j), id(i+1,j), id(i+1,j+1), id(i,j+1)], material: "mat" });
  }
  const boundary = nodes.filter(node => node.x === 0 || node.x === 2 || node.y === 0 || node.y === 1);
  return {
    nodes, elements, materials: [{ id: "mat", E, nu, thickness }], loads: [],
    supports: boundary.map(node => ({ node: node.id, ...affine(node.x, node.y) }))
  };
}

describe("Sparse Q4 continuum solver", () => {
  it("matches dense Q4 displacement, reactions and Gauss-point stress", () => {
    const model = rectangularPatch(2);
    const dense = solveQ4_2D(model);
    const sparse = solveQ4_2DSparse(model);
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 10);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 10);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 3);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 3);
    }
    for (const element of model.elements) {
      for (let i = 0; i < 4; i++) {
        expect(sparse.elements[element.id].integrationPoints[i].stress.sx)
          .toBeCloseTo(dense.elements[element.id].integrationPoints[i].stress.sx, 3);
        expect(sparse.elements[element.id].integrationPoints[i].vonMises)
          .toBeCloseTo(dense.elements[element.id].integrationPoints[i].vonMises, 3);
      }
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(sparse.freeDofResidual).toBeLessThan(1e-4);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-4);
    expect(sparse.solutionDiagnostics.status).toBe("pass");
    expect(dense.solutionDiagnostics.status).toBe("pass");
  });

  it("matches dense and sparse Q4 EAS5 on an affine patch", () => {
    const model = rectangularPatch(2);
    const dense = solveQ4_2D(model, "plane-stress", [], { elementFormulation: "eas5" });
    const sparse = solveQ4_2DSparse(model, "plane-stress", { elementFormulation: "eas5" });
    expect(dense.elementFormulation).toBe("eas5");
    expect(sparse.elementFormulation).toBe("eas5");
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 9);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 9);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 2);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 2);
    }
    for (const element of model.elements) for (let i = 0; i < 4; i++) {
      expect(sparse.elements[element.id].integrationPoints[i].stress.sx)
        .toBeCloseTo(dense.elements[element.id].integrationPoints[i].stress.sx, 2);
      expect(sparse.elements[element.id].integrationPoints[i].stress.sy)
        .toBeCloseTo(dense.elements[element.id].integrationPoints[i].stress.sy, 2);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(sparse.freeDofResidual).toBeLessThan(1e-4);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-4);
  });

  it("solves a Q4 model above the dense 300-DOF cap using sparse storage", () => {
    const model = rectangularPatch(12);
    expect(model.nodes.length * 2).toBe(338);
    expect(() => solveQ4_2D(model)).toThrow(/maximum is 300/);
    const result = solveQ4_2DSparse(model, "plane-stress", { tolerance: 1e-10 });
    expect(result.solver.method).toBe("incomplete-cholesky-zero-fill-pcg");
    expect(result.solver.iterations).toBeGreaterThan(0);
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(result.freeDofResidual).toBeLessThan(3e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
    expect(result.displacement.N6_6.ux).toBeCloseTo(affine(1, 0.5).ux, 8);
    expect(result.displacement.N6_6.uy).toBeCloseTo(affine(1, 0.5).uy, 8);
  });


  it("matches PCG and dense Q4 results with the sparse direct Cholesky backend", () => {
    const model = rectangularPatch(12);
    const pcg = solveQ4_2DSparse(model);
    const direct = solveQ4_2DSparse(model, "plane-stress", { linearSolver: "sparse-direct" });
    expect(direct.solver.method).toBe("sparse-direct-cholesky");
    expect(direct.solver.ordering).toBe("rcm");
    expect(direct.solver.iterations).toBe(0);
    expect(direct.solver.factorNonzeros).toBeGreaterThan(0);
    expect(direct.solver.fillInNonzeros).toBeGreaterThanOrEqual(0);
    expect(direct.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(direct.freeDofResidual).toBeLessThan(3e-4);
    expect(direct.forceBalance.resultant).toBeLessThan(1e-3);
    for (const node of model.nodes) {
      expect(direct.displacement[node.id].ux).toBeCloseTo(pcg.displacement[node.id].ux, 8);
      expect(direct.displacement[node.id].uy).toBeCloseTo(pcg.displacement[node.id].uy, 8);
    }
  });

  it("retains Jacobi as an explicit comparison and fallback option", () => {
    const model = rectangularPatch(12);
    const ichol = solveQ4_2DSparse(model);
    const jacobi = solveQ4_2DSparse(model, "plane-stress", { preconditioner: "jacobi" });
    expect(jacobi.solver.method).toBe("jacobi-preconditioned-conjugate-gradient");
    expect(ichol.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(jacobi.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    for (const node of model.nodes) {
      expect(ichol.displacement[node.id].ux).toBeCloseTo(jacobi.displacement[node.id].ux, 8);
      expect(ichol.displacement[node.id].uy).toBeCloseTo(jacobi.displacement[node.id].uy, 8);
    }
    expect(ichol.solver.iterations).toBeLessThanOrEqual(jacobi.solver.iterations);
  });

  it("uses automatic IC(0)-first selection and reports the selected method", () => {
    const model = rectangularPatch(12);
    const automatic = solveQ4_2DSparse(model, "plane-stress", { preconditioner: "auto" });
    expect(automatic.solver.requestedPreconditioner).toBe("auto");
    expect(automatic.solver.method).toBe("incomplete-cholesky-zero-fill-pcg");
    expect(automatic.solver.fallbackReason).toBeNull();
    expect(automatic.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(automatic.freeDofResidual).toBeLessThan(3e-4);
    expect(automatic.forceBalance.resultant).toBeLessThan(1e-3);
  });

  it("keeps explicit preconditioner selection observable", () => {
    const model = rectangularPatch(2);
    const jacobi = solveQ4_2DSparse(model, "plane-stress", { preconditioner: "jacobi" });
    expect(jacobi.solver.requestedPreconditioner).toBe("jacobi");
    expect(jacobi.solver.method).toBe("jacobi-preconditioned-conjugate-gradient");
    expect(jacobi.solver.fallbackReason).toBeNull();
  });

  it("integrates Q4 edge traction and body force consistently", () => {
    const model: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
      ],
      materials: [{ id: "mat", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "mat" }],
      loads: [], supports: ["A", "B", "C", "D"].map(node => ({ node, ux: 0, uy: 0 })),
      edgeTractions: [{ id: "right", element: "Q1", edge: 1, tx: 10, ty: 0 }],
      bodyForces: [{ id: "gravity", element: "Q1", bx: 10, by: -5 }]
    };
    const dense = solveQ4_2D(model), sparse = solveQ4_2DSparse(model);
    for (const node of model.nodes) {
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 10);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 10);
    }
    const rx = Object.values(sparse.reactions).reduce((sum, value) => sum + value.rx, 0);
    const ry = Object.values(sparse.reactions).reduce((sum, value) => sum + value.ry, 0);
    expect(rx).toBeCloseTo(-6, 10);
    expect(ry).toBeCloseTo(2, 10);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-10);
  });

  it("assembles distributed body forces across adjacent Q4 elements and shared nodes", () => {
    const nodes = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 2, y: 0 },
      { id: "D", x: 0, y: 1 }, { id: "E", x: 1, y: 1 }, { id: "F", x: 2, y: 1 }
    ];
    const model: PlaneStressQ4Model = {
      nodes,
      materials: [{ id: "mat", E, nu, thickness }],
      elements: [
        { id: "Q1", nodes: ["A", "B", "E", "D"], material: "mat" },
        { id: "Q2", nodes: ["B", "C", "F", "E"], material: "mat" }
      ],
      loads: [],
      supports: nodes.map(node => ({ node: node.id, ux: 0, uy: 0 })),
      bodyForces: [
        { id: "BF1", element: "Q1", bx: 1000, by: -500 },
        { id: "BF2", element: "Q2", bx: 1000, by: -500 }
      ]
    };
    const dense = solveQ4_2D(model), sparse = solveQ4_2DSparse(model);
    const shared = new Set(["B", "E"]);
    for (const result of [dense, sparse]) {
      for (const node of nodes) {
        const factor = shared.has(node.id) ? 2 : 1;
        expect(result.reactions[node.id].rx).toBeCloseTo(-2.5 * factor, 9);
        expect(result.reactions[node.id].ry).toBeCloseTo(1.25 * factor, 9);
      }
      expect(Object.values(result.reactions).reduce((sum, value) => sum + value.rx, 0)).toBeCloseTo(-20, 9);
      expect(Object.values(result.reactions).reduce((sum, value) => sum + value.ry, 0)).toBeCloseTo(10, 9);
      const reactionMoment = nodes.reduce((sum, node) =>
        sum + node.x * result.reactions[node.id].ry - node.y * result.reactions[node.id].rx, 0);
      expect(reactionMoment).toBeCloseTo(20, 9);
      expect(result.forceBalance.resultant).toBeLessThan(1e-8);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
    }
    for (const node of nodes) {
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 9);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 9);
    }
  });

  it("matches dense and sparse B-bar plane-strain results near incompressibility", () => {
    const base = rectangularPatch(2);
    const model: PlaneStressQ4Model = {
      ...base,
      materials: [{ id: "mat", E, nu: 0.4999, thickness }]
    };
    const dense = solveQ4_2D(model, "plane-strain");
    const sparse = solveQ4_2DSparse(model, "plane-strain", { tolerance: 1e-11 });
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 9);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 9);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 1);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 1);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-11);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-3);
  });

  it("keeps standard Q4 as the automatic baseline in the sparse backend", () => {
    const model = rectangularPatch(1);
    const result = solveQ4_2DSparse(model, "plane-stress", {
      elementFormulation: "auto", formulationBehavior: "bending-dominant"
    });
    expect(result.elementFormulation).toBe("standard");
    expect(result.formulationSelection?.selectedFormulation).toBe("standard");
    expect(result.formulationSelection?.warnings.join(" ")).toMatch(/EAS5 remains experimental and opt-in/);
    expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });

  it.each(["standard", "pian-sumihara", "eas5"] as const)(
    "preserves a strongly distorted affine patch in the sparse %s formulation",
    elementFormulation => {
      const coordinates = [
        [0, 0], [1, 0], [2, 0],
        [0, 1], [1.35, 0.8], [2, 1],
        [0, 2], [1, 2], [2, 2]
      ];
      const nodes = coordinates.map(([x, y], index) => ({ id: `SD${index}`, x, y }));
      const id = (i: number, j: number) => `SD${j * 3 + i}`;
      const elements: PlaneStressQ4Model["elements"] = [];
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        elements.push({
          id: `SDQ${j * 2 + i}`,
          nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
          material: "mat"
        });
      }
      const model: PlaneStressQ4Model = {
        nodes, elements, materials: [{ id: "mat", E, nu, thickness }], loads: [],
        supports: nodes.filter(node => node.x === 0 || node.x === 2 || node.y === 0 || node.y === 2)
          .map(node => ({ node: node.id, ...affine(node.x, node.y) }))
      };
      const result = solveQ4_2DSparse(model, "plane-stress", {
        tolerance: 1e-10, elementFormulation
      });
      const centre = nodes.find(node => node.id === "SD4")!;
      expect(result.elementFormulation).toBe(elementFormulation);
      expect(result.displacement[centre.id].ux).toBeCloseTo(affine(centre.x, centre.y).ux, 9);
      expect(result.displacement[centre.id].uy).toBeCloseTo(affine(centre.x, centre.y).uy, 9);
      expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
      expect(result.forceBalance.resultant).toBeLessThan(1e-3);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-3);
      for (const element of Object.values(result.elements)) for (const point of element.integrationPoints) {
        expect(point.strain.ex).toBeCloseTo(1e-4, 9);
        expect(point.strain.ey).toBeCloseTo(-2e-4, 9);
        expect(point.strain.gammaXY).toBeCloseTo(3e-4, 9);
      }
    }
  );

  it("checks rigid-body restraints with component-local length scales", () => {
    const model: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1e8, y: 0 },
        { id: "C", x: 1e8, y: 1e8 }, { id: "D", x: 0, y: 1e8 },
        { id: "E", x: 2e8, y: 0 }, { id: "F", x: 2e8 + 1e-3, y: 0 },
        { id: "G", x: 2e8 + 1e-3, y: 1e-3 }, { id: "H", x: 2e8, y: 1e-3 }
      ],
      elements: [
        { id: "large", nodes: ["A", "B", "C", "D"], material: "mat" },
        { id: "small", nodes: ["E", "F", "G", "H"], material: "mat" }
      ],
      materials: [{ id: "mat", E, nu, thickness }],
      loads: [],
      supports: [
        { node: "A", ux: 0, uy: 0 }, { node: "B", ux: null, uy: 0 },
        { node: "E", ux: 0, uy: 0 }, { node: "F", ux: null, uy: 0 }
      ]
    };
    const result = solveQ4_2DSparse(model);
    expect(result.solver.relativeResidual).toBe(0);
    expect(result.displacement.H.ux).toBe(0);
  });

  it("rejects mechanisms, isolated nodes and invalid iteration controls", () => {
    const model = rectangularPatch(1);
    expect(() => solveQ4_2DSparse({ ...model, supports: [] })).toThrow(/rigid-body modes/);
    expect(() => solveQ4_2DSparse({ ...model, nodes: [...model.nodes, { id: "isolated", x: 4, y: 4 }] }))
      .toThrow(/isolated nodes/);
    expect(() => solveQ4_2DSparse(model, "plane-stress", { tolerance: 0 })).toThrow(/tolerance/);
    expect(() => solveQ4_2DSparse(model, "plane-stress", { maxIterations: 0 })).toThrow(/maxIterations/);
  });

  it("rejects a remaining rotational rigid-body mode even when two translations are restrained", () => {
    const model = rectangularPatch(1);
    const supports = [
      { node: "N0_0", ux: 0, uy: null },
      { node: "N1_0", ux: 0, uy: null }
    ];
    expect(() => solveQ4_2DSparse({ ...model, supports })).toThrow(/rigid-body modes/);
  });

  it("matches dense and sparse plane-strain Q4 stress and reaction results", () => {
    const model = rectangularPatch(2);
    const dense = solveQ4_2D(model, "plane-strain");
    const sparse = solveQ4_2DSparse(model, "plane-strain");
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 9);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 9);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 2);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 2);
    }
    for (const element of model.elements) {
      for (let i = 0; i < 4; i++) {
        expect(sparse.elements[element.id].integrationPoints[i].stress.sz)
          .toBeCloseTo(dense.elements[element.id].integrationPoints[i].stress.sz, 2);
        expect(sparse.elements[element.id].integrationPoints[i].vonMises)
          .toBeCloseTo(dense.elements[element.id].integrationPoints[i].vonMises, 2);
      }
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-4);
  });
});
