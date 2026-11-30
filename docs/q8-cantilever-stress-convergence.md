# Q8 cantilever: physical-point stress convergence protocol

**Implementation:** `src/fem/q8-element.ts`, `src/fem/benchmarks/q8-cantilever.ts`, `src/fem/benchmarks/q8-cantilever.test.ts`, `.github/workflows/q8-cantilever-stress-evidence.yml`  
**Status:** implemented study protocol; numerical evidence must be generated and reviewed separately.

## Purpose

The existing Timoshenko tip-deflection comparison is retained as a one-dimensional displacement reference. It is not an exact solution of the complete two-dimensional elasticity problem. This protocol adds independent stress-recovery and mesh-convergence diagnostics; it does not replace the displacement QoI.

## Physical-point stress recovery

`evaluateQ8ElementStateAtPhysicalPoint` accepts one Q8 element, its material, its 16 nodal displacement components, and a physical coordinate `(x,y)`. It:

1. solves the inverse isoparametric map using damped Newton iterations;
2. checks the physical mapping residual and that the recovered natural coordinates lie in the reference square;
3. evaluates strain and stress from the displacement-based Q8 B matrix at the recovered natural coordinate;
4. returns stress, strain, determinant of the Jacobian, natural coordinates, requested physical coordinate and mapping residual.

It does not use the nearest Gauss point or extrapolated/averaged nodal stress. The benchmark retains all 12 fixed-point records with physical coordinates, containing element ID, natural coordinates, mapping residual, determinant and signed stress/reference components; the study row also reports the maximum inverse-map residual and minimum sampled determinant over both fixed and overlay samples. The routine is element-local; the benchmark locates the containing element and invokes it.

## Stress reference and sign convention

For a rectangular beam of length L, height H, thickness t, and downward end resultant P, x is measured from the clamp and y from the section centreline. The benchmark uses the Airy/Saint-Venant far-field approximation:

```text
sigma_xx(SV) = 12 P (L - x) y / (t H^3)
sigma_yy(SV) = 0
tau_xy(SV)   = -3 P / (2 t H) * (1 - 4 y^2 / H^2)
```

This is a semi-analytical far-field comparison, not an exact solution satisfying the complete clamped-end and loaded-end boundary conditions. The clamp and loaded-end boundary layers are therefore excluded from stress acceptance metrics. Peak stress at a clamp corner is not a convergence target.

## Physical sampling and norms

- Twelve fixed physical points: x/L in {0.23, 0.47, 0.73} and y/H in {-0.37, -0.13, 0.13, 0.37}, where y is measured from the section centreline.
- A mesh-independent physical quadrature overlay uses 8 by 4 subcells over 0.2L <= x <= 0.8L and |y| <= 0.4H. The primary rule uses 5 by 5 Gauss points per subcell (800 points). Quadrature-order sensitivity is evaluated at 3×3 (288 points), 7×7 (1,568 points), and 9×9 (2,592 points), all on the same 8×4 partition. Partition-density sensitivity at fixed 5×5 Gauss order is evaluated on 4×2 (200 points), 7×5 (875 points), 16×8 (3,200 points), and 32×16 (12,800 points) partitions. A half-cell phase shift in both directions is also evaluated on the same nominal 8×4 coverage; clipped boundary cells create 9×5 physical subcells (1,125 points) while preserving the complete integration region. The primary 8×4 partition is 800 points. Longitudinal region sensitivity retains the 8×4 partition and 5×5 rule but narrows the interval to 0.25L..0.75L and 0.30L..0.70L (800 points each). The raw estimates are exposed as `integratedStressRelativeL2Error3x3`, `integratedStressRelativeL2Error5x5`, `integratedStressRelativeL2Error7x7`, `integratedStressRelativeL2Error9x9`, `integratedStressRelativeL2Error5x5Partition4x2`, `integratedStressRelativeL2Error5x5Partition7x5`, `integratedStressRelativeL2Error5x5Partition16x8`, `integratedStressRelativeL2Error5x5Partition32x16`, `integratedStressRelativeL2Error5x5PhaseShifted`, `integratedStressRelativeL2Error5x5CentralRegion`, and `integratedStressRelativeL2Error5x5CoreRegion`. `stressOverlayPartitionRelativeDifference` is the relative difference between the 8x4 and 7x5 estimates. `stressOverlayEndStripRelativeDifference` compares the primary 0.2L..0.8L estimate with the narrower 0.25L..0.75L estimate; the narrower-region raw value is retained in `integratedStressRelativeL2Error5x5CentralRegion`. `stressOverlayQuadratureRelativeDifference`, `stressOverlayQuadrature7x7RelativeDifference`, and `stressOverlayQuadrature9x9RelativeDifference` compare the 5×5 primary estimate with the 3×3, 7×7 and 9×9 estimates, respectively. `stressOverlayPartitionDensityRelativeDifference` compares the coarsest 4×2 and densest 32×16 partitions. `stressOverlayPhaseShiftRelativeDifference` compares the primary aligned 8×4 overlay with the half-cell-shifted coverage. The primary `integratedStressRelativeL2Error` remains the 8×4/5×5 estimate. Fixed overlay subcells need not align with every mesh element boundary, so none of these rules is claimed to integrate the piecewise finite-element stress field exactly. All three differences are sensitivity diagnostics, not certified integration errors.
- Signed sigma_xx, sigma_yy, and tau_xy are retained. The tensor contraction is `delta_sigma_xx^2 + delta_sigma_yy^2 + 2*delta_tau_xy^2`; von Mises alone is not used as the convergence metric.
- `pointStressRelativeL2Error` is the tensor-normalized error at the 12 fixed physical points.
- `integratedStressRelativeL2Error` is the overlay-integrated tensor L2 error relative to the semi-analytical field.
- `interMeshStressRelativeL2Difference` compares consecutive meshes at the same 800 physical quadrature points, not at equal Gauss-point indices. `stressOverlayQuadratureRelativeDifference` compares the 5x5 and 3x3 composite rules on the 8x4 partition. `stressOverlayPartitionRelativeDifference` compares the 8x4 and 7x5 partitions at the same 5x5 rule. `stressOverlayEndStripRelativeDifference` compares two longitudinal regions at the same 8x4/5x5 rule. The row reports point counts separately: 800 primary points, 288 quadrature-order sensitivity points, and 875 partition-sensitivity points.
- `stressObservedOrderFromPrevious` is computed from successive integrated errors and the reported geometric-mean refinement ratio. It is diagnostic, not proof of an asymptotic regime.

The study emits a six-level log-log least-squares fit for stress error and displacement error. It reports fitted order, coefficient, R-squared, monotonic-decrease flag and a descriptive `asymptoticCandidate`; this fit is a trend diagnostic, not a GCI estimate or an automatic pass/fail test. The fit uses the effective element-area length scale, and the default family preserves element aspect ratio. A separate three-grid GCI diagnostic is now computed only on the nested geometrically similar triplet 6×2, 12×4 and 24×8 (constant refinement ratio r=2). It is applied to numerical tip deflection and the signed σxx value at the fixed physical point x/L=0.47, y/H=0.13 from the section centreline. The calculation reports apparent order, extrapolated value, fine/medium grid GCI percentages and the asymptotic consistency ratio. GCI is withheld unless all three grids are present, values are finite and nonzero, successive differences are monotone and the apparent order is positive. An asymptotic-ratio proximity flag is diagnostic only. The tip-deflection GCI concerns discretization uncertainty in the computed QoI; it does not make the Timoshenko beam approximation an exact 2D reference. The stress-point GCI concerns the numerical point stress, not the Airy/Saint-Venant reference error.

The displacement and stress observed orders are separate quantities. Each row also reports `refinementRatioXFromPrevious` and `refinementRatioYFromPrevious`; scalar observed orders are suppressed for non-proportional refinement. No universal pass threshold is encoded; tolerances require review of the resulting multi-level evidence, quadrature sensitivity, residuals, equilibrium and mapping residuals.

## Default mesh sequence and resource cap

The default sequence is 6×2, 9×3, 12×4, 18×6, 24×8 and 36×12 Q8 elements. It provides six levels. A separate directional study also evaluates the requested 2×6, 4×12, 8×20, 8×24 and 12×30 sequence, interpreted as (divisionsY×divisionsX) and therefore stored as (divisionsX, divisionsY) = (6,2), (12,4), (20,8), (24,8), (30,12). This sequence is not merged into the proportional family: scalar observed order is suppressed for any transition whose X and Y refinement ratios differ. The proportional family keeps the finest structured mesh at 1,393 nodes / 2,786 nodal DOFs, below the study's 4,000-DOF cap. Both directional refinement ratios are reported. A scalar observed order is emitted only when the two axes are refined by the same ratio; otherwise the order is null to avoid masking anisotropic refinement effects. The geometric-mean ratio remains a compact mesh-size diagnostic, not a substitute for directional information. The 8×4/5×5 overlay is primary; the 3×3 comparison exposes quadrature-order sensitivity, the 7×5/5×5 comparison exposes sensitivity to overlay partition boundaries, and the narrower 0.25L..0.75L region exposes sensitivity to end-strip exclusion. These remain diagnostics rather than certified integration-error bounds.

## Reproducing the numerical evidence

Run locally from the repository root:

```bash
RUN_Q8_CANTILEVER_STRESS_EVIDENCE=1 npx vitest run src/fem/benchmarks/q8-cantilever.test.ts --reporter=verbose --no-color
```

The test prints one line prefixed with `Q8_CANTILEVER_STRESS_JSON`, containing six proportional mesh levels, the separate requested directional mesh sequence, fixed physical stress samples, raw overlay error estimates for all quadrature and partition variants, region sensitivities, inter-mesh field differences, observed-order diagnostics, equilibrium and solver residuals. The dedicated Actions workflow extracts that line to `q8-cantilever-stress.json` and retains the full log.

## Limitations and next evidence gates

1. The Airy/Saint-Venant field is approximate and should not be interpreted as an exact global 2D reference.
2. The selected interior point set and regions remain protocol choices; region sensitivity is measured but does not remove reference-model uncertainty.
3. Six levels improve observed-order and regression diagnostics but do not by themselves establish asymptotic convergence; monotonicity, fit quality and an independent exact/manufactured reference remain necessary.
4. The opt-in evidence test emits a schema-version-7 JSON record; the dedicated GitHub Actions workflow stores that JSON and its execution log as a 90-day artifact. No numerical study result or pass/fail conclusion is implied by this implementation document.
5. The Q8 MMS verification study is implemented separately in `src/fem/benchmarks/q8-mms.ts` and is emitted by the same dedicated workflow. It complements, but does not replace, the cantilever engineering benchmark. Independent solver comparison and experimental validation remain open gates.
6. Zienkiewicz–Zhu superconvergent patch recovery remains a separate future a-posteriori estimator; it is not substituted for direct displacement-based physical-point stress evaluation here.
7. The fixed overlay is a composite physical sampling/integration diagnostic and is deliberately not claimed to integrate the discontinuous piecewise-FE stress field exactly. The MMS norm is integrated element-by-element and provides the independent exact-field verification.
