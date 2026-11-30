import { runQ4InglisAdaptiveComparison, type Q4InglisAdaptiveRow } from "./q4-inglis-adaptive";

export type Q4InglisGeometryDomainStudyOptions = {
  semiMajorAxis?: number;
  semiMinorAxis?: number;
  halfWidth?: number;
  farFieldStress?: number;
  E?: number;
  nu?: number;
  thickness?: number;
  /** Controlled sensitivity cases are deliberately non-adaptive (cycle zero only). */
  maxCycles?: number;
  maxDegreesOfFreedom?: number;
  circumferentialDivisions?: number;
  radialDivisions?: number;
  geometrySegments?: number;
  geometrySegmentLevels?: number[];
  domainHalfWidths?: number[];
  circumferentialLevels?: number[];
  radialLevels?: number[];
};

export type Q4InglisGeometryDomainCase = {
  family: "geometry-approximation" | "finite-domain" | "circumferential-discretization" | "radial-discretization";
  geometrySegments: number;
  circumferentialDivisions: number;
  radialDivisions: number;
  halfWidth: number;
  nodes: number;
  elements: number;
  solverDofs: number;
  nodalDofs: number;
  cyclesCompleted: number;
  stopReason: string;
  relativeResidual: number;
  forceBalanceRelative: number;
  apexStressConcentration: number;
  /** Corner-sensitive diagnostic only: the apex is a polygon vertex for straight-sided geometry. */
  apexNormalizedError: number;
  /** Corner-sensitive diagnostic only; the secant begins at the polygon vertex. */
  nearApexGradientNormalizedError: number;
  /** Fixed physical points at offsets 0.1a, 0.25a and 0.5a; primary field-comparison metric. */
  offApexSampleCount: number;
  offApexRmsNormalizedError: number;
  offApexMaximumNormalizedError: number;
  rmsNormalizedError: number;
  maximumNormalizedError: number;
};

export type Q4InglisGeometryDomainStudy = {
  schemaVersion: 5;
  controlledFactors: {
    geometryApproximation: string;
    finiteDomain: string;
    circumferentialDiscretization: string;
    radialDiscretization: string;
  };
  fixedPhysics: {
    semiMajorAxis: number;
    semiMinorAxis: number;
    farFieldStress: number;
    E: number;
    nu: number;
    thickness: number;
    nearHoleLayerOffsets: number[];
    solver: "sparse-IC0-PCG";
    maxCycles: number;
    maxDegreesOfFreedom: number;
  };
  cases: Q4InglisGeometryDomainCase[];
  interpretation: string[];
};

function validateIncreasing(values: number[], label: string, minimum: number): void {
  if (values.length < 1 || values.some((value, index) =>
    !Number.isSafeInteger(value) || value < minimum || (index > 0 && value <= values[index - 1]))) {
    throw new Error(`Inglis ${label} must be strictly increasing positive integers (minimum ${minimum}).`);
  }
}

/**
 * Four orthogonal mesh families:
 * 1) vary polygonal ellipse segments while keeping the Q4 topology fixed;
 * 2) vary the outer square while keeping the near-hole mesh fixed;
 * 3) vary circumferential resolution with radial layers fixed;
 * 4) vary radial layers with circumferential resolution fixed.
 */
export function runQ4InglisGeometryDomainStudy(
  options: Q4InglisGeometryDomainStudyOptions = {}
): Q4InglisGeometryDomainStudy {
  const a = options.semiMajorAxis ?? 1;
  const b = options.semiMinorAxis ?? 0.5;
  const baseHalfWidth = options.halfWidth ?? 6;
  const farFieldStress = options.farFieldStress ?? 1e6;
  const E = options.E ?? 210e9;
  const nu = options.nu ?? 0.3;
  const thickness = options.thickness ?? 0.01;
  const nt = options.circumferentialDivisions ?? 32;
  const nr = options.radialDivisions ?? 8;
  const geometrySegmentLevels = [...(options.geometrySegmentLevels ?? [8, 16, 32])];
  const domainHalfWidths = [...(options.domainHalfWidths ?? [4, 6, 8])];
  const circumferentialLevels = [...(options.circumferentialLevels ?? [16, 24, 32])];
  const radialLevels = [...(options.radialLevels ?? [6, 8, 10])];
  const maxCycles = 0;
  const nearHoleLayerOffsets = [0.02 * a, 0.05 * a, 0.1 * a, 0.25 * a, 0.5 * a];
  if (options.maxCycles !== undefined && options.maxCycles !== 0) {
    throw new Error("Controlled Inglis geometry/domain study requires maxCycles=0 to preserve the experimental mesh topology.");
  }
  const maxDegreesOfFreedom = options.maxDegreesOfFreedom ?? 2500;
  if (![a,b,baseHalfWidth,farFieldStress,E,nu,thickness].every(Number.isFinite)
    || a <= 0 || b <= 0 || b >= a || baseHalfWidth <= 1.1 * a || farFieldStress <= 0
    || E <= 0 || thickness <= 0 || nu <= -1 || nu >= 0.5) {
    throw new Error("Inglis geometry/domain study has invalid fixed physical inputs.");
  }
  if (!Number.isSafeInteger(nt) || nt < 8 || nt % 8 !== 0
    || !Number.isSafeInteger(nr) || nr < 6) {
    throw new Error("Inglis geometry/domain study requires at least six radial divisions for five fixed near-hole layers and one outer transition layer.");
  }
  validateIncreasing(geometrySegmentLevels, "geometry segment levels", 8);
  if (geometrySegmentLevels.some(value => value > nt || nt % value !== 0)) {
    throw new Error("Inglis geometry segments must divide the fixed circumferential mesh divisions.");
  }
  if (domainHalfWidths.length < 1 || domainHalfWidths.some((value,index) =>
    !Number.isFinite(value) || value <= 1.1 * a || (index > 0 && value <= domainHalfWidths[index-1]))) {
    throw new Error("Inglis domain half-widths must be strictly increasing and greater than the hole semi-major axis.");
  }
  validateIncreasing(circumferentialLevels, "circumferential resolution levels", 8);
  if (circumferentialLevels.some(value => value % 8 !== 0)) {
    throw new Error("Inglis circumferential resolution levels must be multiples of 8.");
  }
  validateIncreasing(radialLevels, "radial resolution levels", 6);
  if (!Number.isSafeInteger(maxDegreesOfFreedom) || maxDegreesOfFreedom < 2 || maxDegreesOfFreedom % 2 !== 0) {
    throw new Error("Inglis geometry/domain study has invalid solver limits.");
  }

  const cases: Q4InglisGeometryDomainCase[] = [];
  const run = (
    family: Q4InglisGeometryDomainCase["family"],
    geometrySegments: number,
    circumferentialDivisions: number,
    radialDivisions: number,
    halfWidth: number
  ) => {
    const comparison = runQ4InglisAdaptiveComparison({
      semiMajorAxis: a, semiMinorAxis: b, halfWidth,
      farFieldStress, E, nu, thickness,
      circumferentialDivisions, radialDivisions, geometrySegments, nearHoleLayerOffsets,
      maxCycles, maxDegreesOfFreedom, sampleOffsets: [0.1*a, 0.25*a, 0.5*a]
    });
    const row: Q4InglisAdaptiveRow = comparison.rows[0];
    const offApexErrors = row.samples
      .filter(sample => sample.targetX - a >= 0.1 * a - 1e-12 * Math.max(1, a))
      .map(sample => sample.normalizedAbsoluteError);
    if (offApexErrors.length !== 3 || offApexErrors.some(error => !Number.isFinite(error))) {
      throw new Error("Inglis controlled study requires three finite off-apex stress samples at offsets >= 0.1a.");
    }
    cases.push({
      family, geometrySegments, circumferentialDivisions, radialDivisions, halfWidth,
      nodes: row.nodes, elements: row.elements,
      solverDofs: row.dofs, nodalDofs: row.nodalDofs,
      cyclesCompleted: row.cyclesCompleted, stopReason: row.stopReason,
      relativeResidual: row.relativeResidual, forceBalanceRelative: row.forceBalanceRelative,
      apexStressConcentration: row.apexStressConcentration,
      apexNormalizedError: row.apexNormalizedError,
      nearApexGradientNormalizedError: row.nearApexGradient.normalizedAbsoluteError,
      offApexSampleCount: offApexErrors.length,
      offApexRmsNormalizedError: Math.sqrt(offApexErrors.reduce((sum, error) => sum + error * error, 0) / offApexErrors.length),
      offApexMaximumNormalizedError: Math.max(...offApexErrors),
      rmsNormalizedError: row.rmsNormalizedError,
      maximumNormalizedError: row.maximumNormalizedError
    });
  };

  // Same node/element topology; only the polygonal representation of the hole changes.
  for (const segments of geometrySegmentLevels) run("geometry-approximation", segments, nt, nr, baseHalfWidth);
  // Same near-hole mesh; only the far-field square boundary moves.
  for (const width of domainHalfWidths) run("finite-domain", nt, nt, nr, width);
  // Hold radial layers fixed; vary only circumferential resolution.
  const fixedDiscretizationGeometrySegments = 8;
  for (const divisions of circumferentialLevels) {
    run("circumferential-discretization", fixedDiscretizationGeometrySegments, divisions,
      nr, baseHalfWidth);
  }
  // Hold circumferential divisions fixed; vary only radial layers.
  for (const layers of radialLevels) {
    run("radial-discretization", fixedDiscretizationGeometrySegments, nt,
      layers, baseHalfWidth);
  }

  return {
    schemaVersion: 5,
    controlledFactors: {
      geometryApproximation: "Fixed base Q4 node/element topology, radial layers, outer square, five physical near-hole radial layers and physical inputs; no adaptive refinement is performed (cycle zero). Vary only the number of straight polygon segments representing the elliptical boundary. Intermediate boundary nodes lie on each polygon chord.",
      finiteDomain: "Fixed base local mesh resolution, first three physical near-hole radial layers and exact boundary segmentation; no adaptive refinement is performed (cycle zero). Vary only the square half-width and its remote-displacement boundary.",
      circumferentialDiscretization: "Fixed physical geometry, outer square, radial layers, five physical near-hole layers and 8-segment polygonal ellipse boundary; no adaptive refinement is performed (cycle zero). Vary only circumferential Q4 mesh resolution.",
      radialDiscretization: "Fixed physical geometry, outer square, circumferential divisions, first three physical near-hole layers and 8-segment polygonal ellipse boundary; no adaptive refinement is performed (cycle zero). Vary only radial Q4 mesh resolution."
    },
    fixedPhysics: {
      semiMajorAxis: a, semiMinorAxis: b, farFieldStress, E, nu, thickness, nearHoleLayerOffsets: [...nearHoleLayerOffsets],
      solver: "sparse-IC0-PCG", maxCycles, maxDegreesOfFreedom
    },
    cases,
    interpretation: [
      "The three families are orthogonal experiments; compare cases only within a family, not across families as if all settings were identical.",
      "The geometry family reports the base mesh without adaptive refinement; node count and element connectivity must be identical while only the polygonal hole boundary changes.",
      "The finite-domain family holds the five near-hole radial layers at fixed physical distances and isolates sensitivity to the finite square and affine remote-displacement boundary relative to the infinite-plate Inglis reference.",
      "The circumferential family varies only circumferential divisions while radial layers, domain and the 8-segment polygonal boundary remain fixed.",
      "The radial family varies only radial layers while circumferential divisions, domain and the 8-segment polygonal boundary remain fixed.",
      "Each case reports actual solver DOFs, base node/element counts, zero adaptive cycles, stop reason, PCG residual, force balance, corner-sensitive apex diagnostics and off-apex field errors; DOF caps are ceilings, not prescribed equal budgets.",
      "The ellipse is represented by straight-sided facets. The exact apex is a polygon corner, where the continuum stress may be singular; apex stress and the secant starting at the apex are diagnostic only and must not be used as convergence metrics.",
      "Off-apex RMS and maximum errors use exactly three fixed physical points at x=a+0.1a, a+0.25a and a+0.5a; these are the primary field-comparison metrics for the straight-sided geometry families.",
      "The exact ellipse boundary is not represented by curved isoparametric elements. Polygon refinement is a geometry sensitivity study, not a guarantee of smooth-boundary stress convergence.",
      "This is a diagnostic sensitivity study, not proof of convergence, a certified error bound, experimental validation or a universal ranking of mesh strategies."
    ]
  };
}
