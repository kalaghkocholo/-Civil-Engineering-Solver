# Inglis adaptive multi-level budget and domain study

**Implementation:** `src/fem/benchmarks/q4-inglis-adaptive-study.ts`

The study composes the paired adaptive experiment into a matrix of at least three strictly increasing mesh levels and at least two strictly increasing finite square-domain half-widths. At each matrix point, global Dörfler and tip-centered critical-zone weighting start from the same mesh and share the same material, remote affine displacement boundary conditions, solver settings and fixed major-axis stress targets.

## Reported quantities

- Mesh resolution: maximum physical edge length among elements in the first annular layer adjacent to the ellipse. This is a local measured indicator, not a global h theorem.
- Strategy comparison: achieved DOFs, fractional DOF gap, cycles, PCG residual/iterations, force balance, normalized RMS and maximum fixed-target stress errors, and inverse-mapping residuals for exact physical-point stress recovery.
- Domain sensitivity: absolute change in normalized RMS error relative to the largest finite half-width, matched by mesh level and strategy. The largest finite domain is only a comparison baseline, not an infinite-domain reference.
- Analytical reference: Oore & Oore (2024), Eq. 37, infinite-plate major-axis sigma_yy field.

## Interpretation limits

This is a controlled numerical experiment, not a certification exercise. The strategies are not forced to equal DOFs or runtime. The finite square, faceted ellipse and heuristic adaptive estimator remain sources of discrepancy. Exact-point recovery removes nearest-Gauss sampling-location bias, but it does not remove finite-element interpolation error, geometry approximation error or finite-domain effects. The measured local edge length and error trends do not establish asymptotic convergence or a certified error bound. No strategy is presumed superior.

Automated coverage uses three mesh levels and two finite domains with a deliberately small problem size. Production-scale runs should record their full returned case matrix before any engineering conclusion is drawn.
