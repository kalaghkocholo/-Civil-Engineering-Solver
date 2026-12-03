import { describe, expect, it } from "vitest";
import { generateStructuredCSTRectangle, generateStructuredQ4Rectangle, createStructuredQ4Model, generateStructuredQ8Rectangle, createStructuredQ8Model } from "./mesh-generator";
import { assessCSTMeshQuality } from "./mesh-quality";

describe("structured rectangular CST mesh generator", () => {
  it("creates a complete positive-area alternating-diagonal mesh", () => {
    const mesh = generateStructuredCSTRectangle({
      width: 4, height: 2, divisionsX: 2, divisionsY: 1, materialId: "steel"
    });
    expect(mesh.nodes).toHaveLength(6);
    expect(mesh.elements).toHaveLength(4);
    const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));
    const areas = mesh.elements.map(element => {
      const [a, b, c] = element.nodes.map(id => nodeById.get(id)!);
      return ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    });
    expect(areas.every(area => area > 0)).toBe(true);
    expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(8, 12);
    const diagonals = [0, 1].map(cell => {
      const a = mesh.elements[cell * 2], b = mesh.elements[cell * 2 + 1];
      return a.nodes.filter(id => b.nodes.includes(id)).sort().join("|");
    });
    expect(diagonals).toEqual(["N1|N5", "N3|N5"]);
    const quality = assessCSTMeshQuality({
      nodes: mesh.nodes, elements: mesh.elements,
      materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.1 }],
      loads: [], supports: []
    });
    expect(quality.poorElementCount).toBe(0);
  });

  it("rejects invalid dimensions, divisions, material IDs and oversized meshes", () => {
    expect(() => generateStructuredCSTRectangle({ width: 0, height: 1, divisionsX: 1, divisionsY: 1, materialId: "m" })).toThrow(/positive/);
    expect(() => generateStructuredCSTRectangle({ width: 1, height: 1, divisionsX: 1.5, divisionsY: 1, materialId: "m" })).toThrow(/integers/);
    expect(() => generateStructuredCSTRectangle({ width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: " ", })).toThrow(/material/);
    expect(() => generateStructuredCSTRectangle({ width: 1, height: 1, divisionsX: 100, divisionsY: 100, materialId: "m" })).toThrow(/node limit/);
  });

  it("rejects collapsed spacing and guards floating-point overflow", () => {
    expect(() => generateStructuredCSTRectangle({ width: Number.MIN_VALUE, height: 1, divisionsX: 2, divisionsY: 1, materialId: "m" })).toThrow(/too small or large/);
    const mesh = generateStructuredCSTRectangle({ width: Number.MAX_VALUE, height: 1, divisionsX: 2, divisionsY: 1, materialId: "m" });
    expect(mesh.nodes.every(node => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true);
  });
});


describe("structured rectangular Q4 mesh generator", () => {
  it("creates conforming counter-clockwise Q4 cells with exact domain area", () => {
    const mesh = generateStructuredQ4Rectangle({ width: 4, height: 2, divisionsX: 2, divisionsY: 1, materialId: "steel" });
    expect(mesh.nodes).toHaveLength(6);
    expect(mesh.elements).toHaveLength(2);
    const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));
    const areas = mesh.elements.map(element => {
      const points = element.nodes.map(id => nodeById.get(id)!);
      return points.reduce((sum, p, i) => {
        const next = points[(i + 1) % 4];
        return sum + p.x * next.y - next.x * p.y;
      }, 0) / 2;
    });
    expect(areas.every(area => area > 0)).toBe(true);
    expect(areas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(8, 12);
    expect(mesh.elements[0].nodes).toEqual(["N1", "N2", "N5", "N4"]);
    const model = createStructuredQ4Model(
      { width: 4, height: 2, divisionsX: 2, divisionsY: 1, materialId: "steel" },
      [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.1 }]
    );
    expect(model.elements).toHaveLength(2);
    expect(model.supports).toEqual([]);
    expect(model).not.toHaveProperty("width");
    expect(model).not.toHaveProperty("height");
    expect(model).not.toHaveProperty("divisionsX");
    expect(model).not.toHaveProperty("divisionsY");
  });

  it("rejects invalid Q4 dimensions, subdivisions and material references", () => {
    expect(() => generateStructuredQ4Rectangle({ width: 0, height: 1, divisionsX: 1, divisionsY: 1, materialId: "m" })).toThrow(/positive/);
    expect(() => generateStructuredQ4Rectangle({ width: 1, height: 1, divisionsX: 1.2, divisionsY: 1, materialId: "m" })).toThrow(/integers/);
    expect(() => generateStructuredQ4Rectangle({ width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: " " })).toThrow(/material/);
    expect(() => generateStructuredQ4Rectangle({ width: 1, height: 1, divisionsX: 100, divisionsY: 100, materialId: "m" })).toThrow(/node limit/);
    expect(() => createStructuredQ4Model(
      { width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: "missing" }, []
    )).toThrow(/does not exist/);
  });
});


describe("structured rectangular Q8 mesh generator", () => {
  it("creates CCW Q8 cells with globally shared corner and midside nodes", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 4, height: 2, divisionsX: 2, divisionsY: 1, materialId: "steel"
    });
    expect(mesh.nodes).toHaveLength(13);
    expect(mesh.elements).toHaveLength(2);
    expect(mesh.elements[0].nodes).toHaveLength(8);
    const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));
    const first = mesh.elements[0].nodes.map(id => nodeById.get(id)!);
    const [a, b, , d] = first;
    const twiceArea = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
    expect(twiceArea).toBeGreaterThan(0);
    expect(mesh.elements[0].nodes[5]).toBe(mesh.elements[1].nodes[7]);
    expect(mesh.elements[0].nodes[1]).toBe(mesh.elements[1].nodes[0]);
    expect(mesh.elements[0].nodes[2]).toBe(mesh.elements[1].nodes[3]);
    const model = createStructuredQ8Model(
      { width: 4, height: 2, divisionsX: 2, divisionsY: 1, materialId: "steel" },
      [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.1 }]
    );
    expect(model.elements).toHaveLength(2);
    expect(model.edgeTractions).toEqual([]);
    expect(model.edgePressures).toEqual([]);
  });

  it("rejects invalid Q8 dimensions, subdivisions, materials and node budgets", () => {
    expect(() => generateStructuredQ8Rectangle({ width: 0, height: 1, divisionsX: 1, divisionsY: 1, materialId: "m" })).toThrow(/positive/);
    expect(() => generateStructuredQ8Rectangle({ width: 1, height: 1, divisionsX: 1, divisionsY: 1.5, materialId: "m" })).toThrow(/integers/);
    expect(() => generateStructuredQ8Rectangle({ width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: " " })).toThrow(/material/);
    expect(() => generateStructuredQ8Rectangle({ width: 1, height: 1, divisionsX: 41, divisionsY: 41, materialId: "m" })).toThrow(/node limit/);
    expect(() => createStructuredQ8Model(
      { width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: "missing" }, []
    )).toThrow(/does not exist/);
  });
});
