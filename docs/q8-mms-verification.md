# Q8 manufactured-solution verification (MMS)

**Implementation:** `src/fem/benchmarks/q8-mms.ts`, `src/fem/benchmarks/q8-mms.test.ts`  
**Automation:** `.github/workflows/q8-cantilever-stress-evidence.yml`  
**Purpose:** independent verification of the Q8 plane-stress and plane-strain displacement/stress implementation against an exact smooth elasticity field.

## Manufactured field

Let

`φ(x,y)=A Re((x+i y)^5)=A(x^5-10x^3y^2+5xy^4)`

and define a manufactured displacement by adding a quadratic enrichment to its gradient:

`u_x=A(5x^4-30x^2y^2+5y^4)+B x^2`

`u_y=A(-20x^3y+20xy^3)+C y^2`

The potential is harmonic, so `Δφ=0`; its gradient is the zero-body-force part of the solution. The quadratic enrichment uses `B=4A` and `C=4A`. Its constant body-force density is derived analytically from the selected constitutive matrix `D`: `b_x=-2 B D_11`, `b_y=-2 C D_22`. The same exact displacement is prescribed on all four boundaries; the nonzero constant body force is integrated elementwise and interior degrees of freedom are solved by the FEM model. This verifies the Q8 body-force assembly path as well as the displacement-to-strain/stress path.

For plane stress, the exact stress is evaluated from the full enriched strain through the plane-stress constitutive matrix. With `S=EA/(1+ν)`, the harmonic part is `σ_xx^h=S(20x^3-60xy^2)`, `σ_yy^h=-σ_xx^h`, `τ_xy^h=S(-60x^2y+20y^3)`. The quadratic enrichment adds `σ_xx^q=2E(Bx+νCy)/(1-ν²)` and `σ_yy^q=2E(νBx+Cy)/(1-ν²)`; it adds no shear stress. Plane-strain exact stress is likewise computed from the same exact strain and the plane-strain constitutive matrix.

The implementation uses A=1e-7, B=4A, C=4A, E=200 GPa, nu=0.3, thickness=0.1 and a unit square domain. The amplitude keeps the displacements and stresses in a numerically useful range; it does not change the linear verification problem.

## Numerical integration and error

Displacement, constitutive strain-energy and tensor stress errors are integrated element-by-element using each element's own Gauss points and Jacobian. This avoids evaluating a discontinuous inter-element stress field through an arbitrary first-containing-element overlay. The 7×7 rule is the primary error norm; 3×3 is retained as a quadrature sensitivity diagnostic.

The tensor contraction is:

`(Δσ_xx)^2+(Δσ_yy)^2+2(Δτ_xy)^2`

The relative stress L2 error is the square root of the integrated tensor error divided by the integrated exact tensor norm. It is not replaced by a von Mises-only measure.

## Mesh sequence and evidence

The default five-level sequence is 4×4, 8×8, 12×12, 16×16 and 24×24 Q8 elements for both plane stress and plane strain. The solver uses 3×3 element stiffness integration; displacement, strain-energy and stress error norms are evaluated independently with 7×7 and 3×3 rules. Each row records:

- mesh dimensions, node/element counts and nodal/solver DOFs, plus the exact constant `bodyForceX` and `bodyForceY` values used by the formulation;
- displacement, strain-energy and relative tensor stress errors for both error-integration rules and their quadrature sensitivity;
- pairwise observed displacement, strain-energy and stress orders (only for proportional refinement);
- force and moment balance, solver relative residual and free-DOF residual;
- maximum inverse-mapping residual, minimum sampled Jacobian determinant and elapsed solve time.

A multi-level log-log fit is descriptive. It does not certify asymptotic convergence or provide a GCI by itself. The sequence is intended to expose the actual numerical trend; no universal acceptance threshold is hard-coded.

## Reproduction

From the repository root:

```bash
RUN_Q8_MMS_STRESS_EVIDENCE=1 npx vitest run src/fem/benchmarks/q8-mms.test.ts --reporter=verbose --no-color
```

The opt-in test emits a line prefixed `Q8_MMS_STRESS_JSON`. The dedicated GitHub Actions workflow runs it alongside the six-level cantilever stress study, extracts the JSON and retains the complete log and evidence files as a 90-day artifact.

## Scope and limitations

- This is a verification test for the implemented Q8 plane-stress equations and stress recovery under a smooth manufactured field; it is not experimental validation.
- Exact Dirichlet data are applied on the entire boundary. This isolates the interior approximation from uncertain physical boundary loading.
- The field is polynomial and smooth; it does not test singular stress fields, contact, plasticity, curved geometry or distorted-element robustness.
- The 7×7 integration rule is the reported primary norm. The 3×3 comparison measures sensitivity; neither is assumed exact without numerical quadrature evidence.
- Passing this MMS does not establish that the separate cantilever's approximate Airy/Saint-Venant reference is an exact global solution.


## Distorted-mesh extension

The regular-grid study is the reference family, not evidence of general distorted-mesh robustness. A separate family named `bilinear-angular-checkerboard` is now defined for the Q8 MMS study.

- The physical unit-square boundary remains fixed.
- Interior corner nodes receive deterministic offsets proportional to the local element spacing, with a vertex offset amplitude eK/h = 0.10 at every refinement level (equivalent to the canonical angular parameter δx = δy = 0.20).
- Every midside node is reset to the exact midpoint of its two physical corner nodes. The test therefore uses straight sides and isolates angular/bilinear geometric distortion from curved-side and parasitic midside-node effects.
- The effective mesh size is `sqrt(area / elementCount)`; mesh-family convergence fits are never pooled.
- The row records minimum sampled determinant, minimum scaled Jacobian, maximum sampled Jacobian condition number and poor-element count, in addition to the existing equilibrium and solver diagnostics.
- The exact displacement is sampled at every Q8 node and reconstructed with the Q8 shape functions. This nodal interpolant is independently evaluated with 7×7 quadrature and compared against the exact field and the Galerkin FEM solution.
- The study reports separate displacement, strain-energy and tensor-stress interpolation errors and log-log fits, plus FEM-to-nodal-interpolant ratios. The stiffness matrix integration order is explicit in every study row (3×3 baseline or 5×5 sensitivity). These ratios are diagnostics only: the nodal interpolant is not the best approximation in the energy norm and the ratio is not a Céa constant or certified effectivity index.
- Each row also records the exact constant body-force components `bodyForceX` and `bodyForceY` for the selected formulation.
- The checkerboard distorted family is a project-defined deterministic proxy inspired by fixed-amplitude angular-distortion studies; it is not claimed to reproduce the exact canonical coordinate map in the GCEE paper.
- The seeded-random family applies independent x/y corner offsets bounded by ±0.06h, uses seed 20261202 and stable normalized-coordinate hashing, fixes the physical boundary and resets midsides to straight edge midpoints. It represents one reproducible realization, not a statistical random-mesh ensemble.

The test does **not** impose the regular-grid theoretical convergence rates on the distorted family. It first requires valid geometry, finite errors, solver convergence and equilibrium. The measured rates and monotonicity are reported as evidence and reviewed before any acceptance threshold is adopted.

The first automated test set uses 4×4, 8×8 and 12×12 meshes for both plane stress and plane strain. The opt-in evidence workflow runs a separate 3×3 versus 5×5 stiffness sensitivity on 8×8, 16×16 and 24×24 distorted meshes, plus a five-level affine-skew control (4×4 through 24×24) and the six-level distorted sequence (4×4, 8×8, 12×12, 16×16, 24×24, 32×32), storing separate `q8-mms-affine-skew.json` and `q8-mms-distorted-stress.json` artifacts. The same evidence workflow also runs the five-level seeded-random family (4×4 through 24×24) for both formulations and stores `q8-mms-random-distortion.json`. The random-family results are documented separately; multi-seed/amplitude ensembles, curved-side distortion, midside tangential offsets and Q9 comparison remain follow-up studies.


## Scale-aware global force balance

Q8 MMS rows report `forceBalanceReference` as the sum of magnitudes of independently applied load contributions (nodal loads, integrated body forces, edge tractions, and edge pressures). `forceBalanceRelative` is the absolute global force imbalance divided by that reference. This denominator is load-based and is intentionally distinct from the sparse linear-system relative residual. For the current MMS family, the body-force contribution is nonzero, so the relative metric is defined.
