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
    const longestEdge = Math.max(sideA, sideB, sideC);
    if (!(longestEdge > 0) || !Number.isFinite(longestEdge)
      || [sideA, sideB, sideC].some(side => !(side > 0) || !Number.isFinite(side))) {
      throw new Error(`Element ${element.id} has zero or invalid area/edge length.`);
    }

    // Normalize edge vectors before cross products and squared lengths. This
    // avoids overflow in quality/angle metrics for large but finite models.
    const abx = (b.x - a.x) / longestEdge;
    const aby = (b.y - a.y) / longestEdge;
    const acx = (c.x - a.x) / longestEdge;
    const acy = (c.y - a.y) / longestEdge;
    const normalizedDoubleArea = abx * acy - aby * acx;
    const area = Math.abs(normalizedDoubleArea) * longestEdge * longestEdge / 2;
    if (!(area > 0) || !Number.isFinite(area) || !Number.isFinite(normalizedDoubleArea)) {
      throw new Error(`Element ${element.id} has zero or invalid area/edge length.`);
    }

    const normalizedA = sideA / longestEdge;
    const normalizedB = sideB / longestEdge;
    const normalizedC = sideC / longestEdge;
    const angles = [
      angleOpposite(normalizedA, normalizedB, normalizedC),
      angleOpposite(normalizedB, normalizedC, normalizedA),
      angleOpposite(normalizedC, normalizedA, normalizedB)
    ];
    const minimumAngleDegrees = Math.min(...angles);
    const maximumAngleDegrees = Math.max(...angles);
    const normalizedEdgeSquares = normalizedA ** 2 + normalizedB ** 2 + normalizedC ** 2;
    const quality = 2 * Math.sqrt(3) * Math.abs(normalizedDoubleArea) / normalizedEdgeSquares;
    const aspectRatio = 1 / Math.abs(normalizedDoubleArea);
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
