import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel } from "../domain/model";
import { computeCSTElementMatrices, solveCST2D } from "./plane-stress-cst";
import { solveCST2DSparse } from "./plane-stress-cst-sparse";
import { getElementContourValue } from "./plane-stress-postprocess";

const material = { id: "mat", E: 200e9, nu: 0.3, thickness: 0.2 };
const ex = 1e-4, ey = -2e-4, gamma = 3e-4;
const affine = (x: number, y: number) => ({
  ux: ex * x + gamma * y / 2,
  uy: ey * y + gamma * x / 2
});
const model: PlaneStressCSTModel = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
    { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "E", x: 1, y: 0.5 }
  ],
  materials: [material],
  elements: [
    { id: "T1", nodes: ["A", "B", "E"], material: "mat" },
    { id: "T2", nodes: ["B", "C", "E"], material: "mat" },
    { id: "T3", nodes: ["C", "D", "E"], material: "mat" },
    { id: "T4", nodes: ["D", "A", "E"], material: "mat" }
  ],
  loads: [],
  supports: ["A", "B", "C", "D"].map(id => {
    const node = ["A", "B", "C", "D"].map(key => modelNode(key)).find(item => item.id === id)!;
    return { node: id, ...affine(node.x, node.y) };
  })
};
function modelNode(id: string) {
  return ({ A: { id: "A", x: 0, y: 0 }, B: { id: "B", x: 2, y: 0 },
    C: { id: "C", x: 2, y: 1 }, D: { id: "D", x: 0, y: 1 } } as const)[id as "A" | "B" | "C" | "D"];
}

describe("Plane-strain CST formulation", () => {
  it("builds the plane-strain constitutive matrix", () => {
    const nodes = [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }
    ] as const;
    const matrices = computeCSTElementMatrices(nodes as unknown as [typeof nodes[number], typeof nodes[number], typeof nodes[number]], material, "plane-strain");
    const factor = material.E / ((1 + material.nu) * (1 - 2 * material.nu));
    expect(matrices.D[0][0]).toBeCloseTo(factor * (1 - material.nu), 3);
    expect(matrices.D[0][1]).toBeCloseTo(factor * material.nu, 3);
    expect(matrices.D[2][2]).toBeCloseTo(material.E / (2 * (1 + material.nu)), 3);
  });

  it("passes an affine constant-strain patch and recovers out-of-plane stress", () => {
    const result = solveCST2D(model, "plane-strain");
    const factor = material.E / ((1 + material.nu) * (1 - 2 * material.nu));
    const expectedSx = factor * ((1 - material.nu) * ex + material.nu * ey);
    const expectedSy = factor * (material.nu * ex + (1 - material.nu) * ey);
    const expectedTxy = material.E / (2 * (1 + material.nu)) * gamma;
    const expectedSz = material.nu * (expectedSx + expectedSy);
    for (const element of model.elements) {
      expect(result.elements[element.id].stress.sx).toBeCloseTo(expectedSx, 3);
      expect(result.elements[element.id].stress.sy).toBeCloseTo(expectedSy, 3);
      expect(result.elements[element.id].stress.txy).toBeCloseTo(expectedTxy, 3);
      expect(result.elements[element.id].stress.sz!).toBeCloseTo(expectedSz, 3);
    }
    const dense = result.elements.T1;
    const vmExpected = Math.sqrt(0.5 * ((expectedSx - expectedSy) ** 2
      + (expectedSy - expectedSz) ** 2 + (expectedSz - expectedSx) ** 2) + 3 * expectedTxy ** 2);
    expect(dense.vonMises).toBeCloseTo(vmExpected, 3);
    expect(getElementContourValue(result, "T1", "sz")).toBeCloseTo(expectedSz, 3);
  });

  it.each(["plane-stress", "plane-strain"] as const)(
    "passes an affine constant-strain patch on a distorted four-triangle CST mesh in %s",
    formulation => {
      const nodes = [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 2.2, y: 0.1 },
        { id: "C", x: 2.0, y: 1.4 },
        { id: "D", x: -0.1, y: 1.1 },
        { id: "E", x: 0.85, y: 0.57 }
      ];
      const localModel: PlaneStressCSTModel = {
        nodes,
        materials: [material],
        elements: [
          { id: "T1", nodes: ["A", "B", "E"], material: "mat" },
          { id: "T2", nodes: ["B", "C", "E"], material: "mat" },
          { id: "T3", nodes: ["C", "D", "E"], material: "mat" },
          { id: "T4", nodes: ["D", "A", "E"], material: "mat" }
        ],
        loads: [],
        supports: nodes.filter(node => node.id !== "E")
          .map(node => ({ node: node.id, ...affine(node.x, node.y) }))
      };
      const result = solveCST2D(localModel, formulation);
      const expected = formulation === "plane-stress"
        ? {
          sx: material.E / (1 - material.nu ** 2) * (ex + material.nu * ey),
          sy: material.E / (1 - material.nu ** 2) * (ey + material.nu * ex),
          txy: material.E / (2 * (1 + material.nu)) * gamma
        }
        : (() => {
          const factor = material.E / ((1 + material.nu) * (1 - 2 * material.nu));
          return {
            sx: factor * ((1 - material.nu) * ex + material.nu * ey),
            sy: factor * (material.nu * ex + (1 - material.nu) * ey),
            txy: material.E / (2 * (1 + material.nu)) * gamma
          };
        })();

      for (const element of Object.values(result.elements)) {
        expect(element.strain.ex).toBeCloseTo(ex, 10);
        expect(element.strain.ey).toBeCloseTo(ey, 10);
        expect(element.strain.gammaXY).toBeCloseTo(gamma, 10);
        expect(element.stress.sx).toBeCloseTo(expected.sx, 2);
        expect(element.stress.sy).toBeCloseTo(expected.sy, 2);
        expect(element.stress.txy).toBeCloseTo(expected.txy, 2);
      }
      expect(result.displacement.E.ux).toBeCloseTo(affine(0.85, 0.57).ux, 11);
      expect(result.displacement.E.uy).toBeCloseTo(affine(0.85, 0.57).uy, 11);
      expect(result.freeDofResidual).toBeLessThan(1e-5);
      expect(result.forceBalance.resultant).toBeLessThan(1e-5);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-5);
    }
  );

  it("matches sparse and dense plane-strain solutions", () => {
    const dense = solveCST2D(model, "plane-strain");
    const sparse = solveCST2DSparse(model, "plane-strain");
    for (const node of model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 11);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 11);
    }
    expect(sparse.elements.T1.stress.sz!).toBeCloseTo(dense.elements.T1.stress.sz!, 3);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-5);
  });
});
