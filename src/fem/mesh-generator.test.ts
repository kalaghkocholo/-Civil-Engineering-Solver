import { describe, expect, it } from "vitest";
import { generateStructuredCSTRectangle } from "./mesh-generator";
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
