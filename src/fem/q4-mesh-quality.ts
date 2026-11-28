import type { Node2D } from "../domain/model";

export type Q4ElementQuality = {
  elementId: string;
  area: number;
  minJacobian: number;
  maxJacobian: number;
  minScaledJacobian: number;
  maxAspectRatio: number;
  maxSkewness: number;
  minimumAngleDegrees: number;
  warnings: string[];
};

export type Q4MeshQuality = {
  elementCount: number;
  warningCount: number;
  warningElementIds: string[];
  minScaledJacobian: number;
  maxAspectRatio: number;
  maxSkewness: number;
  minimumAngleDegrees: number;
  elements: Q4ElementQuality[];
};

export type Q4QualityLimits = {
  minScaledJacobian: number;
  maxAspectRatio: number;
  maxSkewness: number;
};

export const DEFAULT_Q4_QUALITY_LIMITS: Q4QualityLimits = {
  minScaledJacobian: 0.1,
  maxAspectRatio: 10,
  maxSkewness: 0.9
};

/**
 * Geometric screening only: positive Jacobians are mandatory; shape thresholds
 * produce warnings, not rejection. Metrics are evaluated at all four parent
 * corners so bilinear-map distortion between Gauss points is not overlooked.
 */
export function evaluateQ4ElementQuality(
  elementId: string,
  nodes: [Node2D, Node2D, Node2D, Node2D],
  limits: Q4QualityLimits = DEFAULT_Q4_QUALITY_LIMITS
): Q4ElementQuality {
  if (![limits.minScaledJacobian, limits.maxAspectRatio, limits.maxSkewness].every(Number.isFinite)
    || limits.minScaledJacobian <= 0 || limits.minScaledJacobian > 1
    || limits.maxAspectRatio <= 1 || limits.maxSkewness <= 0 || limits.maxSkewness >= 1) {
    throw new Error("Q4 mesh-quality limits must be finite and within their documented ranges.");
  }
  if (new Set(nodes.map(node => node.id)).size !== 4
    || nodes.some(node => !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error(`Q4 element ${elementId} requires four distinct nodes with finite coordinates.`);
  }

  const jacobians: number[] = [];
  const scaled: number[] = [];
  const edgeLengths: number[] = [];
  const cornerCosines: number[] = [];
  const cornerAngles: number[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  for (const [xi, eta] of corners) {
    const dXi = [-(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4];
    const dEta = [-(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4];
    let xXi = 0, xEta = 0, yXi = 0, yEta = 0;
    for (let i = 0; i < 4; i++) {
      xXi += dXi[i] * nodes[i].x; xEta += dEta[i] * nodes[i].x;
      yXi += dXi[i] * nodes[i].y; yEta += dEta[i] * nodes[i].y;
    }
    const det = xXi * yEta - xEta * yXi;
    const normXi = Math.hypot(xXi, yXi), normEta = Math.hypot(xEta, yEta);
    if (!Number.isFinite(det) || !(det > 0) || !(normXi > 0) || !(normEta > 0)) {
      throw new Error(`Q4 element ${elementId} has a non-positive, degenerate or invalid Jacobian at parent corner (${xi}, ${eta}).`);
    }
    jacobians.push(det);
    scaled.push(det / (normXi * normEta));
  }
  for (let i = 0; i < 4; i++) {
    const a = nodes[i], b = nodes[(i + 1) % 4];
    const dx = b.x - a.x, dy = b.y - a.y;
    edgeLengths.push(Math.hypot(dx, dy));
    const prev = nodes[(i + 3) % 4], next = nodes[(i + 1) % 4];
    const ux = prev.x - a.x, uy = prev.y - a.y;
    const vx = next.x - a.x, vy = next.y - a.y;
    const denominator = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (!(denominator > 0) || !Number.isFinite(denominator)) {
      throw new Error(`Q4 element ${elementId} has a zero-length edge or undefined corner angle.`);
    }
    const cosine = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / denominator));
    cornerCosines.push(Math.abs(cosine));
    cornerAngles.push(Math.acos(cosine) * 180 / Math.PI);
  }
  const minEdge = Math.min(...edgeLengths), maxEdge = Math.max(...edgeLengths);
  if (!(minEdge > 0) || !Number.isFinite(maxEdge)) {
    throw new Error(`Q4 element ${elementId} has a zero-length or invalid edge.`);
  }
  const minScaledJacobian = Math.min(...scaled);
  const maxAspectRatio = maxEdge / minEdge;
  const maxSkewness = Math.max(...cornerCosines);
  const minimumAngleDegrees = Math.min(...cornerAngles);
  const area = jacobians.reduce((sum, value) => sum + value, 0) / 4;
  if (![minScaledJacobian, maxAspectRatio, maxSkewness, minimumAngleDegrees, area].every(Number.isFinite)) {
    throw new Error(`Q4 element ${elementId} has non-finite geometric quality metrics.`);
  }
  const warnings: string[] = [];
  if (minScaledJacobian < limits.minScaledJacobian) warnings.push("low-scaled-jacobian");
  if (maxAspectRatio > limits.maxAspectRatio) warnings.push("high-edge-aspect-ratio");
  if (maxSkewness > limits.maxSkewness) warnings.push("high-skewness");
  return {
    elementId, area, minJacobian: Math.min(...jacobians), maxJacobian: Math.max(...jacobians),
    minScaledJacobian, maxAspectRatio, maxSkewness, minimumAngleDegrees, warnings
  };
}

export function summarizeQ4MeshQuality(elements: Q4ElementQuality[]): Q4MeshQuality {
  if (elements.length === 0) throw new Error("Q4 mesh-quality summary requires at least one element.");
  const warningElementIds = elements.filter(element => element.warnings.length > 0).map(element => element.elementId);
  return {
    elementCount: elements.length,
    warningCount: warningElementIds.length,
    warningElementIds,
    minScaledJacobian: Math.min(...elements.map(element => element.minScaledJacobian)),
    maxAspectRatio: Math.max(...elements.map(element => element.maxAspectRatio)),
    maxSkewness: Math.max(...elements.map(element => element.maxSkewness)),
    minimumAngleDegrees: Math.min(...elements.map(element => element.minimumAngleDegrees)),
    elements
  };
}

/** UI/report adapter retained for the Q4 workspace quality table. */
export function assessQ4MeshQuality(model: import("../domain/model").PlaneStressQ4Model): {
  elementCount: number;
  minimumScaledJacobian: number;
  minimumAngleDegrees: number;
  maximumAspectRatio: number;
  poorElementCount: number;
  elements: Array<{
    elementId: string;
    area: number;
    minimumScaledJacobian: number;
    aspectRatio: number;
    minimumAngleDegrees: number;
    flagged: boolean;
  }>;
} {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const elements = model.elements.map(element => {
      const nodes = element.nodes.map(id => {
        const node = nodeById.get(id);
        if (!node) throw new Error(`Q4 element ${element.id} references missing node ${id}.`);
        return node;
      }) as [Node2D, Node2D, Node2D, Node2D];
      const quality = evaluateQ4ElementQuality(element.id, nodes);
      return {
        elementId: quality.elementId,
        area: quality.area,
        minimumScaledJacobian: quality.minScaledJacobian,
        aspectRatio: quality.maxAspectRatio,
        minimumAngleDegrees: quality.minimumAngleDegrees,
        flagged: quality.warnings.length > 0
      };
    });
  return {
    elementCount: elements.length,
    minimumScaledJacobian: Math.min(...elements.map(element => element.minimumScaledJacobian)),
    minimumAngleDegrees: Math.min(...elements.map(element => element.minimumAngleDegrees)),
    maximumAspectRatio: Math.max(...elements.map(element => element.aspectRatio)),
    poorElementCount: elements.filter(element => element.flagged).length,
    elements
  };
}
