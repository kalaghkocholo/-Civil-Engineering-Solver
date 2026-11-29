/**
 * Three-level Richardson/GCI-style assessment for one scalar quantity of interest.
 * The caller must ensure identical physics, loads, supports, units and QoI definition,
 * and provide a representative characteristic mesh size for each level.
 * This is an indicator, not a guaranteed error bound or physical validation.
 */
export type Q4ConvergenceIndexLevel = {
  h: number;
  value: number;
  dofCount?: number;
  elementCount?: number;
};
export type Q4ConvergenceIndexResult = {
  status: "converged" | "review" | "insufficient-data" | "not-converged";
  refinementRatios: [number, number];
  observedOrder: number | null;
  extrapolatedValue: number | null;
  absoluteFineGridUncertainty: number | null;
  fineGridConvergenceIndexPercent: number | null;
  monotonic: boolean;
  targetTolerancePercent: number;
  warnings: string[];
};
export type Q4ConvergenceIndexOptions = {
  targetTolerancePercent?: number;
  refinementRatioTolerance?: number;
  safetyFactor?: number;
};

function requirePositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Q4 convergence index ${name} must be finite and positive.`);
  }
}

/** Requires three coarse-to-fine levels with approximately equal refinement ratios. */
export function assessQ4ConvergenceIndex(
  levels: Q4ConvergenceIndexLevel[],
  options: Q4ConvergenceIndexOptions = {}
): Q4ConvergenceIndexResult {
  if (levels.length !== 3) throw new Error("Q4 convergence index requires exactly three mesh levels.");
  const targetTolerancePercent = options.targetTolerancePercent ?? 1;
  const refinementRatioTolerance = options.refinementRatioTolerance ?? 0.05;
  const safetyFactor = options.safetyFactor ?? 1.25;
  requirePositive("targetTolerancePercent", targetTolerancePercent);
  requirePositive("refinementRatioTolerance", refinementRatioTolerance);
  requirePositive("safetyFactor", safetyFactor);
  if (refinementRatioTolerance >= 1) throw new Error("Q4 convergence index refinementRatioTolerance must be less than one.");

  for (let i = 0; i < 3; i++) {
    const level = levels[i];
    if (!Number.isFinite(level.h) || level.h <= 0 || !Number.isFinite(level.value)) {
      throw new Error(`Q4 convergence index level ${i + 1} requires positive h and finite QoI.`);
    }
    if (level.dofCount !== undefined && (!Number.isInteger(level.dofCount) || level.dofCount <= 0)) {
      throw new Error("Q4 convergence index DOF counts must be positive integers.");
    }
    if (level.elementCount !== undefined && (!Number.isInteger(level.elementCount) || level.elementCount <= 0)) {
      throw new Error("Q4 convergence index element counts must be positive integers.");
    }
  }
  if (!(levels[0].h > levels[1].h && levels[1].h > levels[2].h)) {
    throw new Error("Q4 convergence index levels must be ordered coarse-to-fine with decreasing h.");
  }
  if (levels.every(level => level.dofCount !== undefined)
    && !(levels[0].dofCount! < levels[1].dofCount! && levels[1].dofCount! < levels[2].dofCount!)) {
    throw new Error("Q4 convergence index DOF counts must increase coarse-to-fine.");
  }

  const r01 = levels[0].h / levels[1].h;
  const r12 = levels[1].h / levels[2].h;
  const ratios: [number, number] = [r01, r12];
  const warnings: string[] = [];
  const monotonic = (levels[0].value - levels[1].value) * (levels[1].value - levels[2].value) > 0;
  if (Math.abs(r01 - r12) / Math.max(r01, r12) > refinementRatioTolerance) {
    warnings.push("Refinement ratios are not approximately equal; equal-ratio Richardson/GCI is withheld.");
  }
  if (!monotonic) warnings.push("QoI is not strictly monotonic across the three levels; oscillatory convergence is possible.");
  const base = {
    refinementRatios: ratios, observedOrder: null, extrapolatedValue: null,
    absoluteFineGridUncertainty: null, fineGridConvergenceIndexPercent: null,
    monotonic, targetTolerancePercent
  };
  if (warnings.length) return { ...base, status: "insufficient-data", warnings };

  const r = Math.sqrt(r01 * r12);
  const d01 = Math.abs(levels[0].value - levels[1].value);
  const d12 = Math.abs(levels[1].value - levels[2].value);
  if (d01 === 0 || d12 === 0) {
    warnings.push("A successive QoI difference is zero; observed order is undefined.");
    return { ...base, status: "insufficient-data", warnings };
  }
  const p = Math.log(d01 / d12) / Math.log(r);
  if (!Number.isFinite(p) || p <= 0) {
    warnings.push("Observed order is non-positive or non-finite; Richardson extrapolation is withheld.");
    return { ...base, observedOrder: p, status: "not-converged", warnings };
  }
  const denominator = r ** p - 1;
  if (!(denominator > 0) || !Number.isFinite(denominator)) {
    throw new Error("Q4 convergence index extrapolation denominator is invalid.");
  }
  const extrapolatedValue = levels[2].value
    + (levels[2].value - levels[1].value) / denominator;
  const absoluteFineGridUncertainty = safetyFactor * d12 / denominator;
  const scale = Math.max(Math.abs(levels[2].value),
    Number.EPSILON * Math.max(1, ...levels.map(level => Math.abs(level.value))));
  const fineGridConvergenceIndexPercent = 100 * absoluteFineGridUncertainty / scale;
  warnings.push("Three levels provide only a preliminary observed-order estimate; add a fourth level to test order stability.");
  warnings.push("GCI is conditional on an asymptotic refinement regime, consistent QoI extraction and representative h; it is not a guaranteed error bound.");
  if (Math.abs(levels[2].value) <= Number.EPSILON * Math.max(1, ...levels.map(level => Math.abs(level.value)))) {
    warnings.push("The fine-grid QoI is near zero; the percentage index uses a numerical floor and is not a robust relative measure.");
  }
  return {
    ...base, observedOrder: p, extrapolatedValue, absoluteFineGridUncertainty,
    fineGridConvergenceIndexPercent,
    status: fineGridConvergenceIndexPercent <= targetTolerancePercent ? "converged" : "review",
    warnings
  };
}


export type Q4ObservedOrderStabilityResult = {
  status: "stable" | "unstable" | "insufficient-data";
  coarseObservedOrder: number | null;
  fineObservedOrder: number | null;
  relativeOrderChange: number | null;
  refinementRatios: [number, number, number];
  monotonic: boolean;
  tolerance: number;
  levels: [string, string, string, string];
  warnings: string[];
};

/**
 * Compares observed order on two overlapping three-level windows.
 * Four geometrically comparable, coarse-to-fine meshes are required.
 * This is a stability diagnostic, not proof of the asymptotic regime.
 */
export function assessQ4ObservedOrderStability(
  levels: [Q4ConvergenceIndexLevel, Q4ConvergenceIndexLevel, Q4ConvergenceIndexLevel, Q4ConvergenceIndexLevel],
  options: { orderStabilityTolerance?: number; refinementRatioTolerance?: number; labels?: [string, string, string, string] } = {}
): Q4ObservedOrderStabilityResult {
  const tolerance = options.orderStabilityTolerance ?? 0.15;
  const ratioTolerance = options.refinementRatioTolerance ?? 0.05;
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance >= 1) {
    throw new Error("Q4 observed-order stability tolerance must be between zero and one.");
  }
  if (!Number.isFinite(ratioTolerance) || ratioTolerance <= 0 || ratioTolerance >= 1) {
    throw new Error("Q4 observed-order refinement-ratio tolerance must be between zero and one.");
  }
  for (let index = 0; index < 4; index++) {
    if (!Number.isFinite(levels[index].h) || levels[index].h <= 0 || !Number.isFinite(levels[index].value)) {
      throw new Error(`Q4 observed-order stability level ${index + 1} requires positive h and finite QoI.`);
    }
    if (index > 0 && !(levels[index - 1].h > levels[index].h)) {
      throw new Error("Q4 observed-order stability levels must be ordered coarse-to-fine.");
    }
  }
  const ratios: [number, number, number] = [
    levels[0].h / levels[1].h,
    levels[1].h / levels[2].h,
    levels[2].h / levels[3].h
  ];
  const warnings: string[] = [];
  const monotonic = [0, 1, 2].every(index =>
    (levels[index].value - levels[index + 1].value)
      * (levels[1].value - levels[2].value) > 0
  );
  const referenceRatio = ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
  if (ratios.some(ratio => Math.abs(ratio - referenceRatio) / referenceRatio > ratioTolerance)) {
    warnings.push("The four mesh levels do not have approximately equal refinement ratios; observed-order stability is withheld.");
  }
  if (!monotonic) warnings.push("The QoI is not strictly monotonic over four levels; oscillatory convergence is possible.");
  const base = {
    refinementRatios: ratios, monotonic, tolerance,
    levels: options.labels ?? ["level-1", "level-2", "level-3", "level-4"] as [string, string, string, string],
    coarseObservedOrder: null, fineObservedOrder: null, relativeOrderChange: null
  };
  if (warnings.length) return { ...base, status: "insufficient-data", warnings };

  const observedOrder = (a: number, b: number, c: number, r0: number, r1: number) => {
    const firstDifference = Math.abs(a - b);
    const secondDifference = Math.abs(b - c);
    if (firstDifference === 0 || secondDifference === 0) return null;
    const ratio = Math.sqrt(r0 * r1);
    const order = Math.log(firstDifference / secondDifference) / Math.log(ratio);
    return Number.isFinite(order) && order > 0 ? order : null;
  };
  const coarseObservedOrder = observedOrder(
    levels[0].value, levels[1].value, levels[2].value, ratios[0], ratios[1]
  );
  const fineObservedOrder = observedOrder(
    levels[1].value, levels[2].value, levels[3].value, ratios[1], ratios[2]
  );
  if (coarseObservedOrder === null || fineObservedOrder === null) {
    warnings.push("A three-level window has zero successive difference or a non-positive/non-finite observed order.");
    return { ...base, status: "insufficient-data", warnings };
  }
  const relativeOrderChange = Math.abs(fineObservedOrder - coarseObservedOrder)
    / Math.max(Math.abs(coarseObservedOrder), Math.abs(fineObservedOrder), Number.EPSILON);
  warnings.push("Four levels compare two overlapping observed-order estimates; this is a diagnostic only and does not prove asymptotic convergence or provide an error bound.");
  return {
    ...base, coarseObservedOrder, fineObservedOrder, relativeOrderChange,
    status: relativeOrderChange <= tolerance ? "stable" : "unstable",
    warnings
  };
}
