# Q8 cantilever: physical-point stress convergence protocol

**Implementation:** `src/fem/q8-element.ts`, `src/fem/benchmarks/q8-cantilever.ts`  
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

For a rectangular beam of length (L), height (H), thickness (t), and downward end resultant (P), let (x) be measured from the clamp and (y) from the section centreline. The benchmark uses the Airy/Saint-Venant far-field approximation

[
\sigma_{xx}^{SV}=\frac{12P(L-x)y}{tH^3},\qquad
\sigma_{yy}^{SV}=0,
]

[
\tau_{xy}^{SV}=-\frac{3P}{2tH}
\left(1-\frac{4y^2}{H^2}\right).
]

This is a semi-analytical far-field comparison, not an exact solution satisfying the complete clamped-end and loaded-end boundary conditions. The clamp and loaded-end boundary layers are therefore excluded from stress acceptance metrics. Peak stress at a clamp corner is not a convergence target.

## Physical sampling and norms

- Twelve fixed physical points: (x/L\in\{0.23,0.47,0.73\}) and (y/H\in\{-0.37,-0.13,0.13,0.37\}), where the transverse coordinate is centred.
- A mesh-independent physical quadrature overlay uses 8 by 4 subcells over (0.2L\le x\le0.8L), (|y|\le0.4H), with 5 by 5 Gauss points per subcell (800 points) as the primary result. A second 3 by 3 evaluation (288 points) is performed and the relative difference between the two integrated tensor-error values is reported as `stressOverlayQuadratureRelativeDifference`. Since fixed overlay subcells need not align with every mesh element boundary, neither rule is claimed to integrate the piecewise finite-element stress field exactly; this difference is a quadrature-sensitivity diagnostic, not a certified integration error.
- Signed (sigma_{xx}), (sigma_{yy}), and (	au_{xy}) are retained. The tensor contraction is (Delta\sigma:\Delta\sigma=\Delta\sigma_{xx}^2+\Delta\sigma_{yy}^2+2\Delta\tau_{xy}^2); von Mises alone is not used as the convergence metric.
- `pointStressRelativeL2Error` is the tensor-normalized error at the 12 fixed physical points.
- `integratedStressRelativeL2Error` is the overlay-integrated tensor (L_2) error relative to the semi-analytical field.
- `interMeshStressRelativeL2Difference` compares consecutive meshes at the same 800 physical quadrature points, not at equal Gauss-point indices. `stressOverlayQuadratureRelativeDifference` compares the 5×5 and 3×3 composite rules on each mesh.
- `stressObservedOrderFromPrevious` is computed from successive integrated errors and the reported geometric-mean refinement ratio. It is diagnostic, not proof of an asymptotic regime.

The displacement and stress observed orders are separate quantities. Each row also reports `refinementRatioXFromPrevious` and `refinementRatioYFromPrevious`; scalar observed orders are suppressed for non-proportional refinement. No universal pass threshold is encoded; tolerances require review of the resulting multi-level evidence, quadrature sensitivity, residuals, equilibrium and mapping residuals.

## Default mesh sequence and resource cap

The default sequence is 6×2, 12×4, 24×8 and 36×12 Q8 elements. It provides four levels while keeping the finest structured mesh at 1,825 nodes / 3,650 nodal DOFs, below the study's 4,000-DOF cap. Both directional refinement ratios are reported. A scalar observed order is emitted only when the two axes are refined by the same ratio; otherwise the order is null to avoid masking anisotropic refinement effects. The geometric-mean ratio remains a compact mesh-size diagnostic, not a substitute for directional information. The 5×5 overlay is primary and the 3×3 comparison exposes sensitivity to quadrature density; a separate overlay-partition sensitivity study remains advisable.

## Limitations and next evidence gates

1. The Airy/Saint-Venant field is approximate and should not be interpreted as an exact global 2D reference.
2. The selected interior region and point set are fixed protocol choices; a sensitivity study of excluded end strips and sample placement remains useful.
3. Four levels permit an observed-order diagnostic but do not by themselves establish asymptotic convergence.
4. No numerical study result or pass/fail conclusion is implied by this implementation document.
5. A separate analytical/manufactured 2D elasticity reference and an independent solver comparison would strengthen validation.
6. Zienkiewicz–Zhu superconvergent patch recovery remains a separate future a-posteriori estimator; it is not substituted for direct displacement-based physical-point stress evaluation here.
