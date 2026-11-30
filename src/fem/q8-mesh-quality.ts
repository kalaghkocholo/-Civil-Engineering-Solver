import type { Node2D, Q8Model2D } from "../domain/model";
import { evaluateElementGeometryMapping2D } from "./element-mapping";
import { q8ShapeFunctionDerivatives, q8ShapeFunctions } from "./q8-element";

export type Q8ElementQuality = {
  elementId: string;
  minimumDeterminant: number;
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poor: boolean;
};

export type Q8MeshQualityReport = {
  elementCount: number;
  minimumDeterminant: number;
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poorElementCount: number;
  samplingGrid: 5;
  diagnosticThresholds: {
    minimumScaledJacobian: number;
    maximumJacobianCondition: number;
  };
  elements: Q8ElementQuality[];
};

const SAMPLE_COORDINATES = [-1, -0.5, 0, 0.5, 1] as const;
const MIN_SCALED_JACOBIAN = 0.2;
const MAX_JACOBIAN_CONDITION = 10;

/**
 * Assess Q8 isoparametric geometry distortion at a 5x5 parent-space grid.
 * Thresholds are conservative diagnostics for review, not code/standard
 * acceptance limits and not a proof that det(J) stays positive everywhere.
 */
export function assessQ8MeshQuality(
  model: Pick<Q8Model2D, "nodes" | "elements">
): Q8MeshQualityReport {
  if (!model.nodes.length || !model.elements.length) {
    throw new Error("Q8 mesh quality assessment requires nodes and elements.");
  }
  const nodeMap = new Map<string, Node2D>();
  for (const node of model.nodes) {
    if (!node.id.trim() || nodeMap.has(node.id)) {
      throw new Error("Q8 mesh quality assessment requires unique non-empty node IDs.");
    }
    if (![node.x, node.y].every(Number.isFinite)) {
      throw new Error(`Q8 mesh node ${node.id} has non-finite coordinates.`);
    }
    nodeMap.set(node.id, node);
  }

  const elementIds = new Set<string>();
  const elements = model.elements.map(element => {
    if (!element.id.trim() || elementIds.has(element.id)) {
      throw new Error("Q8 mesh quality assessment requires unique non-empty element IDs.");
    }
    elementIds.add(element.id);
    if (element.nodes.length !== 8 || new Set(element.nodes).size !== 8) {
      throw new Error(`Q8 element ${element.id} must reference eight distinct nodes.`);
    }
    const nodes = element.nodes.map(id => {
      const node = nodeMap.get(id);
      if (!node) throw new Error(`Q8 element ${element.id} references missing node ${id}.`);
      return node;
    });

    let minimumDeterminant = Number.POSITIVE_INFINITY;
    let minimumScaledJacobian = Number.POSITIVE_INFINITY;
    let maximumJacobianCondition = 0;
    for (const xi of SAMPLE_COORDINATES) for (const eta of SAMPLE_COORDINATES) {
      const derivatives = q8ShapeFunctionDerivatives(xi, eta);
      const mapping = evaluateElementGeometryMapping2D(nodes, {
        values: q8ShapeFunctions(xi, eta),
        dXi: derivatives.dXi,
        dEta: derivatives.dEta
      });
      const { j00, j01, j10, j11, determinant } = mapping.jacobian;
      const scale = Math.max(Math.abs(j00), Math.abs(j01), Math.abs(j10), Math.abs(j11));
      if (!(scale > 0) || !Number.isFinite(scale)) {
        throw new Error(`Q8 element ${element.id} has a degenerate geometry Jacobian.`);
      }
      const a = j00 / scale, b = j01 / scale, c = j10 / scale, d = j11 / scale;
      const normalizedDeterminant = a * d - b * c;
      const xiNorm = Math.hypot(a, c);
      const etaNorm = Math.hypot(b, d);
      const scaledJacobian = normalizedDeterminant / (xiNorm * etaNorm);
      const frobeniusSquared = a * a + b * b + c * c + d * d;
      const discriminant = Math.sqrt(Math.max(0, frobeniusSquared ** 2 - 4 * normalizedDeterminant ** 2));
      const sigmaMax = Math.sqrt(0.5 * (frobeniusSquared + discriminant));
      const sigmaMin = Math.abs(normalizedDeterminant) / sigmaMax;
      const condition = sigmaMax / sigmaMin;
      if (![determinant, scaledJacobian, condition].every(Number.isFinite)
        || !(scaledJacobian > 0) || !(condition >= 1)) {
        throw new Error(`Q8 element ${element.id} has invalid geometry quality at (xi=${xi}, eta=${eta}).`);
      }
      minimumDeterminant = Math.min(minimumDeterminant, determinant);
      minimumScaledJacobian = Math.min(minimumScaledJacobian, scaledJacobian);
      maximumJacobianCondition = Math.max(maximumJacobianCondition, condition);
    }
    const poor = minimumScaledJacobian < MIN_SCALED_JACOBIAN
      || maximumJacobianCondition > MAX_JACOBIAN_CONDITION;
    return { elementId: element.id, minimumDeterminant, minimumScaledJacobian, maximumJacobianCondition, poor };
  });

  return {
    elementCount: elements.length,
    minimumDeterminant: Math.min(...elements.map(element => element.minimumDeterminant)),
    minimumScaledJacobian: Math.min(...elements.map(element => element.minimumScaledJacobian)),
    maximumJacobianCondition: Math.max(...elements.map(element => element.maximumJacobianCondition)),
    poorElementCount: elements.filter(element => element.poor).length,
    samplingGrid: 5,
    diagnosticThresholds: {
      minimumScaledJacobian: MIN_SCALED_JACOBIAN,
      maximumJacobianCondition: MAX_JACOBIAN_CONDITION
    },
    elements
  };
}
