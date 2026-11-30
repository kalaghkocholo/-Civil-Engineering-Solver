import { runQ4InglisAdaptiveComparison, type Q4InglisAdaptiveRow } from "./q4-inglis-adaptive";

export type Q4InglisGeometryDomainStudyOptions = {
  semiMajorAxis?: number;
  semiMinorAxis?: number;
  halfWidth?: number;
  farFieldStress?: number;
  E?: number;
  nu?: number;
  thickness?: number;
  maxCycles?: number;
  maxDegreesOfFreedom?: number;
  circumferentialDivisions?: number;
  radialDivisions?: number;
  geometrySegments?: number;
  geometrySegmentLevels?: number[];
  domainHalfWidths?: number[];
  discretizationLevels?: { circumferentialDivisions: number; radialDivisions: number }[];
};

export type Q4InglisGeometryDomainCase = {
  family: "geometry-approximation" | "finite-domain" | "discretization";
  geometrySegments: number;
  circumferentialDivisions: number;
  radialDivisions: number;
  halfWidth: number;
  solverDofs: number;
  nodalDofs: number;
  cyclesCompleted: number;
  stopReason: string;
  relativeResidual: number;
  forceBalanceRelative: number;
  apexStressConcentration: number;
  apexNormalizedError: number;
  nearApexGradientNormalizedError: number;
  rmsNormalizedError: number;
  maximumNormalizedError: number;
};

export type Q4InglisGeometryDomainStudy = {
  schemaVersion: 1;
  controlledFactors: {
    geometryApproximation: string;
    finiteDomain: string;
    discretization: string;
  };
  fixedPhysics: {
    semiMajorAxis: number;
    semiMinorAxis: number;
    farFieldStress: number;
    E: number;
    nu: number;
    thickness: number;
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
 * Three orthogonal mesh families:
 * 1) vary polygonal ellipse segments while keeping the Q4 topology fixed;
 * 2) vary the outer square while keeping the near-hole mesh fixed;
 * 3) vary mesh resolution with exact boundary segmentation and domain fixed.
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
  const nr = options.radialDivisions ?? 6;
  const geometrySegmentLevels = [...(options.geometrySegmentLevels ?? [8, 16, 32])];
  const domainHalfWidths = [...(options.domainHalfWidths ?? [4, 6, 8])];
  const discretizationLevels = [...(options.discretizationLevels ?? [
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 6 },
    { circumferentialDivisions: 32, radialDivisions: 8 }
  ])];
  const maxCycles = options.maxCycles ?? 1;
  const maxDegreesOfFreedom = options.maxDegreesOfFreedom ?? 2500;
  if (![a,b,baseHalfWidth,farFieldStress,E,nu,thickness].every(Number.isFinite)
    || a <= 0 || b <= 0 || b >= a || baseHalfWidth <= a || farFieldStress <= 0
    || E <= 0 || thickness <= 0 || nu <= -1 || nu >= 0.5) {
    throw new Error("Inglis geometry/domain study has invalid fixed physical inputs.");
  }
  if (!Number.isSafeInteger(nt) || nt < 8 || nt % 8 !== 0
    || !Number.isSafeInteger(nr) || nr < 2) {
    throw new Error("Inglis geometry/domain study has invalid base mesh resolution.");
  }
  validateIncreasing(geometrySegmentLevels, "geometry segment levels", 8);
  if (geometrySegmentLevels.some(value => value > nt || nt % value !== 0)) {
    throw new Error("Inglis geometry segments must divide the fixed circumferential mesh divisions.");
  }
  if (domainHalfWidths.length < 1 || domainHalfWidths.some((value,index) =>
    !Number.isFinite(value) || value <= a || (index > 0 && value <= domainHalfWidths[index-1]))) {
    throw new Error("Inglis domain half-widths must be strictly increasing and greater than the hole semi-major axis.");
  }
  if (discretizationLevels.length < 1 || discretizationLevels.some(level =>
    !Number.isSafeInteger(level.circumferentialDivisions) || level.circumferentialDivisions < 8
    || level.circumferentialDivisions % 8 !== 0 || !Number.isSafeInteger(level.radialDivisions)
    || level.radialDivisions < 2)) {
    throw new Error("Inglis discretization levels contain invalid mesh resolutions.");
  }
  if (!Number.isSafeInteger(maxCycles) || maxCycles < 1 || maxCycles > 5
    || !Number.isSafeInteger(maxDegreesOfFreedom) || maxDegreesOfFreedom < 2) {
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
      circumferentialDivisions, radialDivisions, geometrySegments,
      maxCycles, maxDegreesOfFreedom, sampleOffsets: [0.1*a, 0.25*a, 0.5*a]
    });
    const row: Q4InglisAdaptiveRow = comparison.rows[0];
    cases.push({
      family, geometrySegments, circumferentialDivisions, radialDivisions, halfWidth,
      solverDofs: row.dofs, nodalDofs: row.nodalDofs,
      cyclesCompleted: row.cyclesCompleted, stopReason: row.stopReason,
      relativeResidual: row.relativeResidual, forceBalanceRelative: row.forceBalanceRelative,
      apexStressConcentration: row.apexStressConcentration,
      apexNormalizedError: row.apexNormalizedError,
      nearApexGradientNormalizedError: row.nearApexGradient.normalizedAbsoluteError,
      rmsNormalizedError: row.rmsNormalizedError,
      maximumNormalizedError: row.maximumNormalizedError
    });
  };

  // Same node/element topology; only the polygonal representation of the hole changes.
  for (const segments of geometrySegmentLevels) run("geometry-approximation", segments, nt, nr, baseHalfWidth);
  // Same near-hole mesh; only the far-field square boundary moves.
  for (const width of domainHalfWidths) run("finite-domain", nt, nt, nr, width);
  // Exact polygonal boundary at each level; only the Q4 discretization is changed.
  for (const level of discretizationLevels) {
    run("discretization", level.circumferentialDivisions, level.circumferentialDivisions,
      level.radialDivisions, baseHalfWidth);
  }

  return {
    schemaVersion: 1,
    controlledFactors: {
      geometryApproximation: "Fixed Q4 node/element topology, radial layers, outer square and physical inputs; vary only the number of straight polygon segments representing the elliptical boundary. Intermediate boundary nodes lie on each polygon chord.",
      finiteDomain: "Fixed local mesh resolution and exact boundary segmentation; vary only the square half-width and its remote-displacement boundary.",
      discretization: "Fixed physical geometry, outer square and exact ellipse boundary segmentation at each level; vary circumferential and radial Q4 mesh resolution."
    },
    fixedPhysics: {
      semiMajorAxis: a, semiMinorAxis: b, farFieldStress, E, nu, thickness,
      solver: "sparse-IC0-PCG", maxCycles, maxDegreesOfFreedom
    },
    cases,
    interpretation: [
      "The three families are orthogonal experiments; compare cases only within a family, not across families as if all settings were identical.",
      "The geometry family keeps node count and element connectivity fixed while changing the polygonal hole boundary, separating geometric approximation from ordinary mesh refinement.",
      "The finite-domain family isolates sensitivity to the finite square and affine remote-displacement boundary relative to the infinite-plate Inglis reference.",
      "The discretization family fixes domain and exact polygonal boundary representation while changing the Q4 mesh resolution.",
      "Each case reports actual solver DOFs, achieved cycles, stop reason, PCG residual, force balance and apex/near-apex/field errors; DOF caps are ceilings, not prescribed equal budgets.",
      "The exact ellipse boundary is represented only at the finest selected polygon segmentation, not as a curved isoparametric boundary. Geometry error is therefore measured by controlled polygon refinement, not eliminated.",
      "This is a diagnostic sensitivity study, not proof of convergence, a certified error bound, experimental validation or a universal ranking of mesh strategies."
    ]
  };
}
