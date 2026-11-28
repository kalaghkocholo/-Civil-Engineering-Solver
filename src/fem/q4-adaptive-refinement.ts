import type { Q4StressErrorEstimate } from "./q4-stress-error";

export type Q4CriticalZone = {
  /** Circular annulus in model coordinates; overlapping zones use the largest multiplier. */
  center: { x: number; y: number };
  innerRadius: number;
  outerRadius: number;
  /** Multiplier applied to the squared indicator inside the annulus; must be >= 1. */
  multiplier: number;
};

export type Q4AdaptiveRefinementPlan = {
  markingStrategy: "global-dorfler" | "critical-zone-weighted";
  weightedIndicatorSquared: number;
  selectedRawIndicatorFraction: number;
  criticalZoneSelectedCount: number;
  targetFraction: number;
  totalIndicatorSquared: number;
  selectedIndicatorSquared: number;
  achievedFraction: number;
  selectedElementIds: string[];
  rankedElements: { elementId: string; errorEnergy: number; contributionFraction: number; selected: boolean }[];
  note: string;
};

/**
 * Dörfler bulk-chasing marking based on squared element energy indicators.
 * This creates a marking plan only; it does not mutate or refine the mesh.
 */
export function createQ4AdaptiveRefinementPlan(
  estimate: Q4StressErrorEstimate,
  targetFraction = 0.5
): Q4AdaptiveRefinementPlan {
  if (!Number.isFinite(targetFraction) || targetFraction <= 0 || targetFraction > 1) {
    throw new Error("Dörfler target fraction must be in (0, 1].");
  }
  if (!Array.isArray(criticalZones)) throw new Error("Critical zones must be an array.");\n  for (const zone of criticalZones) {\n    if (!zone || !Number.isFinite(zone.center?.x) || !Number.isFinite(zone.center?.y)\n      || !Number.isFinite(zone.innerRadius) || zone.innerRadius < 0\n      || !Number.isFinite(zone.outerRadius) || zone.outerRadius <= zone.innerRadius\n      || !Number.isFinite(zone.multiplier) || zone.multiplier < 1) {\n      throw new Error("Critical zones require finite centers, 0 <= innerRadius < outerRadius, and multiplier >= 1.");\n    }\n  }\n  if (!estimate || !Array.isArray(estimate.elements) || estimate.elements.length === 0) {
    throw new Error("Adaptive marking requires element-wise Q4 stress-error indicators.");
  }
  const ids = new Set<string>();
  const ranked = estimate.elements.map(row => {
    if (!row.elementId || ids.has(row.elementId)) {
      throw new Error("Adaptive marking requires unique, non-empty element identifiers.");
    }
    ids.add(row.elementId);
    if (!Number.isFinite(row.errorEnergy) || row.errorEnergy < 0) {
      throw new Error("Adaptive marking requires finite, non-negative element error energies.");
    }
    return { elementId: row.elementId, errorEnergy: row.errorEnergy, square: row.errorEnergy ** 2 };
  }).sort((a, b) => b.square - a.square || a.elementId.localeCompare(b.elementId));
  const totalIndicatorSquared = ranked.reduce((sum, row) => sum + row.square, 0);
  if (!Number.isFinite(totalIndicatorSquared)) {
    throw new Error("Adaptive marking indicator sum overflowed; check the stress-error data.");
  }
  const weightedIndicatorSquared = weighted.reduce((sum, row) => sum + row.weightedSquare, 0);\n  let selectedIndicatorSquared = 0;\n  let selectedRawIndicatorSquared = 0;
  const selected = new Set<string>();
  if (totalIndicatorSquared > 0) {
    const target = targetFraction * totalIndicatorSquared;
    for (const row of ranked) {
      if (selectedIndicatorSquared >= target) break;
      selected.add(row.elementId);
      selectedIndicatorSquared += row.square;
    }
  }
  return {
    targetFraction,
    totalIndicatorSquared,
    selectedIndicatorSquared,
    achievedFraction: totalIndicatorSquared > 0 ? selectedIndicatorSquared / totalIndicatorSquared : 0,
    selectedElementIds: ranked.filter(row => selected.has(row.elementId)).map(row => row.elementId),
    rankedElements: ranked.map(row => ({
      elementId: row.elementId,
      errorEnergy: row.errorEnergy,
      contributionFraction: totalIndicatorSquared > 0 ? row.square / totalIndicatorSquared : 0,
      selected: selected.has(row.elementId)
    })),
    note: "Dörfler bulk-chasing of squared recovery-based indicators; optional annular priorities multiply squared contributions and preserve raw-indicator diagnostics. Marked elements are recommendations only: no topology change, hanging-node treatment, load transfer, or automatic remeshing is performed. Validate the estimator and refinement constraints before modifying the FE mesh."
  };
}
