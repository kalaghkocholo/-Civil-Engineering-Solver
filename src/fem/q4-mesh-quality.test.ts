import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { assessQ4MeshQuality } from "./q4-mesh-quality";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
    { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "m", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" }],
  loads: [], supports: []
};

describe("Q4 mesh quality diagnostics", () => {
  it("reports unit scaled Jacobian and right angles for a rectangle", () => {
    const quality = assessQ4MeshQuality(model);
    expect(quality.elementCount).toBe(1);
    expect(quality.elements[0].area).toBeCloseTo(2, 12);
    expect(quality.minimumScaledJacobian).toBeCloseTo(1, 12);
    expect(quality.minimumAngleDegrees).toBeCloseTo(90, 10);
    expect(quality.maximumAspectRatio).toBeCloseTo(2, 12);
    expect(quality.poorElementCount).toBe(0);
  });

  it("flags distorted geometry and rejects inverted or invalid connectivity", () => {
    const distorted = {
      ...model,
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 4, y: 0 },
        { id: "C", x: 4.2, y: 0.2 }, { id: "D", x: 0, y: 1 }
      ]
    };
    expect(assessQ4MeshQuality(distorted).poorElementCount).toBe(1);
    expect(() => assessQ4MeshQuality({
      ...model, elements: [{ ...model.elements[0], nodes: ["A", "D", "C", "B"] }]
    })).toThrow(/invalid Jacobian/);
    expect(() => assessQ4MeshQuality({
      ...model, elements: [{ ...model.elements[0], nodes: ["A", "B", "C", "missing"] }]
    })).toThrow(/missing node/);
  });
});
