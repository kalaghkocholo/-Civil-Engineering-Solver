import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel } from "../domain/model";
import { assessCSTMeshQuality } from "./mesh-quality";

const model: PlaneStressCSTModel = {
  nodes: [
    { id: "A", x: 0, y: 0 },
    { id: "B", x: 1, y: 0 },
    { id: "C", x: 0.5, y: Math.sqrt(3) / 2 }
  ],
  materials: [{ id: "mat", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "mat" }],
  loads: [], supports: []
};

describe("CST mesh quality assessment", () => {
  it("reports normalized quality 1 and 60-degree angles for an equilateral triangle", () => {
    const report = assessCSTMeshQuality(model);
    expect(report.elementCount).toBe(1);
    expect(report.minimumQuality).toBeCloseTo(1, 12);
    expect(report.averageQuality).toBeCloseTo(1, 12);
    expect(report.minimumAngleDegrees).toBeCloseTo(60, 10);
    expect(report.poorElementCount).toBe(0);
  });

  it("is orientation-independent and identifies poor sliver triangles", () => {
    const reversed = { ...model, elements: [{ ...model.elements[0], nodes: ["A", "C", "B"] as [string, string, string] }] };
    expect(assessCSTMeshQuality(reversed).minimumQuality).toBeCloseTo(1, 12);
    const sliver: PlaneStressCSTModel = {
      ...model,
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0.001, y: 0.001 }]
    };
    const report = assessCSTMeshQuality(sliver);
    expect(report.poorElementCount).toBe(1);
    expect(report.minimumAngleDegrees).toBeLessThan(15);
  });

  it("keeps normalized quality metrics stable for very large finite geometry", () => {
    const scale = 1e150;
    const large: PlaneStressCSTModel = {
      ...model,
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: scale, y: 0 },
        { id: "C", x: scale / 2, y: Math.sqrt(3) * scale / 2 }
      ]
    };
    const report = assessCSTMeshQuality(large);
    expect(report.minimumQuality).toBeCloseTo(1, 12);
    expect(report.minimumAngleDegrees).toBeCloseTo(60, 10);
    expect(Number.isFinite(report.maximumAspectRatio)).toBe(true);
    expect(report.elements[0].area).toBeGreaterThan(0);
  });

  it("rejects missing nodes and degenerate triangles", () => {
    expect(() => assessCSTMeshQuality({
      ...model, elements: [{ ...model.elements[0], nodes: ["A", "B", "missing"] }]
    })).toThrow(/missing node/);
    expect(() => assessCSTMeshQuality({
      ...model, nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 1 }, { id: "C", x: 2, y: 2 }]
    })).toThrow(/zero or invalid area/);
  });
});
