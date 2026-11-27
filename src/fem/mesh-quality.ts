import type { PlaneStressCSTModel } from "../domain/model";

export type CSTElementQuality = {
  elementId: string;
  area: number;
  minimumAngleDegrees: number;
  maximumAngleDegrees: number;
  quality: number;
  aspectRatio: number;
};

export type CSTMeshQualityReport = {
  elementCount: number;
  minimumQuality: number;
  averageQuality: number;
  minimumAngleDegrees: number;
  maximumAspectRatio: number;
  poorElementCount: number;
  elements: CSTElementQuality[];
};

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function angleOpposite(opposite: number, sideA: number, sideB: number): number {
  const cosine = (sideA * sideA + sideB * sideB - opposite * opposite) / (2 * sideA * sideB);
  return Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
}

export function assessCSTMeshQuality(model: PlaneStressCSTModel): CSTMeshQualityReport {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const ids = new Set<string>();
  const elements = model.elements.map(element => {
    if (!element.id.trim() || ids.has(element.id)) throw new Error("Mesh quality assessment requires unique non-empty element IDs.");
    ids.add(element.id);
    if (new Set(element.nodes).size !== 3) throw new Error(`Element ${element.id} must reference three distinct nodes.`);
    const triangle = element.nodes.map(id => {
      const node = nodes.get(id);
      if (!node) throw new Error(`Element ${element.id} references missing node ${id}.`);
      if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new Error(`Node ${id} has non-finite coordinates.`);
      return node;
    });
    const [a, b, c] = triangle;
    const sideA = distance(b, c), sideB = distance(c, a), sideC = distance(a, b);
    const signedDoubleArea = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const area = Math.abs(signedDoubleArea) / 2;
    if (!(area > 0) || !Number.isFinite(area) || [sideA, sideB, sideC].some(side => !(side > 0) || !Number.isFinite(side))) {
      throw new Error(`Element ${element.id} has zero or invalid area/edge length.`);
    }
    const angles = [
      angleOpposite(sideA, sideB, sideC),
      angleOpposite(sideB, sideC, sideA),
      angleOpposite(sideC, sideA, sideB)
    ];
    const minimumAngleDegrees = Math.min(...angles);
    const maximumAngleDegrees = Math.max(...angles);
    const longestEdge = Math.max(sideA, sideB, sideC);
    const quality = 4 * Math.sqrt(3) * area / (sideA * sideA + sideB * sideB + sideC * sideC);
    const aspectRatio = longestEdge * longestEdge / (2 * area);
    return { elementId: element.id, area, minimumAngleDegrees, maximumAngleDegrees, quality, aspectRatio };
  });
  if (elements.length === 0) {
    return {
      elementCount: 0, minimumQuality: 0, averageQuality: 0,
      minimumAngleDegrees: 0, maximumAspectRatio: 0, poorElementCount: 0, elements
    };
  }
  return {
    elementCount: elements.length,
    minimumQuality: Math.min(...elements.map(element => element.quality)),
    averageQuality: elements.reduce((sum, element) => sum + element.quality, 0) / elements.length,
    minimumAngleDegrees: Math.min(...elements.map(element => element.minimumAngleDegrees)),
    maximumAspectRatio: Math.max(...elements.map(element => element.aspectRatio)),
    poorElementCount: elements.filter(element => element.minimumAngleDegrees < 15 || element.quality < 0.15).length,
    elements
  };
}
