import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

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

describe("Q4 sparse-direct verification across mesh sizes", () => {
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
      expect(pcg.solver.relativeResidual).toBeLessThanOrEqual(1e-10);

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
