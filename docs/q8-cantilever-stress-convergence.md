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
- A mesh-independent physical quadrature overlay uses 8 by 4 subcells over 0.2L <= x <= 0.8L and |y| <= 0.4H. The primary rule uses 5 by 5 Gauss points per subcell (800 points). A second 3 by 3 evaluation on the same partition (288 points) isolates quadrature-order sensitivity. A third evaluation retains the 5 by 5 rule but changes the partition to 7 by 5 subcells (875 points), isolating sensitivity to overlay subcell boundaries. A fourth evaluation retains the 8 by 4 partition and 5 by 5 rule but narrows the longitudinal interval to 0.25L..0.75L (800 points), isolating sensitivity to the excluded end strips. The raw estimates are exposed as `integratedStressRelativeL2Error3x3`, `integratedStressRelativeL2Error5x5`, `integratedStressRelativeL2Error5x5Partition7x5`, and `integratedStressRelativeL2Error5x5CentralRegion`. `stressOverlayPartitionRelativeDifference` is the relative difference between the 8x4 and 7x5 estimates. `stressOverlayEndStripRelativeDifference` compares the primary 0.2L..0.8L estimate with the narrower 0.25L..0.75L estimate; the narrower-region raw value is retained in `integratedStressRelativeL2Error5x5CentralRegion`. `stressOverlayQuadratureRelativeDifference` reports the relative difference between the 5x5 and 3x3 rules on the 8x4 partition. The primary `integratedStressRelativeL2Error` remains the 8x4/5x5 estimate. Fixed overlay subcells need not align with every mesh element boundary, so none of these rules is claimed to integrate the piecewise finite-element stress field exactly. All three differences are sensitivity diagnostics, not certified integration errors.
- Signed sigma_xx, sigma_yy, and tau_xy are retained. The tensor contraction is `delta_sigma_xx^2 + delta_sigma_yy^2 + 2*delta_tau_xy^2`; von Mises alone is not used as the convergence metric.
- `pointStressRelativeL2Error` is the tensor-normalized error at the 12 fixed physical points.
- `integratedStressRelativeL2Error` is the overlay-integrated tensor L2 error relative to the semi-analytical field.
- `interMeshStressRelativeL2Difference` compares consecutive meshes at the same 800 physical quadrature points, not at equal Gauss-point indices. `stressOverlayQuadratureRelativeDifference` compares the 5x5 and 3x3 composite rules on the 8x4 partition. `stressOverlayPartitionRelativeDifference` compares the 8x4 and 7x5 partitions at the same 5x5 rule. `stressOverlayEndStripRelativeDifference` compares two longitudinal regions at the same 8x4/5x5 rule. The row reports point counts separately: 800 primary points, 288 quadrature-order sensitivity points, and 875 partition-sensitivity points.
- `stressObservedOrderFromPrevious` is computed from successive integrated errors and the reported geometric-mean refinement ratio. It is diagnostic, not proof of an asymptotic regime.

The displacement and stress observed orders are separate quantities. Each row also reports `refinementRatioXFromPrevious` and `refinementRatioYFromPrevious`; scalar observed orders are suppressed for non-proportional refinement. No universal pass threshold is encoded; tolerances require review of the resulting multi-level evidence, quadrature sensitivity, residuals, equilibrium and mapping residuals.

## Default mesh sequence and resource cap

The default sequence is 6×2, 12×4, 24×8 and 36×12 Q8 elements. It provides four levels while keeping the finest structured mesh at 1,393 nodes / 2,786 nodal DOFs, below the study's 4,000-DOF cap. Both directional refinement ratios are reported. A scalar observed order is emitted only when the two axes are refined by the same ratio; otherwise the order is null to avoid masking anisotropic refinement effects. The geometric-mean ratio remains a compact mesh-size diagnostic, not a substitute for directional information. The 8×4/5×5 overlay is primary; the 3×3 comparison exposes quadrature-order sensitivity, the 7×5/5×5 comparison exposes sensitivity to overlay partition boundaries, and the narrower 0.25L..0.75L region exposes sensitivity to end-strip exclusion. These remain diagnostics rather than certified integration-error bounds.

## Reproducing the numerical evidence

Run locally from the repository root:

```bash
RUN_Q8_CANTILEVER_STRESS_EVIDENCE=1 npx vitest run src/fem/benchmarks/q8-cantilever.test.ts --reporter=verbose --no-color
```

The test prints one line prefixed with `Q8_CANTILEVER_STRESS_JSON`, containing the four mesh levels, fixed physical stress samples, all three raw overlay error estimates, all three sensitivity differences, inter-mesh field differences, observed-order diagnostics, equilibrium and solver residuals. The dedicated Actions workflow extracts that line to `q8-cantilever-stress.json` and retains the full log.

## Limitations and next evidence gates

1. The Airy/Saint-Venant field is approximate and should not be interpreted as an exact global 2D reference.
2. The selected interior region and point set are fixed protocol choices; a sensitivity study of excluded end strips and sample placement remains useful.
3. Four levels permit an observed-order diagnostic but do not by themselves establish asymptotic convergence.
4. The opt-in evidence test emits a schema-version-3 JSON record; the dedicated GitHub Actions workflow stores that JSON and its execution log as a 90-day artifact. No numerical study result or pass/fail conclusion is implied by this implementation document.
5. A separate analytical/manufactured 2D elasticity reference and an independent solver comparison would strengthen validation.
6. Zienkiewicz–Zhu superconvergent patch recovery remains a separate future a-posteriori estimator; it is not substituted for direct displacement-based physical-point stress evaluation here.
