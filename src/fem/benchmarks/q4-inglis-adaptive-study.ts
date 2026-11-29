import { generateQ4PlateWithEllipticalHole } from "./q4-inglis-ellipse";
import { runQ4InglisAdaptiveComparison, type Q4InglisAdaptiveComparison } from "./q4-inglis-adaptive";

export type Q4InglisAdaptiveMeshLevel = {
  circumferentialDivisions: number;
  radialDivisions: number;
};
export type Q4InglisAdaptiveBudgetStudyOptions = {
  meshLevels?: Q4InglisAdaptiveMeshLevel[];
  halfWidths?: number[];
  sampleOffsets?: number[];
  maxCycles?: number;
  maxDegreesOfFreedom?: number;
  semiMajorAxis?: number;
  semiMinorAxis?: number;
};
export type Q4InglisAdaptiveBudgetCase = {
  halfWidth: number;
  meshLevel: Q4InglisAdaptiveMeshLevel;
  firstLayerMaximumEdgeLength: number;
  comparison: Q4InglisAdaptiveComparison;
  pairedDofGapFraction: number;
  domainSensitivityDeltaRms: {
    globalDorfler: number;
    criticalZoneWeighted: number;
  };
};
export type Q4InglisAdaptiveBudgetStudy = {
  cases: Q4InglisAdaptiveBudgetCase[];
  domainBaselineHalfWidth: number;
  interpretation: string[];
};

const DEFAULT_LEVELS: Q4InglisAdaptiveMeshLevel[] = [
  { circumferentialDivisions: 16, radialDivisions: 4 },
  { circumferentialDivisions: 24, radialDivisions: 6 },
  { circumferentialDivisions: 32, radialDivisions: 8 }
];

function firstLayerMaximumEdgeLength(
  options: Q4InglisAdaptiveBudgetStudyOptions,
  level: Q4InglisAdaptiveMeshLevel,
  halfWidth: number
): number {
  const { model } = generateQ4PlateWithEllipticalHole({
    semiMajorAxis: options.semiMajorAxis,
    semiMinorAxis: options.semiMinorAxis,
    halfWidth,
    circumferentialDivisions: level.circumferentialDivisions,
    radialDivisions: level.radialDivisions
  });
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  let maximum = 0;
  for (const element of model.elements.slice(0, level.circumferentialDivisions)) {
    const points = element.nodes.map(id => nodes.get(id));
    if (points.length !== 4 || points.some(point => !point)) {
      throw new Error("Inglis adaptive study could not measure first-layer element edges.");
    }
    for (let i = 0; i < 4; i++) {
      const first = points[i]!;
      const second = points[(i + 1) % 4]!;
      maximum = Math.max(maximum, Math.hypot(first.x - second.x, first.y - second.y));
    }
  }
  return maximum;
}

/**
 * Runs a paired adaptive comparison at >=3 mesh resolutions and >=2 finite
 * outer-domain sizes. Domain effects are isolated by matching mesh level and
 * strategy; each pair of strategies still reports its achieved DOF mismatch.
 */
export function runQ4InglisAdaptiveBudgetStudy(
  options: Q4InglisAdaptiveBudgetStudyOptions = {}
): Q4InglisAdaptiveBudgetStudy {
  const levels = (options.meshLevels ?? DEFAULT_LEVELS).map(level => ({ ...level }));
  const halfWidths = [...(options.halfWidths ?? [4, 6])];
  const a = options.semiMajorAxis ?? 1;
  const b = options.semiMinorAxis ?? 0.5;
  if (levels.length < 3 || levels.some((level, index) =>
    !Number.isSafeInteger(level.circumferentialDivisions)
    || level.circumferentialDivisions < 8 || level.circumferentialDivisions % 8 !== 0
    || !Number.isSafeInteger(level.radialDivisions) || level.radialDivisions < 2
    || (index > 0 && (level.circumferentialDivisions <= levels[index - 1].circumferentialDivisions
      || level.radialDivisions <= levels[index - 1].radialDivisions)))) {
    throw new Error("Inglis adaptive budget study requires at least three strictly increasing valid mesh levels.");
  }
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0 || b >= a
    || halfWidths.length < 2 || halfWidths.some((width, index) =>
      !Number.isFinite(width) || width <= a || (index > 0 && width <= halfWidths[index - 1]))) {
    throw new Error("Inglis adaptive budget study requires a>b>0 and at least two strictly increasing half-widths greater than a.");
  }
  const domainBaselineHalfWidth = halfWidths[halfWidths.length - 1];
  const cases: Q4InglisAdaptiveBudgetCase[] = [];
  for (const halfWidth of halfWidths) {
    for (const meshLevel of levels) {
      const comparison = runQ4InglisAdaptiveComparison({
        semiMajorAxis: a,
        semiMinorAxis: b,
        halfWidth,
        circumferentialDivisions: meshLevel.circumferentialDivisions,
        radialDivisions: meshLevel.radialDivisions,
        sampleOffsets: options.sampleOffsets,
        maxCycles: options.maxCycles,
        maxDegreesOfFreedom: options.maxDegreesOfFreedom
      });
      const [global, critical] = comparison.rows;
      cases.push({
        halfWidth,
        meshLevel,
        firstLayerMaximumEdgeLength: firstLayerMaximumEdgeLength(options, meshLevel, halfWidth),
        comparison,
        pairedDofGapFraction: Math.abs(global.dofs - critical.dofs) / Math.max(global.dofs, critical.dofs),
        domainSensitivityDeltaRms: { globalDorfler: 0, criticalZoneWeighted: 0 }
      });
    }
  }
  for (const current of cases) {
    const baseline = cases.find(candidate =>
      candidate.halfWidth === domainBaselineHalfWidth
      && candidate.meshLevel.circumferentialDivisions === current.meshLevel.circumferentialDivisions
      && candidate.meshLevel.radialDivisions === current.meshLevel.radialDivisions
    );
    if (!baseline) throw new Error("Inglis adaptive study is missing its largest-domain comparison baseline.");
    current.domainSensitivityDeltaRms = {
      globalDorfler: Math.abs(current.comparison.rows[0].rmsNormalizedError - baseline.comparison.rows[0].rmsNormalizedError),
      criticalZoneWeighted: Math.abs(current.comparison.rows[1].rmsNormalizedError - baseline.comparison.rows[1].rmsNormalizedError)
    };
  }
  return {
    cases,
    domainBaselineHalfWidth,
    interpretation: [
      "Each mesh-level/domain case is a paired global-Dorfler versus critical-zone experiment; strategies share that case's base mesh, material, loading, supports and physical QoI coordinates.",
      "The first-layer maximum edge length is a measured local resolution indicator adjacent to the ellipse, not a global mesh-size theorem or an asymptotic convergence guarantee.",
      "Domain sensitivity is the absolute change in normalized RMS QoI error relative to the largest finite square supplied at the same mesh level and strategy; the baseline is not an infinite-domain solution.",
      "The two strategies are not forced to equal DOFs. The achieved fractional DOF gap, solver residual, force balance, sampling distances and QoI errors must be read together.",
      "Exact-point stress recovery removes nearest-Gauss sampling-location bias, but polygonal ellipse geometry and the heuristic adaptive estimator remain limitations. This study does not certify an error bound or imply universal superiority."
    ]
  };
}
