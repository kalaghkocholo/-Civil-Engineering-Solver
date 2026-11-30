import { describe, expect, it } from "vitest";
import {
  evaluateElementGeometryMapping2D,
  transformFieldShapeDerivatives2D
} from "./element-mapping";
import { q8ShapeFunctionDerivatives, q8ShapeFunctions } from "./q8-element";

describe("independent geometry and field mapping", () => {
  it("maps a bilinear quadrilateral to its physical coordinates", () => {
    const nodes = [
      { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }
    ];
    const shape = {
      values: [0.25, 0.25, 0.25, 0.25],
      dXi: [-0.25, 0.25, 0.25, -0.25],
      dEta: [-0.25, -0.25, 0.25, 0.25]
    };
    const mapping = evaluateElementGeometryMapping2D(nodes, shape);
    expect(mapping.physicalPoint.x).toBeCloseTo(1, 13);
    expect(mapping.physicalPoint.y).toBeCloseTo(0.5, 13);
    expect(mapping.jacobian.determinant).toBeCloseTo(0.5, 13);
  });

  it("keeps Q8 curved geometry derivatives separate from a four-node field space", () => {
    const nodes = [
      { x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 },
      { x: 0.05, y: -1.12 }, { x: 1.18, y: 0.08 }, { x: -0.03, y: 1.16 }, { x: -1.09, y: -0.04 }
    ];
    const xi = 0.23, eta = -0.31;
    const q8 = q8ShapeFunctionDerivatives(xi, eta);
    const mapping = evaluateElementGeometryMapping2D(nodes, {
      values: q8ShapeFunctions(xi, eta),
      dXi: q8.dXi,
      dEta: q8.dEta
    });
    const q4Field = transformFieldShapeDerivatives2D(
      [-0.25 * (1 - eta), 0.25 * (1 - eta), 0.25 * (1 + eta), -0.25 * (1 + eta)],
      [-0.25 * (1 - xi), -0.25 * (1 + xi), 0.25 * (1 + xi), 0.25 * (1 - xi)],
      mapping.jacobian
    );
    expect(q4Field.dX).toHaveLength(4);
    expect(q4Field.dY).toHaveLength(4);
    expect([...q4Field.dX, ...q4Field.dY].every(Number.isFinite)).toBe(true);
    // This checks the mapping contract only; it does NOT certify Q8-geometry/Q4-field patch consistency.
  });

  it("rejects inverted mappings and mismatched interpolation dimensions", () => {
    expect(() => evaluateElementGeometryMapping2D(
      [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 0 }],
      { values: [0.25, 0.25, 0.25, 0.25], dXi: [-1, 1, 1, -1], dEta: [-1, -1, 1, 1] }
    )).toThrow(/Jacobian/);
    expect(() => evaluateElementGeometryMapping2D(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }],
      { values: [1, 0], dXi: [1, -1], dEta: [1, -1] }
    )).toThrow(/dimensions/);
  });
});
