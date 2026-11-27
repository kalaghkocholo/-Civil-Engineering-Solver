import type { Node2D, PlaneStressQ4Model } from "../domain/model";
import { q4ShapeFunctionDerivatives } from "./q4-element";

export type Q4ElementQuality = {
  elementId: string;
  area: number;
  minimumScaledJacobian: number;
  aspectRatio: number;
  minimumAngleDegrees: number;
  maximumAngleDegrees: number;
  flagged: boolean;
};

export type Q4MeshQuality = {
  elementCount: number;
  minimumScaledJacobian: number;
  maximumAspectRatio: number;
  minimumAngleDegrees: number;
  poorElementCount: number;
  elements: Q4ElementQuality[];
};

function cornerAngle(a: Node2D, b: Node2D, c: Node2D): number {
  const ux = a.x - b.x, uy = a.y - b.y;
  const vx = c.x - b.x, vy = c.y - b.y;
  const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
  if (!(lu > 0) || !(lv > 0) || !Number.isFinite(lu) || !Number.isFinite(lv)) {
    throw new Error("Q4 mesh quality requires finite, non-zero element edges.");
  }
  const cosine = Math.max(-1, Math.min(1, (ux / lu) * (vx / lv) + (uy / lu) * (vy / lv)));
  return Math.acos(cosine) * 180 / Math.PI;
}

/** Diagnostic Q4 geometry metrics; thresholds are heuristics, not design acceptance criteria. */
export function assessQ4MeshQuality(model: Pick<PlaneStressQ4Model, "nodes" | "elements">): Q4MeshQuality {
  const nodeById = new Map<string, Node2D>();
  for (const node of model.nodes) {
    if (!node.id.trim() || nodeById.has(node.id) || !Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      throw new Error("Q4 mesh quality requires unique node IDs and finite coordinates.");
    }
    nodeById.set(node.id, node);
  }
  if (!model.elements.length) throw new Error("Q4 mesh quality requires at least one element.");
  const ids = new Set<string>();
  const elements = model.elements.map(element => {
    if (!element.id.trim() || ids.has(element.id) || new Set(element.nodes).size !== 4) {
      throw new Error("Q4 mesh quality requires unique element IDs and four distinct nodes.");
    }
    ids.add(element.id);
    const nodes = element.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error(`Q4 element ${element.id} references missing node ${id}.`);
      return node;
    }) as [Node2D, Node2D, Node2D, Node2D];
    const edgeLengths = nodes.map((node, i) => Math.hypot(nodes[(i + 1) % 4].x - node.x, nodes[(i + 1) % 4].y - node.y));
    const minimumEdge = Math.min(...edgeLengths), maximumEdge = Math.max(...edgeLengths);
    if (!(minimumEdge > 0) || !Number.isFinite(maximumEdge)) throw new Error(`Q4 element ${element.id} has invalid edge lengths.`);
    const aspectRatio = maximumEdge / minimumEdge;
    const angles = nodes.map((node, i) => cornerAngle(nodes[(i + 3) % 4], node, nodes[(i + 1) % 4]));
    let area = 0, minimumScaledJacobian = Infinity;
    const g = 1 / Math.sqrt(3);
    for (const xi of [-g, g]) for (const eta of [-g, g]) {
      const d = q4ShapeFunctionDerivatives(xi, eta);
      let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
      for (let i = 0; i < 4; i++) {
        j00 += d.dXi[i] * nodes[i].x; j01 += d.dEta[i] * nodes[i].x;
        j10 += d.dXi[i] * nodes[i].y; j11 += d.dEta[i] * nodes[i].y;
      }
      const determinant = j00 * j11 - j01 * j10;
      const denominator = Math.hypot(j00, j10) * Math.hypot(j01, j11);
      const scaled = determinant / denominator;
      if (!(determinant > 0) || !Number.isFinite(determinant) || !(denominator > 0) || !Number.isFinite(scaled)) {
        throw new Error(`Q4 element ${element.id} has an invalid Jacobian at a Gauss point.`);
      }
      area += determinant;
      minimumScaledJacobian = Math.min(minimumScaledJacobian, scaled);
    }
    for (const xi of [-1, 1]) for (const eta of [-1, 1]) {
      const d = q4ShapeFunctionDerivatives(xi, eta);
      let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
      for (let i = 0; i < 4; i++) {
        j00 += d.dXi[i] * nodes[i].x; j01 += d.dEta[i] * nodes[i].x;
        j10 += d.dXi[i] * nodes[i].y; j11 += d.dEta[i] * nodes[i].y;
      }
      const determinant = j00 * j11 - j01 * j10;
      if (!(determinant > 0) || !Number.isFinite(determinant)) {
        throw new Error(`Q4 element ${element.id} has an invalid Jacobian at a parent-square corner.`);
      }
    }
    if (!Number.isFinite(area) || !Number.isFinite(aspectRatio)) throw new Error(`Q4 element ${element.id} has non-finite quality metrics.`);
    const minimumAngleDegrees = Math.min(...angles), maximumAngleDegrees = Math.max(...angles);
    return {
      elementId: element.id, area, minimumScaledJacobian, aspectRatio,
      minimumAngleDegrees, maximumAngleDegrees,
      flagged: minimumScaledJacobian < 0.2 || aspectRatio > 10 || minimumAngleDegrees < 15
    };
  });
  return {
    elementCount: elements.length,
    minimumScaledJacobian: Math.min(...elements.map(item => item.minimumScaledJacobian)),
    maximumAspectRatio: Math.max(...elements.map(item => item.aspectRatio)),
    minimumAngleDegrees: Math.min(...elements.map(item => item.minimumAngleDegrees)),
    poorElementCount: elements.filter(item => item.flagged).length,
    elements
  };
}
