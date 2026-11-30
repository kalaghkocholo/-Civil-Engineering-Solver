import { describe, expect, it } from "vitest";
import { generateStructuredQ8Rectangle } from "./mesh-generator";
import { assessQ8MeshQuality } from "./q8-mesh-quality";

describe("Q8 isoparametric mesh quality diagnostics", () => {
  it("reports positive Jacobians and near-ideal mapping quality for a regular rectangular mesh", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 4, height: 2, divisionsX: 2, divisionsY: 1, materialId: "steel"
    });
    const report = assessQ8MeshQuality(mesh);
    expect(report.elementCount).toBe(2);
    expect(report.jacobianStatus).toBe("valid");
    expect(report.invalidElementCount).toBe(0);
    expect(report.uncertainElementCount).toBe(0);
    expect(report.determinantDistribution.minimum).toBeGreaterThan(0);
    expect(report.samplingGrid).toBe(5);
    expect(report.minimumDeterminant).toBeGreaterThan(0);
    expect(report.minimumScaledJacobian).toBeCloseTo(1, 12);
    expect(report.maximumJacobianCondition).toBeCloseTo(1, 12);
    expect(report.poorElementCount).toBe(0);
    expect(report.elements.every(element => !element.poor)).toBe(true);
  });

  it("flags a valid but highly stretched Q8 mapping as a diagnostic poor element", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 1000, height: 1, divisionsX: 1, divisionsY: 1, materialId: "steel"
    });
    const report = assessQ8MeshQuality(mesh);
    expect(report.minimumDeterminant).toBeGreaterThan(0);
    expect(report.minimumScaledJacobian).toBeCloseTo(1, 12);
    expect(report.maximumJacobianCondition).toBeGreaterThan(10);
    expect(report.poorElementCount).toBe(1);
    expect(report.diagnosticThresholds.maximumJacobianCondition).toBe(10);
    expect(report.jacobianStatus).toBe("valid");
  });

  it("rejects folded or degenerate Q8 geometry instead of reporting misleading quality", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: "steel"
    });
    const nodes = mesh.nodes.map(node => node.id === "Q8N_1_0" ? { ...node, y: 2 } : node);
    const report = assessQ8MeshQuality({ nodes, elements: mesh.elements });
    expect(report.jacobianStatus).toBe("invalid");
    expect(report.invalidElementCount).toBe(1);
  });

  it("rejects missing nodes and duplicate element identifiers", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: "steel"
    });
    expect(() => assessQ8MeshQuality({
      nodes: mesh.nodes.filter(node => node.id !== "Q8N_1_0"),
      elements: mesh.elements
    })).toThrow(/missing node/);
    expect(() => assessQ8MeshQuality({
      nodes: mesh.nodes,
      elements: [mesh.elements[0], { ...mesh.elements[0] }]
    })).toThrow(/unique/);
  });
});

