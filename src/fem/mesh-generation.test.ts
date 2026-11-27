import { describe, expect, it } from "vitest";
import { assessCSTMeshQuality } from "./mesh-quality";
import { generateStructuredRectangleCST } from "./mesh-generation";

const materials = [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }];

describe("structured rectangular CST mesh generator", () => {
  it("creates two counter-clockwise triangles per rectangle cell", () => {
    const model = generateStructuredRectangleCST({
      width: 4, height: 2, divisionsX: 2, divisionsY: 1, materials
    });
    expect(model.nodes).toHaveLength(6);
    expect(model.elements).toHaveLength(4);
    expect(model.elements.every(element => element.material === "steel")).toBe(true);
    const cellDiagonals = [0, 1].map(cellIndex => {
      const first = model.elements[cellIndex * 2];
      const second = model.elements[cellIndex * 2 + 1];
      return first.nodes.filter(id => second.nodes.includes(id)).sort().join("|");
    });
    expect(cellDiagonals).toEqual(["N1|N5", "N3|N5"]);
    const nodes = new Map(model.nodes.map(node => [node.id, node]));
    const signedAreas = model.elements.map(element => {
      const [a, b, c] = element.nodes.map(id => nodes.get(id)!);
      return ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    });
    expect(signedAreas.every(area => area > 0)).toBe(true);
    expect(signedAreas.reduce((sum, area) => sum + area, 0)).toBeCloseTo(8, 12);
    expect(assessCSTMeshQuality(model).poorElementCount).toBe(0);
  });

  it("keeps generated coordinates finite at extreme scales and rejects collapsed spacing", () => {
    const large = generateStructuredRectangleCST({
      width: Number.MAX_VALUE, height: 1, divisionsX: 2, divisionsY: 1, materials
    });
    expect(large.nodes.every(node => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true);
    expect(() => generateStructuredRectangleCST({
      width: 1e-320, height: 1, divisionsX: 1000, divisionsY: 1, materials
    })).toThrow(/too small or large/);
  });

  it("returns a ready-to-edit model with empty analysis conditions", () => {
    const model = generateStructuredRectangleCST({
      width: 1, height: 1, divisionsX: 1, divisionsY: 1, materials
    });
    expect(model.loads).toEqual([]);
    expect(model.supports).toEqual([]);
    expect(model.edgeTractions).toEqual([]);
    expect(model.bodyForces).toEqual([]);
  });

  it("rejects invalid dimensions, subdivisions, materials and excessive meshes", () => {
    expect(() => generateStructuredRectangleCST({
      width: 0, height: 1, divisionsX: 1, divisionsY: 1, materials
    })).toThrow(/positive lengths/);
    expect(() => generateStructuredRectangleCST({
      width: 1, height: 1, divisionsX: 1.5, divisionsY: 1, materials
    })).toThrow(/positive integers/);
    expect(() => generateStructuredRectangleCST({
      width: 1, height: 1, divisionsX: 1, divisionsY: 1, materials: []
    })).toThrow(/at least one material/);
    expect(() => generateStructuredRectangleCST({
      width: 1, height: 1, divisionsX: 100, divisionsY: 100, materials
    })).toThrow(/generator limit/);
  });
});
