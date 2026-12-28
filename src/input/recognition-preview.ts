import type { RecognitionEvidenceReference } from "./recognition-schema";

export type RecognitionAssetRegionEvidence = Extract<
  RecognitionEvidenceReference,
  { kind: "asset-region" }
>;

/** Returns only source-image/page polygons; canvas coordinates are never mixed in. */
export function getRecognitionAssetRegionEvidence(
  evidence: readonly RecognitionEvidenceReference[],
): RecognitionAssetRegionEvidence[] {
  return evidence.filter((reference): reference is RecognitionAssetRegionEvidence =>
    reference.kind === "asset-region"
    && reference.polygon.length >= 3
    && reference.polygon.every(point =>
      Number.isFinite(point.u) && Number.isFinite(point.v)
      && point.u >= 0 && point.u <= 1 && point.v >= 0 && point.v <= 1),
  );
}

/** Maps normalized source coordinates into a stable square SVG viewBox. */
export function getRecognitionPolygonSvgPoints(
  polygon: readonly { u: number; v: number }[],
): string {
  if (polygon.length < 3 || polygon.some(point =>
    !Number.isFinite(point.u) || !Number.isFinite(point.v)
    || point.u < 0 || point.u > 1 || point.v < 0 || point.v > 1)) {
    throw new Error("Recognition preview polygon must contain valid normalized source points.");
  }
  return polygon.map(point => String(point.u * 1000) + "," + String(point.v * 1000)).join(" ");
}
