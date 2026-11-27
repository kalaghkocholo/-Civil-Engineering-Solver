import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressQ4Model } from "../domain/model";
import { solveQ4_2D } from "./plane-stress-q4";

const material = { id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 };
const ex = 1e-4, ey = -2e-4, gamma = 3e-4;
const affine = (x: number, y: number) => ({ ux: ex * x + gamma * y / 2, uy: ey * y + gamma * x / 2 });

function patchModel(): PlaneStressQ4Model {
  const nodes: Node2D[] = [];
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
    nodes.push({ id: `N${j * 3 + i + 1}`, x: i, y: j });
  }
  const nodeId = (i: number, j: number) => `N${j * 3 + i + 1}`;
  const elements = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    elements.push({ id: `Q${j * 2 + i + 1}`, nodes: [nodeId(i,j), nodeId(i+1,j), nodeId(i+1,j+1), nodeId(i,j+1)] as [string,string,string,string], material: "steel" });
  }
  return {
    nodes, materials: [material], elements, loads: [],
    supports: nodes.filter(node => node.x === 0 || node.x === 2 || node.y === 0 || node.y === 2)
      .map(node => ({ node: node.id, ...affine(node.x, node.y) }))
  };
}

describe("Global Q4 plane-stress/plane-strain solver", () => {
  it("passes an affine displacement patch across four Q4 elements", () => {
    const model = patchModel();
    const result = solveQ4_2D(model, "plane-stress");
    const factor = material.E / (1 - material.nu ** 2);
    const expected = {
      sx: factor * (ex + material.nu * ey),
      sy: factor * (ey + material.nu * ex),
      txy: material.E / (2 * (1 + material.nu)) * gamma
    };
    expect(result.displacement.N5.ux).toBeCloseTo(affine(1, 1).ux, 12);
    expect(result.displacement.N5.uy).toBeCloseTo(affine(1, 1).uy, 12);
    for (const element of Object.values(result.elements)) {
      expect(element.integrationPoints).toHaveLength(4);
      for (const point of element.integrationPoints) {
        expect(point.strain.ex).toBeCloseTo(ex, 11);
        expect(point.strain.ey).toBeCloseTo(ey, 11);
        expect(point.strain.gammaXY).toBeCloseTo(gamma, 11);
        expect(point.stress.sx).toBeCloseTo(expected.sx, 3);
        expect(point.stress.sy).toBeCloseTo(expected.sy, 3);
        expect(point.stress.txy).toBeCloseTo(expected.txy, 3);
      }
    }
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-4);
  });

  it("integrates Q4 body-force density and reports balanced reactions", () => {
    const model: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
      ],
      materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" }],
      loads: [], supports: ["A", "B", "C", "D"].map(node => ({ node, ux: 0, uy: 0 })),
      bodyForces: [{ id: "gravity", element: "Q1", bx: 10, by: -5 }]
    };
    const result = solveQ4_2D(model);
    const rx = Object.values(result.reactions).reduce((sum, item) => sum + item.rx, 0);
    const ry = Object.values(result.reactions).reduce((sum, item) => sum + item.ry, 0);
    // Area 2 m² × thickness 0.2 m × density components.
    expect(rx).toBeCloseTo(-4, 10);
    expect(ry).toBeCloseTo(2, 10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-10);
  });

  it("integrates constant traction on the fourth Q4 edge", () => {
    const model: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
      ],
      materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 0.2 }],
      elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" }],
      loads: [], supports: ["A", "B", "C", "D"].map(node => ({ node, ux: 0, uy: 0 })),
      edgeTractions: [{ id: "right", element: "Q1", edge: 1, tx: 10, ty: 0 }]
    };
    const result = solveQ4_2D(model);
    const rx = Object.values(result.reactions).reduce((sum, item) => sum + item.rx, 0);
    expect(rx).toBeCloseTo(-2, 10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-10);
  });

  it("rejects missing references, duplicate nodes and unsupported dense sizes", () => {
    const model = patchModel();
    expect(() => solveQ4_2D({ ...model, elements: [{ ...model.elements[0], nodes: ["N1", "N2", "N3", "missing"] }] }))
      .toThrow(/missing node/);
    expect(() => solveQ4_2D({ ...model, nodes: [...model.nodes, model.nodes[0]] })).toThrow(/node IDs/);
    const tooLarge: PlaneStressQ4Model = {
      ...model,
      nodes: Array.from({ length: 151 }, (_, i) => ({ id: `X${i}`, x: i, y: 0 }))
    };
    expect(() => solveQ4_2D(tooLarge)).toThrow(/limit exceeded/);
  });
});
