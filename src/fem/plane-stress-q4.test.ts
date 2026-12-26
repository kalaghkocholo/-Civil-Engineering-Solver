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

function taperedPatchModel(): PlaneStressQ4Model {
  const nodes: Node2D[] = [];
  const nodeId = (i: number, j: number) => `T${j * 3 + i + 1}`;
  for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
    const x = 2 * i;
    const bottom = x / 4;
    const top = 4 - x / 4;
    const y = bottom + (top - bottom) * j / 2;
    nodes.push({ id: nodeId(i, j), x, y });
  }
  const elements = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    elements.push({
      id: `TQ${j * 2 + i + 1}`,
      nodes: [nodeId(i, j), nodeId(i + 1, j), nodeId(i + 1, j + 1), nodeId(i, j + 1)] as [string, string, string, string],
      material: "steel"
    });
  }
  return {
    nodes, materials: [material], elements, loads: [],
    supports: nodes.filter((_, index) => {
      const i = index % 3, j = Math.floor(index / 3);
      return i === 0 || i === 2 || j === 0 || j === 2;
    }).map(node => ({ node: node.id, ...affine(node.x, node.y) }))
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
    expect(result.solutionDiagnostics.status).toBe("pass");
  });

  it("passes a multi-element affine patch on the actual tapered-trapezoid mapping", () => {
    const model = taperedPatchModel();
    const result = solveQ4_2D(model, "plane-stress");
    const factor = material.E / (1 - material.nu ** 2);
    const expected = {
      sx: factor * (ex + material.nu * ey),
      sy: factor * (ey + material.nu * ex),
      txy: material.E / (2 * (1 + material.nu)) * gamma
    };
    const center = model.nodes.find(node => node.id === "T5")!;
    expect(result.displacement.T5.ux).toBeCloseTo(affine(center.x, center.y).ux, 12);
    expect(result.displacement.T5.uy).toBeCloseTo(affine(center.x, center.y).uy, 12);
    for (const element of Object.values(result.elements)) {
      for (const point of element.integrationPoints) {
        expect(point.strain.ex).toBeCloseTo(ex, 10);
        expect(point.strain.ey).toBeCloseTo(ey, 10);
        expect(point.strain.gammaXY).toBeCloseTo(gamma, 10);
        expect(point.stress.sx).toBeCloseTo(expected.sx, 2);
        expect(point.stress.sy).toBeCloseTo(expected.sy, 2);
        expect(point.stress.txy).toBeCloseTo(expected.txy, 2);
      }
    }
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-4);
  });

  it("maps constant shear traction on the tapered right edge to exact endpoint forces and moment", () => {
    const base = taperedPatchModel();
    const nodes = base.nodes;
    const model: PlaneStressQ4Model = {
      ...base,
      materials: [{ ...material, thickness: 0.1 }],
      supports: nodes.map(node => ({ node: node.id, ux: 0, uy: 0 })),
      edgeTractions: [
        { id: "ic3-edge-shear-lower", element: "TQ2", edge: 1, tx: 0, ty: -100e6 },
        { id: "ic3-edge-shear-upper", element: "TQ4", edge: 1, tx: 0, ty: -100e6 }
      ]
    };
    const result = solveQ4_2D(model, "plane-stress");
    const reactions = result.reactions;
    expect(reactions.T3.ry).toBeCloseTo(5e6, 6);
    expect(reactions.T6.ry).toBeCloseTo(10e6, 6);
    expect(reactions.T9.ry).toBeCloseTo(5e6, 6);
    for (const id of ["T3", "T6", "T9"]) expect(reactions[id].rx).toBeCloseTo(0, 6);
    expect(reactions.T5.ry).toBeCloseTo(0, 6);
    expect(reactions.T8.ry).toBeCloseTo(0, 6);
    expect(result.forceBalance.resultant).toBeLessThan(1e-7);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-5);
    expect(result.momentBalance.appliedMoment).toBeCloseTo(-80e6, 5);
  });

  it.each(["plane-stress", "plane-strain"] as const)(
    "selects Q4 EAS5 and preserves the affine patch in %s",
    formulation => {
      const model = patchModel();
      const result = solveQ4_2D(model, formulation, [], { elementFormulation: "eas5" });
      expect(result.elementFormulation).toBe("eas5");
      expect(result.displacement.N5.ux).toBeCloseTo(affine(1, 1).ux, 10);
      expect(result.displacement.N5.uy).toBeCloseTo(affine(1, 1).uy, 10);
      const expectedStress = formulation === "plane-stress"
        ? [
          material.E / (1 - material.nu ** 2) * (ex + material.nu * ey),
          material.E / (1 - material.nu ** 2) * (ey + material.nu * ex),
          material.E / (2 * (1 + material.nu)) * gamma
        ]
        : (() => {
          const lambda = material.E * material.nu / ((1 + material.nu) * (1 - 2 * material.nu));
          const mu = material.E / (2 * (1 + material.nu));
          return [
            2 * mu * ex + lambda * (ex + ey),
            2 * mu * ey + lambda * (ex + ey),
            mu * gamma
          ];
        })();
      for (const element of Object.values(result.elements)) for (const point of element.integrationPoints) {
        expect(point.strain.ex).toBeCloseTo(ex, 10);
        expect(point.strain.ey).toBeCloseTo(ey, 10);
        expect(point.strain.gammaXY).toBeCloseTo(gamma, 10);
        expect(point.stress.sx).toBeCloseTo(expectedStress[0], 2);
        expect(point.stress.sy).toBeCloseTo(expectedStress[1], 2);
        expect(point.stress.txy).toBeCloseTo(expectedStress[2], 2);
      }
      expect(result.freeDofResidual).toBeLessThan(1e-3);
      expect(result.forceBalance.resultant).toBeLessThan(1e-3);
    }
  );

  it("passes an affine patch on a distorted multi-element Q4 mesh against the analytical constant-strain solution", () => {
    const nodes: Node2D[] = [];
    const nodeId = (i: number, j: number) => "W" + j + "_" + i;
    for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
      nodes.push({
        id: nodeId(i, j),
        x: i + 0.08 * i * j + 0.03 * j,
        y: j + 0.06 * i * j + 0.02 * i
      });
    }
    const elements = [];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      elements.push({
        id: "WQ" + (j * 2 + i + 1),
        nodes: [nodeId(i,j), nodeId(i+1,j), nodeId(i+1,j+1), nodeId(i,j+1)] as [string,string,string,string],
        material: "steel"
      });
    }
    const model: PlaneStressQ4Model = {
      nodes, materials: [material], elements, loads: [],
      supports: nodes.filter(node => {
        const i = Number(node.id.split("_")[1]), j = Number(node.id.slice(1).split("_")[0]);
        return i === 0 || i === 2 || j === 0 || j === 2;
      }).map(node => ({ node: node.id, ...affine(node.x, node.y) }))
    };
    const expectedSx = material.E / (1 - material.nu ** 2) * (ex + material.nu * ey);
    const expectedSy = material.E / (1 - material.nu ** 2) * (ey + material.nu * ex);
    const expectedTxy = material.E / (2 * (1 + material.nu)) * gamma;
    const centre = nodes.find(node => node.id === "W1_1")!;
    for (const elementFormulation of ["standard", "pian-sumihara", "eas5"] as const) {
      const result = solveQ4_2D(model, "plane-stress", [], { elementFormulation });
      expect(result.displacement[centre.id].ux).toBeCloseTo(affine(centre.x, centre.y).ux, 10);
      expect(result.displacement[centre.id].uy).toBeCloseTo(affine(centre.x, centre.y).uy, 10);
      for (const element of Object.values(result.elements)) for (const point of element.integrationPoints) {
        expect(point.strain.ex).toBeCloseTo(ex, 10);
        expect(point.strain.ey).toBeCloseTo(ey, 10);
        expect(point.strain.gammaXY).toBeCloseTo(gamma, 10);
        expect(point.stress.sx).toBeCloseTo(expectedSx, 2);
        expect(point.stress.sy).toBeCloseTo(expectedSy, 2);
        expect(point.stress.txy).toBeCloseTo(expectedTxy, 2);
      }
      expect(result.freeDofResidual).toBeLessThan(1e-3);
      expect(result.forceBalance.resultant).toBeLessThan(1e-3);
    }
  });

  it("is invariant to global node IDs, node storage order and element storage order", () => {
    const original = patchModel();
    const idMap = new Map(original.nodes.map((node, index) => [node.id, `R${100 + (original.nodes.length - index)}`]));
    const permuted: PlaneStressQ4Model = {
      ...original,
      nodes: [...original.nodes].reverse().map(node => ({ ...node, id: idMap.get(node.id)! })),
      elements: [...original.elements].reverse().map(element => ({
        ...element,
        nodes: element.nodes.map(id => idMap.get(id)!) as [string, string, string, string]
      })),
      supports: [...original.supports].reverse().map(support => ({
        ...support,
        node: idMap.get(support.node)!
      }))
    };
    const baseline = solveQ4_2D(original, "plane-stress", [], { elementFormulation: "eas5" });
    const renamed = solveQ4_2D(permuted, "plane-stress", [], { elementFormulation: "eas5" });
    for (const node of original.nodes) {
      const mappedId = idMap.get(node.id)!;
      expect(renamed.displacement[mappedId].ux).toBeCloseTo(baseline.displacement[node.id].ux, 11);
      expect(renamed.displacement[mappedId].uy).toBeCloseTo(baseline.displacement[node.id].uy, 11);
      expect(renamed.reactions[mappedId].rx).toBeCloseTo(baseline.reactions[node.id].rx, 6);
      expect(renamed.reactions[mappedId].ry).toBeCloseTo(baseline.reactions[node.id].ry, 6);
    }
    for (const element of original.elements) {
      const before = baseline.elements[element.id].integrationPoints;
      const after = renamed.elements[element.id].integrationPoints;
      expect(after).toHaveLength(before.length);
      for (let point = 0; point < before.length; point++) {
        expect(after[point].strain.ex).toBeCloseTo(before[point].strain.ex, 11);
        expect(after[point].strain.ey).toBeCloseTo(before[point].strain.ey, 11);
        expect(after[point].strain.gammaXY).toBeCloseTo(before[point].strain.gammaXY, 11);
        expect(after[point].stress.sx).toBeCloseTo(before[point].stress.sx, 5);
        expect(after[point].stress.sy).toBeCloseTo(before[point].stress.sy, 5);
        expect(after[point].stress.txy).toBeCloseTo(before[point].stress.txy, 5);
      }
    }
    expect(renamed.forceBalance.resultant).toBeLessThan(1e-3);
    expect(renamed.freeDofResidual).toBeLessThan(1e-3);
  });

  it.each(["plane-stress", "plane-strain"] as const)(
    "passes the affine patch on a strongly distorted convex four-element mesh in %s",
    formulation => {
      const coordinates = [
        [0, 0], [1, 0], [2, 0],
        [0, 1], [1.35, 0.8], [2, 1],
        [0, 2], [1, 2], [2, 2]
      ];
      const nodes: Node2D[] = coordinates.map(([x, y], index) => ({
        id: `SD${index}`, x, y
      }));
      const id = (i: number, j: number) => `SD${j * 3 + i}`;
      const elements = [];
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        elements.push({
          id: `SDQ${j * 2 + i}`,
          nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)] as [string, string, string, string],
          material: "steel"
        });
      }
      const model: PlaneStressQ4Model = {
        nodes, materials: [material], elements, loads: [],
        supports: nodes.filter(node => node.x === 0 || node.x === 2 || node.y === 0 || node.y === 2)
          .map(node => ({ node: node.id, ...affine(node.x, node.y) }))
      };
      const expected = formulation === "plane-stress"
        ? [
          material.E / (1 - material.nu ** 2) * (ex + material.nu * ey),
          material.E / (1 - material.nu ** 2) * (ey + material.nu * ex),
          material.E / (2 * (1 + material.nu)) * gamma
        ]
        : (() => {
          const factor = material.E / ((1 + material.nu) * (1 - 2 * material.nu));
          return [
            factor * ((1 - material.nu) * ex + material.nu * ey),
            factor * (material.nu * ex + (1 - material.nu) * ey),
            material.E / (2 * (1 + material.nu)) * gamma
          ];
        })();
      const centre = nodes.find(node => node.id === "SD4")!;
      for (const elementFormulation of ["standard", "eas5"] as const) {
        const result = solveQ4_2D(model, formulation, [], { elementFormulation });
        expect(result.displacement[centre.id].ux).toBeCloseTo(affine(centre.x, centre.y).ux, 9);
        expect(result.displacement[centre.id].uy).toBeCloseTo(affine(centre.x, centre.y).uy, 9);
        for (const element of Object.values(result.elements)) for (const point of element.integrationPoints) {
          expect(point.strain.ex).toBeCloseTo(ex, 9);
          expect(point.strain.ey).toBeCloseTo(ey, 9);
          expect(point.strain.gammaXY).toBeCloseTo(gamma, 9);
          expect(point.stress.sx).toBeCloseTo(expected[0], 1);
          expect(point.stress.sy).toBeCloseTo(expected[1], 1);
          expect(point.stress.txy).toBeCloseTo(expected[2], 1);
        }
        expect(result.freeDofResidual).toBeLessThan(1e-3);
        expect(result.forceBalance.resultant).toBeLessThan(1e-3);
        expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-3);
      }
    }
  );

  it("keeps standard Q4 as the automatic baseline for bending-dominant requests", () => {
    const model = patchModel();
    const result = solveQ4_2D(model, "plane-stress", [], {
      elementFormulation: "auto", formulationBehavior: "bending-dominant"
    });
    expect(result.elementFormulation).toBe("standard");
    expect(result.formulationSelection?.selectedFormulation).toBe("standard");
    expect(result.formulationSelection?.warnings.join(" ")).toMatch(/EAS5 remains experimental and opt-in/);
    expect(result.formulationSelection?.strategy).toBe("evidence-informed-rules-v1");
    expect(result.displacement.N5.ux).toBeCloseTo(affine(1, 1).ux, 10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
  });

  it("retains the affine patch at near-incompressible plane strain with B-bar", () => {
    const nearIncompressibleMaterial = { ...material, nu: 0.4999 };
    const base = patchModel();
    const model: PlaneStressQ4Model = { ...base, materials: [nearIncompressibleMaterial] };
    const result = solveQ4_2D(model, "plane-strain");
    for (const node of model.nodes) {
      expect(Number.isFinite(result.displacement[node.id].ux)).toBe(true);
      expect(Number.isFinite(result.displacement[node.id].uy)).toBe(true);
      expect(result.displacement[node.id].ux).toBeCloseTo(affine(node.x, node.y).ux, 9);
      expect(result.displacement[node.id].uy).toBeCloseTo(affine(node.x, node.y).uy, 9);
    }
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
    expect(result.freeDofResidual).toBeLessThan(1e-3);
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
