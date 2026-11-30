import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse, solveQ4_2DSparseWithAmdOrderingResult } from "../plane-stress-q4-sparse";
import type { SuiteSparseAmdOrderingResult } from "../suitesparse-amd-adapter";
import type { Q4HangingNodeConstraint } from "../q4-hanging-node";

const E = 200e9;
const nu = 0.3;
const thickness = 0.01;
const affine = (x: number, y: number) => ({
  ux: 1e-4 * x + 1.5e-4 * y,
  uy: -2e-4 * y + 1.5e-4 * x
});

function rectangularPatch(divisions: number): PlaneStressQ4Model {
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) {
      nodes.push({ id: `N${i}_${j}`, x: i / divisions * 2, y: j / divisions });
    }
  }
  const id = (i: number, j: number) => `N${i}_${j}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) {
    for (let i = 0; i < divisions; i++) {
      elements.push({
        id: `Q${elements.length + 1}`,
        nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
        material: "mat"
      });
    }
  }
  const boundary = nodes.filter(node =>
    node.x === 0 || node.x === 2 || node.y === 0 || node.y === 1
  );
  return {
    nodes,
    elements,
    materials: [{ id: "mat", E, nu, thickness }],
    loads: [],
    supports: boundary.map(node => ({ node: node.id, ...affine(node.x, node.y) }))
  };
}

function loadedCantilever(): PlaneStressQ4Model {
  const divisionsX = 12, divisionsY = 4, length = 4, height = 0.2, tipLoad = 1_000;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisionsY; j++) for (let i = 0; i <= divisionsX; i++) {
    nodes.push({ id: `N${i}_${j}`, x: length * i / divisionsX, y: height * j / divisionsY });
  }
  const id = (i: number, j: number) => `N${i}_${j}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisionsY; j++) for (let i = 0; i < divisionsX; i++) {
    elements.push({
      id: `Q${elements.length + 1}`,
      nodes: [id(i,j), id(i+1,j), id(i+1,j+1), id(i,j+1)],
      material: "mat"
    });
  }
  const rightElements = elements.filter(element =>
    element.nodes[1].startsWith(`N${divisionsX}_`)
    && element.nodes[2].startsWith(`N${divisionsX}_`)
  );
  return {
    nodes, elements, materials: [{ id: "mat", E, nu, thickness }],
    loads: [],
    supports: nodes.filter(node => node.x === 0).map(node => ({ node: node.id, ux: 0, uy: 0 })),
    edgeTractions: rightElements.map(element => ({
      id: `tip-${element.id}`, element: element.id, edge: 1, tx: 0,
      ty: -tipLoad / (height * thickness)
    }))
  };
}


function hangingCantilever(): { model: PlaneStressQ4Model; constraints: Q4HangingNodeConstraint[] } {
  const model: PlaneStressQ4Model = {
    nodes: [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
      { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
      { id: "F", x: 2, y: 0 }, { id: "G", x: 2, y: 0.5 },
      { id: "E", x: 1, y: 0.5 }, { id: "H", x: 2, y: 1 }
    ],
    elements: [
      { id: "C0", nodes: ["A", "B", "C", "D"], material: "mat" },
      { id: "R1", nodes: ["B", "F", "G", "E"], material: "mat" },
      { id: "R2", nodes: ["E", "G", "H", "C"], material: "mat" }
    ],
    materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
    loads: [],
    supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }],
    edgeTractions: [
      { id: "right-bottom", element: "R1", edge: 1, tx: 0, ty: -100_000 },
      { id: "right-top", element: "R2", edge: 1, tx: 0, ty: -100_000 }
    ]
  };
  const constraints: Q4HangingNodeConstraint[] = [{
    slaveNodeId: "E",
    x: 1,
    y: 0.5,
    masterNodeIds: ["B", "C"],
    weights: [0.5, 0.5],
    dofs: ["ux", "uy"],
    refinedElementId: "R1",
    coarseElementId: "C0",
    edgeKey: "B|C"
  }];
  return { model, constraints };
}

describe("Q4 sparse-direct verification across mesh sizes", () => {
  it("applies a validated precomputed permutation to the actual MPC/Dirichlet-reduced Q4 system", () => {
    const { model, constraints } = hangingCantilever();
    const baseline = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct",
      ordering: "natural"
    }, constraints);
    const dimension = baseline.dofAccounting.solverDofs;
    const permutation = Array.from({ length: dimension }, (_, index) => dimension - index - 1);
    const amdOrdering: SuiteSparseAmdOrderingResult = {
      version: "3.3.4",
      status: "ok",
      permutation,
      inversePermutation: [...permutation],
      inputNonzeros: 0,
      info: {
        symmetry: null,
        approximateFactorOffDiagonalNonzeros: null,
        memoryBytes: null,
        denseRowsOrColumns: null,
        maximumFactorColumnNonzeros: null
      }
    };
    const ordered = solveQ4_2DSparseWithAmdOrderingResult(
      model, amdOrdering, "plane-stress", {}, constraints
    );
    expect(ordered.solver.method).toBe("sparse-direct-cholesky");
    expect(ordered.solver.ordering).toBe("amd");
    expect(ordered.dofAccounting).toEqual(baseline.dofAccounting);
    expect(ordered.dofAccounting.mpcDependentDofs).toBe(2);
    expect(ordered.solver.relativeResidual).toBeLessThanOrEqual(1e-9);
    expect(ordered.freeDofResidual).toBeLessThan(1e-3);
    expect(ordered.forceBalance.resultant).toBeLessThan(1e-5);
    expect(ordered.momentBalance.residual).toBeCloseTo(baseline.momentBalance.residual, 6);
    for (const node of model.nodes) {
      expect(ordered.displacement[node.id].ux).toBeCloseTo(baseline.displacement[node.id].ux, 8);
      expect(ordered.displacement[node.id].uy).toBeCloseTo(baseline.displacement[node.id].uy, 8);
      expect(ordered.reactions[node.id].rx).toBeCloseTo(baseline.reactions[node.id].rx, 2);
      expect(ordered.reactions[node.id].ry).toBeCloseTo(baseline.reactions[node.id].ry, 2);
    }
    expect(() => solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct",
      ordering: "amd"
    }, constraints)).toThrow(/is asynchronous/);
  });

  it("compares sparse-direct and PCG on a loaded cantilever with active free DOFs", () => {
    const model = loadedCantilever();
    const pcg = solveQ4_2DSparse(model, "plane-stress", {
      tolerance: 1e-8, maxIterations: 20_000, preconditioner: "ichol0"
    });
    const direct = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    });
    expect(direct.solver.method).toBe("sparse-direct-cholesky");
    expect(direct.solver.relativeResidual).toBeLessThanOrEqual(1e-9);
    expect(pcg.solver.relativeResidual).toBeLessThanOrEqual(1e-8);
    expect(direct.freeDofResidual).toBeLessThan(1e-3);
    expect(pcg.freeDofResidual).toBeLessThan(1e-3);
    expect(direct.forceBalance.resultant).toBeLessThan(1e-5);
    expect(pcg.forceBalance.resultant).toBeLessThan(1e-5);
    for (const node of model.nodes) {
      expect(direct.displacement[node.id].ux).toBeCloseTo(pcg.displacement[node.id].ux, 6);
      expect(direct.displacement[node.id].uy).toBeCloseTo(pcg.displacement[node.id].uy, 6);
      expect(direct.reactions[node.id].rx).toBeCloseTo(pcg.reactions[node.id].rx, 2);
      expect(direct.reactions[node.id].ry).toBeCloseTo(pcg.reactions[node.id].ry, 2);
    }
  }, 30_000);

  it.each([16, 20])(
    "matches PCG for a %i-by-%i structured patch",
    divisions => {
      const model = rectangularPatch(divisions);
      const pcg = solveQ4_2DSparse(model, "plane-stress", {
        tolerance: 1e-10,
        preconditioner: "ichol0"
      });
      const direct = solveQ4_2DSparse(model, "plane-stress", {
        linearSolver: "sparse-direct"
      });

      expect(direct.solver.method).toBe("sparse-direct-cholesky");
      expect(direct.solver.iterations).toBe(0);
      expect(direct.solver.factorNonzeros).toBeGreaterThan(0);
      expect(direct.solver.fillInNonzeros).toBeGreaterThanOrEqual(0);
      expect(direct.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
      expect(direct.freeDofResidual).toBeLessThan(5e-4);
      expect(direct.forceBalance.resultant).toBeLessThan(1e-3);
      expect(pcg.solver.relativeResidual).toBeLessThanOrEqual(1e-8);

      for (const node of model.nodes) {
        expect(direct.displacement[node.id].ux).toBeCloseTo(pcg.displacement[node.id].ux, 7);
        expect(direct.displacement[node.id].uy).toBeCloseTo(pcg.displacement[node.id].uy, 7);
        expect(direct.reactions[node.id].rx).toBeCloseTo(pcg.reactions[node.id].rx, 2);
        expect(direct.reactions[node.id].ry).toBeCloseTo(pcg.reactions[node.id].ry, 2);
      }
    },
    30_000
  );
});
