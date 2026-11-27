import { describe, expect, it } from "vitest";
import { assessCSTMeshQuality } from "./mesh-quality";
import { generateStructuredCSTRectangle } from "./mesh-generator";

describe("structured rectangular CST mesh generator", () => {
  it("generates the expected node/element counts and preserves total domain area", () => {
    const mesh = generateStructuredCSTRectangle({
      width: 4, height: 2, divisionsX: 8, divisionsY: 4, materialId: "steel"
    });
    expect(mesh.nodes).toHaveLength(45);
    expect(mesh.elements).toHaveLength(64);
    const area = mesh.elements.reduce((sum, element) => {
      const points = element.nodes.map(id => mesh.nodes.find(node => node.id === id)!);
      return sum + Math.abs(
        (points[1].x - points[0].x) * (points[2].y - points[0].y)
        - (points[1].y - points[0].y) * (points[2].x - points[0].x)
      ) / 2;
    }, 0);
    expect(area).toBeCloseTo(8, 12);
    const quality = assessCSTMeshQuality({
      nodes: mesh.nodes, elements: mesh.elements,
      materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.1 }],
      loads: [], supports: []
    });
    expect(quality.poorElementCount).toBe(0);
    expect(quality.minimumQuality).toBeGreaterThan(0.8);
  });

  it("alternates cell diagonals while keeping all elements counter-clockwise", () => {
    const mesh = generateStructuredCSTRectangle({
      width: 2, height: 1, divisionsX: 2, divisionsY: 1, materialId: "m"
    });
    const diagonals = [0, 1].map(cellIndex => {
      const first = mesh.elements[cellIndex * 2];
      const second = mesh.elements[cellIndex * 2 + 1];
      return first.nodes.filter(id => second.nodes.includes(id)).sort().join("|");
    });
    expect(diagonals).toEqual(["N1|N5", "N3|N5"]);
    for (const element of mesh.elements) {
      const points = element.nodes.map(id => mesh.nodes.find(node => node.id === id)!);
      const twiceArea = (points[1].x - points[0].x) * (points[2].y - points[0].y)
        - (points[1].y - points[0].y) * (points[2].x - points[0].x);
      expect(twiceArea).toBeGreaterThan(0);
    }
  });

  it("keeps coordinates finite at extreme scales and rejects collapsed spacing", () => {
    const large = generateStructuredCSTRectangle({
      width: Number.MAX_VALUE, height: 1, divisionsX: 2, divisionsY: 1, materialId: "steel"
    });
    expect(large.nodes.every(node => Number.isFinite(node.x) && Number.isFinite(node.y))).toBe(true);
    expect(() => generateStructuredCSTRectangle({
      width: 1e-320, height: 1, divisionsX: 1000, divisionsY: 1, materialId: "steel"
    })).toThrow(/too small or large/);
  });

  it("rejects invalid dimensions, divisions, material IDs and oversized meshes", () => {
    expect(() => generateStructuredCSTRectangle({ width: 0, height: 1, divisionsX: 1, divisionsY: 1, materialId: "m" })).toThrow(/positive/);
    expect(() => generateStructuredCSTRectangle({ width: 1, height: 1, divisionsX: 1.5, divisionsY: 1, materialId: "m" })).toThrow(/integers/);
    expect(() => generateStructuredCSTRectangle({ width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: " " })).toThrow(/material/);
    expect(() => generateStructuredCSTRectangle({ width: 1, height: 1, divisionsX: 100, divisionsY: 100, materialId: "m" })).toThrow(/node limit/);
  });
});
