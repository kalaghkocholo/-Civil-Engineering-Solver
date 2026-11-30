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
    expect(report.sampledDeterminantDistribution.minimum).toBeGreaterThan(0);
    expect(report.samplingGrid).toBe(5);
    expect(report.certification.method).toBe("bernstein-subdivision");
    expect(report.certification.arithmetic).toBe("outward-rounded IEEE-754 interval arithmetic");
    expect(report.certification.maxBoxesPerElement).toBe(1024);
    expect(report.minimumSampledDeterminant).toBeGreaterThan(0);
    expect(report.minimumScaledJacobian).toBeCloseTo(1, 12);
    expect(report.maximumJacobianCondition).toBeCloseTo(1, 12);
    expect(report.poorElementCount).toBe(0);
    expect(report.elements.every(element => !element.poor)).toBe(true);
  });

  it("certifies a skew affine Q8 map with the exact constant Jacobian determinant", () => {
    const natural = [
      [-1, -1], [1, -1], [1, 1], [-1, 1],
      [0, -1], [1, 0], [0, 1], [-1, 0]
    ];
    const nodes = natural.map(([xi, eta], index) => ({
      id: `a${index + 1}`,
      x: 2 * xi + 0.5 * eta + 10,
      y: 0.25 * xi + 3 * eta - 4
    }));
    const elements = [{
      id: "skew-affine",
      nodes: nodes.map(node => node.id) as [string, string, string, string, string, string, string, string],
      material: "steel"
    }];
    const report = assessQ8MeshQuality({ nodes, elements });
    expect(report.jacobianStatus).toBe("valid");
    expect(report.minimumSampledDeterminant).toBeCloseTo(5.875, 12);
  });

  it("flags a valid but highly stretched Q8 mapping as a diagnostic poor element", () => {
    const mesh = generateStructuredQ8Rectangle({
      width: 1000, height: 1, divisionsX: 1, divisionsY: 1, materialId: "steel"
    });
    const report = assessQ8MeshQuality(mesh);
    expect(report.minimumSampledDeterminant).toBeGreaterThan(0);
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

  it("catches a folded Q8 mapping whose determinant is positive at every 5x5 sample", () => {
    const coordinates = [
      [-1, -1], [1, -1], [1, 1], [-1, 1],
      [-1.00180284120026, 0.06394972880611682],
      [1.1783338169826338, 0.057672538006021457],
      [-0.15698869528768178, 1.4413676585386623],
      [-1.474328537506067, -0.6634113632544283]
    ];
    const nodes = coordinates.map(([x, y], index) => ({ id: `n${index + 1}`, x, y }));
    const elements = [{
      id: "folded-between-samples",
      nodes: nodes.map(node => node.id) as [string, string, string, string, string, string, string, string],
      material: "steel"
    }];
    const sampled = assessQ8MeshQuality({ nodes, elements }, { maxCertificationDepth: 0, maxCertificationBoxes: 1 });
    expect(sampled.elements[0].minimumSampledDeterminant).toBeGreaterThan(0);
    expect(sampled.elements[0].certificationBoxes).toBe(1);
    expect(sampled.jacobianStatus).toBe("uncertain");
    const certified = assessQ8MeshQuality({ nodes, elements });
    expect(certified.jacobianStatus).toBe("invalid");
    expect(certified.invalidElementCount).toBe(1);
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

