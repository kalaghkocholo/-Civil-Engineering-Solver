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

/** Dörfler marking; optional annular zones bias the ranking without altering raw error diagnostics. */
export function createQ4AdaptiveRefinementPlan(
  estimate: Q4StressErrorEstimate,
  targetFraction = 0.5,
  criticalZones: Q4CriticalZone[] = []
): Q4AdaptiveRefinementPlan {
  if (!Number.isFinite(targetFraction) || targetFraction <= 0 || targetFraction > 1) {
    throw new Error("Dörfler target fraction must be in (0, 1].");
  }
  if (!Array.isArray(criticalZones)) throw new Error("Critical zones must be an array.");
  for (const zone of criticalZones) {
    if (!zone || !Number.isFinite(zone.center?.x) || !Number.isFinite(zone.center?.y)
      || !Number.isFinite(zone.innerRadius) || zone.innerRadius < 0
      || !Number.isFinite(zone.outerRadius) || zone.outerRadius <= zone.innerRadius
      || !Number.isFinite(zone.multiplier) || zone.multiplier < 1) {
      throw new Error("Critical zones require finite centers, 0 <= innerRadius < outerRadius, and multiplier >= 1.");
    }
  }
  if (!estimate || !Array.isArray(estimate.elements) || estimate.elements.length === 0) {
    throw new Error("Adaptive marking requires element-wise Q4 stress-error indicators.");
  }
  const ids = new Set<string>();
  const totalIndicatorSquared = estimate.elements.reduce((sum, row) => {
    if (!row.elementId || ids.has(row.elementId)) throw new Error("Adaptive marking requires unique, non-empty element identifiers.");
    ids.add(row.elementId);
    if (!Number.isFinite(row.errorEnergy) || row.errorEnergy < 0) throw new Error("Adaptive marking requires finite, non-negative element error energies.");
    return sum + row.errorEnergy ** 2;
  }, 0);
  if (!Number.isFinite(totalIndicatorSquared)) throw new Error("Adaptive marking indicator sum overflowed; check the stress-error data.");
  if (criticalZones.length && !estimate.elementCentroids) {
    throw new Error("Critical-zone marking requires element centroids in the stress-error estimate.");
  }
  const ranked = estimate.elements.map(row => {
    const point = estimate.elementCentroids?.[row.elementId];
    if (criticalZones.length && (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      throw new Error("Critical-zone marking is missing a finite centroid for " + row.elementId + ".");
    }
    const multiplier = criticalZones.reduce((best, zone) => {
      const distance = Math.hypot(point!.x - zone.center.x, point!.y - zone.center.y);
      return distance >= zone.innerRadius && distance <= zone.outerRadius ? Math.max(best, zone.multiplier) : best;
    }, 1);
    return { elementId: row.elementId, errorEnergy: row.errorEnergy, square: row.errorEnergy ** 2, multiplier,
      weightedSquare: row.errorEnergy ** 2 * multiplier };
  }).sort((a, b) => b.weightedSquare - a.weightedSquare || a.elementId.localeCompare(b.elementId));
  const weightedIndicatorSquared = ranked.reduce((sum, row) => sum + row.weightedSquare, 0);
  let selectedIndicatorSquared = 0;
  let selectedRawIndicatorSquared = 0;
  const selected = new Set<string>();
  if (weightedIndicatorSquared > 0) {
    const target = targetFraction * weightedIndicatorSquared;
    for (const row of ranked) {
      if (selectedIndicatorSquared >= target) break;
      selected.add(row.elementId);
      selectedIndicatorSquared += row.weightedSquare;
      selectedRawIndicatorSquared += row.square;
    }
  }
  return {
    markingStrategy: criticalZones.length ? "critical-zone-weighted" : "global-dorfler",
    weightedIndicatorSquared,
    selectedRawIndicatorFraction: totalIndicatorSquared > 0 ? selectedRawIndicatorSquared / totalIndicatorSquared : 0,
    criticalZoneSelectedCount: ranked.filter(row => selected.has(row.elementId) && row.multiplier > 1).length,
    targetFraction,
    totalIndicatorSquared,
    selectedIndicatorSquared,
    achievedFraction: weightedIndicatorSquared > 0 ? selectedIndicatorSquared / weightedIndicatorSquared : 0,
    selectedElementIds: ranked.filter(row => selected.has(row.elementId)).map(row => row.elementId),
    rankedElements: ranked.map(row => ({
      elementId: row.elementId, errorEnergy: row.errorEnergy,
      contributionFraction: totalIndicatorSquared > 0 ? row.square / totalIndicatorSquared : 0,
      selected: selected.has(row.elementId)
    })),
    note: "Weighted Dörfler marking uses squared element indicators. Annular multipliers change ranking only; raw indicator fractions remain separately reported. This is a user-priority heuristic, not a goal-oriented error estimator or accuracy guarantee."
  };
}
