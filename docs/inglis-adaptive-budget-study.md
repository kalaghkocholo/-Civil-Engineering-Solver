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


## Reproducible production evidence run

A manually triggered GitHub Actions workflow, `.github/workflows/inglis-benchmark.yml`, runs the six-case 3-mesh-level x 2-domain matrix with exact-point QoI recovery and stores the complete numerical output as the `inglis-adaptive-production-<commit>` artifact. The workflow exposes one or two adaptive cycles and a per-solve DOF cap (2,500–8,000). The default run is deliberately bounded; increase its settings only after reviewing runtime and solver diagnostics. Automated assertions gate the artifact on finite QoI errors, PCG relative residual <= 1e-9, normalized force balance < 1e-7 and inverse-mapping residual <= 1e-9. The artifact preserves all case rows and sample-level coordinates for later analysis. This is reproducible numerical evidence, not independent validation or a certified error bound.


## Achieved-DOF budget sweep

The separate runner `src/fem/benchmarks/q4-inglis-dof-budget-study.ts` varies the maximum allowed DOF ceiling for the same representative Inglis model. Each ceiling produces one actually solved global-Dörfler result and one critical-zone-weighted result. Repeated identical achieved meshes are deduplicated. A monotone one-to-one matcher maximizes the number of pairs within a declared fractional DOF-gap tolerance and, among those solutions, minimizes total gap.

The default production sweep uses a 32 x 8 circumferential/radial base mesh, half-width 6, two adaptive cycles, and ceilings [1500, 2000, 2500, 3000, 3500]. The workflow allows a larger maximum ceiling. Unmatched candidates remain in the JSON report. The method does not interpolate between meshes, does not guarantee an exact DOF match, and does not equate runtime or memory. Each candidate preserves per-target coordinates, analytical and FE stress values, normalized target errors and inverse-mapping residuals. Read each pair's achieved DOFs, cycle count, stop reason, solver diagnostics and QoI errors together.

Run it from GitHub Actions using **Inglis achieved-DOF budget sweep**. Start with two cycles and a maximum ceiling of 3500; increase the ceiling only after reviewing runtime and the artifact.
