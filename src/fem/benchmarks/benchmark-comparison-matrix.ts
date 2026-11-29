/**
 * Problem-specific benchmark metadata. Unlike quantities of interest are
 * intentionally not collapsed into a universal score.
 */
export type BenchmarkFamilyId = "kirsch-circular-hole" | "inglis-elliptical-hole"
  | "l-shape-reentrant-corner" | "two-material-interface-patch";
export type AdaptiveComparisonStatus =
  | "multi-cycle-global-vs-critical-zone"
  | "not-yet-implemented"
  | "not-applicable-to-patch-test";
export type BenchmarkComparisonDefinition = {
  id: BenchmarkFamilyId;
  title: string;
  formulationEvidence: readonly string[];
  quantityOfInterest: string;
  independentReference: string;
  adaptiveComparison: AdaptiveComparisonStatus;
  fairComparisonRequirements: readonly string[];
  exclusions: readonly string[];
  validationClass: "analytical-reference-diagnostic" | "asymptotic-diagnostic" | "manufactured-patch-verification";
};
export const BENCHMARK_COMPARISON_MATRIX: readonly BenchmarkComparisonDefinition[] = [
  {
    id: "kirsch-circular-hole",
    title: "Finite plate with circular hole (Kirsch)",
    formulationEvidence: ["Q4 plane stress", "sparse IC(0)-PCG"],
    quantityOfInterest: "SPR-recovered hoop stress at fixed physical ring coordinates; RMS and maximum relative error.",
    independentReference: "Infinite-plate Kirsch analytical stress field evaluated at the same physical coordinates.",
    adaptiveComparison: "multi-cycle-global-vs-critical-zone",
    fairComparisonRequirements: [
      "Identical finite geometry, material, thickness, loading, supports and physical sample coordinates.",
      "Report achieved DOFs and fractional DOF gap; nearest-DOF pairing is not exact budget matching.",
      "Keep global Dörfler as default and critical-zone weighting opt-in."
    ],
    exclusions: [
      "Infinite-plate field is not the exact solution of the finite, faceted-hole model.",
      "SPR/equilibrium-jump indicator is heuristic, not a certified error bound.",
      "No universal adaptive-over-uniform or critical-zone superiority is inferred."
    ],
    validationClass: "analytical-reference-diagnostic"
  },
  {
    id: "inglis-elliptical-hole",
    title: "Finite plate with elliptical hole (Inglis/Oore)",
    formulationEvidence: ["Q4 plane stress", "CST formulation cross-check", "multi-level mesh and domain sensitivity"],
    quantityOfInterest: "Major-axis sigma_yy recovered at exact fixed physical x=a+offset targets by inverse Q4 mapping; RMS normalized error and mapping residual.",
    independentReference: "Oore & Oore (2024), Eq. 37 major-axis analytical field for an infinite plate under remote y-tension.",
    adaptiveComparison: "multi-cycle-global-vs-critical-zone",
    fairComparisonRequirements: [
      "Pair global Dörfler and critical-zone strategies from the same base mesh at each mesh level and finite-domain size.",
      "Compare at least three increasing mesh resolutions and two increasing outer-domain sizes.",
      "Report measured first-layer edge length, achieved DOFs and their fractional gap, fixed physical QoI errors, inverse-mapping residuals and solver diagnostics.",
      "Measure domain sensitivity against the largest finite domain at the same mesh level; do not label it an infinite-domain solution."
    ],
    exclusions: [
      "The paired strategy comparison does not enforce equal DOF budgets or equal runtime.",
      "Finite square boundary, polygonal ellipse approximation and finite-element interpolation remain discrepancy sources; exact-point recovery removes nearest-Gauss location bias only.",
      "Q4/CST agreement is a formulation cross-check, not independent-software validation."
    ],
    validationClass: "analytical-reference-diagnostic"
  },
  {
    id: "l-shape-reentrant-corner",
    title: "270-degree L-shaped re-entrant corner",
    formulationEvidence: ["Q4 plane stress", "multi-level finite-radius sampling"],
    quantityOfInterest: "Maximum-principal stress along the 225-degree bisector at fixed nonzero radii; diagnostic radial stress-slope fit.",
    independentReference: "Williams asymptotic stress exponent lambda-1 = -0.4555162632 for a traction-free isotropic 270-degree wedge.",
    adaptiveComparison: "not-yet-implemented",
    fairComparisonRequirements: [
      "Compare stress only at identical nonzero physical radii, never at the singular corner.",
      "Keep domain, notch geometry, supports and loading identical across strategies.",
      "Report sampling offsets, mesh levels and fit interval."
    ],
    exclusions: [
      "The corner stress is singular; its peak is not a convergent finite QoI.",
      "Finite-domain loading may mix eigenmodes; the fitted slope is diagnostic, not pass/fail.",
      "No critical-zone adaptive benefit has been measured for this family."
    ],
    validationClass: "asymptotic-diagnostic"
  },
  {
    id: "two-material-interface-patch",
    title: "Perfectly bonded two-material interface patch",
    formulationEvidence: ["Q4 plane stress", "CST formulation cross-check"],
    quantityOfInterest: "Affine displacement error, interface normal/shear traction jump, piecewise sigma_xx and expected modulus ratio.",
    independentReference: "Exact manufactured affine plane-stress solution with continuous displacement and interface traction.",
    adaptiveComparison: "not-applicable-to-patch-test",
    fairComparisonRequirements: [
      "Retain a conforming interface aligned to element edges and the exact prescribed affine field.",
      "Check traction continuity and displacement compatibility separately from tangential stress.",
      "For nonuniform fields, first add an interface-aware estimator and independent non-patch reference."
    ],
    exclusions: [
      "Tangential sigma_xx is allowed to jump across the interface.",
      "Current patch test is not a stress-concentration or adaptive-efficiency benchmark.",
      "Current recovery/jump estimator excludes material interfaces; adaptive claims are unsupported."
    ],
    validationClass: "manufactured-patch-verification"
  }
] as const;
export function getBenchmarkComparisonDefinition(id: BenchmarkFamilyId): BenchmarkComparisonDefinition {
  const definition = BENCHMARK_COMPARISON_MATRIX.find(item => item.id === id);
  if (!definition) throw new Error(`Unknown benchmark family: ${id}`);
  return definition;
}
