import { describe, expect, it } from "vitest";
import { createPolygonCSTModel, generatePolygonCSTMesh } from "./polygon-mesh-generator";
import { assessCSTMeshQuality } from "./mesh-quality";
import { solvePlaneStressCST } from "./plane-stress-cst";

const lShape = [
  { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1 },
  { x: 1, y: 1 }, { x: 1, y: 3 }, { x: 0, y: 3 }
];

function meshArea(mesh: ReturnType<typeof generatePolygonCSTMesh>): number {
  const nodes = new Map(mesh.nodes.map(node => [node.id, node]));
  return mesh.elements.reduce((sum, element) => {
    const [a, b, c] = element.nodes.map(id => nodes.get(id)!);
    return sum + Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2;
  }, 0);
}

describe("simple polygon CST mesher", () => {
  it("triangulates a concave L-shaped polygon and preserves its area", () => {
    const mesh = generatePolygonCSTMesh({ vertices: lShape, materialId: "steel" });
    expect(mesh.nodes).toHaveLength(6);
    expect(mesh.elements).toHaveLength(4);
    expect(mesh.area).toBeCloseTo(6, 12);
    expect(meshArea(mesh)).toBeCloseTo(mesh.area, 12);
    expect(mesh.boundaryNodeIds).toHaveLength(6);
    const quality = assessCSTMeshQuality({
      nodes: mesh.nodes, elements: mesh.elements, materials: [], loads: [], supports: []
    });
    expect(quality.elementCount).toBe(4);
    expect(quality.elements.every(element => element.area > 0 && element.quality > 0)).toBe(true);
  });

  it("normalizes clockwise input without changing the triangulated domain", () => {
    const mesh = generatePolygonCSTMesh({ vertices: [...lShape].reverse(), materialId: "steel" });
    expect(mesh.area).toBeCloseTo(6, 12);
    expect(meshArea(mesh)).toBeCloseTo(6, 12);
    const nodes = new Map(mesh.nodes.map(node => [node.id, node]));
    for (const element of mesh.elements) {
      const [a,b,c] = element.nodes.map(id => nodes.get(id)!);
      expect((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)).toBeGreaterThan(0);
    }
  });

  it("performs conforming uniform refinement with shared edge midpoints", () => {
    const coarse = generatePolygonCSTMesh({ vertices: lShape, materialId: "steel" });
    const refined = generatePolygonCSTMesh({ vertices: lShape, materialId: "steel", refinementLevels: 2 });
    expect(refined.elements).toHaveLength(coarse.elements.length * 16);
    expect(refined.area).toBeCloseTo(coarse.area, 12);
    expect(meshArea(refined)).toBeCloseTo(refined.area, 12);
    expect(new Set(refined.nodes.map(node => node.id)).size).toBe(refined.nodes.length);
    expect(refined.boundaryNodeIds).toHaveLength(24);
  });

  it("creates a solver-ready CST model while retaining material properties", () => {
    const materials = [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 }];
    const model = createPolygonCSTModel({ vertices: lShape, materialId: "steel", refinementLevels: 1 }, materials);
    expect(model.materials).toEqual(materials);
    expect(model.elements).toHaveLength(16);
    expect(model.loads).toEqual([]);
    expect(model.supports).toEqual([]);
  });

  it("passes an affine elasticity patch on a refined concave polygon mesh", () => {
    const mesh = generatePolygonCSTMesh({ vertices: lShape, materialId: "steel", refinementLevels: 1 });
    const material = { id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 };
    const ex = 1e-4, ey = -2e-4, gamma = 3e-4;
    const affine = (x: number, y: number) => ({
      ux: ex * x + gamma * y / 2,
      uy: ey * y + gamma * x / 2
    });
    const model = {
      nodes: mesh.nodes,
      elements: mesh.elements,
      materials: [material],
      loads: [],
      supports: mesh.boundaryNodeIds.map(id => {
        const node = mesh.nodes.find(item => item.id === id)!;
        return { node: id, ...affine(node.x, node.y) };
      })
    };
    const result = solvePlaneStressCST(model);
    for (const node of mesh.nodes) {
      expect(result.displacement[node.id].ux).toBeCloseTo(affine(node.x, node.y).ux, 9);
      expect(result.displacement[node.id].uy).toBeCloseTo(affine(node.x, node.y).uy, 9);
    }
    const expectedSx = material.E / (1 - material.nu ** 2) * (ex + material.nu * ey);
    const expectedSy = material.E / (1 - material.nu ** 2) * (ey + material.nu * ex);
    const expectedTxy = material.E / (2 * (1 + material.nu)) * gamma;
    for (const element of Object.values(result.elements)) {
      expect(element.stress.sx).toBeCloseTo(expectedSx, 2);
      expect(element.stress.sy).toBeCloseTo(expectedSy, 2);
      expect(element.stress.txy).toBeCloseTo(expectedTxy, 2);
    }
    expect(result.forceBalance.resultant).toBeLessThan(1e-3);
  });

  it("rejects self-intersections, repeated vertices, degenerate profiles and invalid refinements", () => {
    expect(() => generatePolygonCSTMesh({
      vertices: [{x:0,y:0},{x:2,y:2},{x:0,y:2},{x:2,y:0}], materialId: "m"
    })).toThrow(/self-intersects/);
    const consecutiveDuplicate = generatePolygonCSTMesh({
      vertices: [{x:0,y:0},{x:2,y:0},{x:2,y:0},{x:0,y:2}], materialId: "m"
    });
    expect(consecutiveDuplicate.area).toBeCloseTo(2, 12);
    expect(() => generatePolygonCSTMesh({
      vertices: [{x:0,y:0},{x:2,y:0},{x:2,y:2},{x:0,y:2},{x:2,y:0}], materialId: "m"
    })).toThrow(/self-intersects/);
    expect(() => generatePolygonCSTMesh({
      vertices: [{x:0,y:0},{x:1,y:0},{x:2,y:0}], materialId: "m"
    })).toThrow(/collinear|area/);
    expect(() => generatePolygonCSTMesh({ vertices: lShape, materialId: "m", refinementLevels: 6 }))
      .toThrow(/from 0 to 5/);
  });

  it("rejects invalid material properties when creating a model", () => {
    expect(() => createPolygonCSTModel(
      { vertices: lShape, materialId: "steel" },
      [{ id: "steel", E: 0, nu: 0.3, thickness: 0.01 }]
    )).toThrow(/invalid elastic properties/);
  });
});
