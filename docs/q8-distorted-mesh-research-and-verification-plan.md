# Q8 distorted-mesh research and verification plan

**Research record:** Q8-DM-2026-12-01  
**Reviewed:** 2026-12-01  
**Applies to:** Q8 isoparametric serendipity quadrilaterals, 2D linear elasticity, plane stress and plane strain  
**Implementation baseline:** `f851b83a3de07fd8db84cfb1153b755b32db3e9a`  
**Governing process:** [Civil V&V and Qualification Plan](civil-verification-validation-qualification-plan.md)

## 1. Executive conclusion

Q8 is neither generally unreliable nor universally optimal on arbitrary quadrilateral meshes. Its approximation behaviour depends on the reference interpolation space, the physical element map and the way geometric distortion changes under refinement.

The central mathematical distinction is between:

- affine maps (including parallelogram elements), for which the classical approximation properties are substantially more favourable;
- general bilinear maps, which can pull physical polynomial fields into reference-space modes absent from the serendipity Q8 space;
- curved-side and midside-offset geometries, which introduce additional, distinct approximation channels.

The regular-grid MMS evidence already in Civil is therefore a baseline only. It must not be used to claim general distorted-mesh robustness.

## 2. Mathematical basis

The classical eight-node serendipity space on the reference square is

```text
S2 = span{1, xi, eta, xi*eta, xi^2, eta^2, xi^2*eta, xi*eta^2}
```

The complete biquadratic tensor-product space is

```text
Q2 = span{xi^i * eta^j : 0 <= i,j <= 2}
```

and additionally contains `xi^2*eta^2`.

For a general bilinear quadrilateral map,

```text
x = a0 + a1*xi + a2*eta + a3*xi*eta
y = b0 + b1*xi + b2*eta + b3*xi*eta
```

pullbacks of physical quadratic monomials can contain `xi^2*eta^2`. Since this mode is absent from classical Q8, exact reproduction of all such physical quadratics is not generally retained under non-affine angular distortion. This is a space/map interaction, not merely a low Jacobian-quality score.

A parallelogram is still an affine map. It may be visibly skewed, but that alone does not reproduce the same non-affine mechanism. Therefore affine-skew controls and bilinear-angular-distortion families must remain separate.

The approximation theory of Arnold, Boffi and Falk establishes the importance of the reference space under affine and bilinear transformations and demonstrates order degradation for serendipity spaces on quadrilateral mesh families. Lee and Bathe separately analyse angular and curved-edge distortions and compare Lagrangian and serendipity elements.

## 3. Recent research findings

### 3.1 Arnold, Boffi & Falk (2002)

**Approximation by Quadrilateral Finite Elements**, *Mathematics of Computation*, 71(239), 909–922.  
DOI: [10.1090/S0025-5718-02-01439-4](https://doi.org/10.1090/S0025-5718-02-01439-4)

This is the principal approximation-theory reference. It shows that approximation conditions for affine maps differ from those needed for bilinear maps and provides counterexamples demonstrating order degradation on quadrilateral meshes for serendipity and other spaces. It supports the decision not to transfer regular-grid Q8 rates to arbitrary quadrilateral families.

### 3.2 Lee & Bathe (1993)

**Effects of Element Distortions on the Performance of Isoparametric Elements**, *International Journal for Numerical Methods in Engineering*, 36, 3553–3576.  
DOI: [10.1002/nme.1620362009](https://doi.org/10.1002/nme.1620362009)

This study treats angular and curved-edge distortions as distinct mechanisms, analyses polynomial displacement reproduction and demonstrates stress-accuracy consequences in a plane-stress problem. It is a key reason to isolate distortion modes instead of creating one generic irregular mesh test.

### 3.3 Castellazzi (2026): Gram-Channel Error Estimator (GCEE)

**A Gram-matrix framework for geometry-induced interpolation errors in isoparametric finite elements**, *Finite Elements in Analysis and Design*, Volume 262, Article 104664.  
DOI: [10.1016/j.finel.2026.104664](https://doi.org/10.1016/j.finel.2026.104664)

The paper decomposes geometry-induced interpolation error into physical-monomial residual channels and combines them through an element-local Gram matrix. Its key Q8 explanation is the missing `xi^2*eta^2` mode under bilinear angular distortion. It reports selective robustness of Q9 for this angular map, while also showing that Q9 can lose an order under parasitic curved-side distortion.

**Critical scope limit:** GCEE is an a-priori interpolation-error framework. The paper explicitly leaves the a-posteriori counterpart, based on recovered derivatives of a computed solution, as open work. Its numerical connection to finite-element solution error is motivated and tested, but it is not a universally certified a-posteriori estimator. Civil must not label a future prototype as a certified error estimator.

**Date note:** the publisher page assigns the article to the December 2026 issue. The exact online-first date should be retained from the publisher metadata when the bibliography is refreshed; do not infer a more precise publication date from issue assignment alone.

### 3.4 Direct Serendipity (2022)

Arbogast, Tao & Wang, **Direct serendipity and mixed finite elements on convex quadrilaterals**, *Numerische Mathematik*, 150, 929–974.  
DOI: [10.1007/s00211-022-01274-3](https://doi.org/10.1007/s00211-022-01274-3)

The authors construct finite-element spaces directly on convex physical quadrilaterals, aiming for optimal approximation with minimal local dimension. This is a distinct element formulation, not a drop-in replacement for classical isoparametric Q8. It is a research candidate for a future element family.

### 3.5 Consistent GFEM for distorted meshes (2025)

**Consistent generalized finite element method: An accurate and robust mesh-based method even in distorted meshes**, *Engineering Analysis with Boundary Elements*, 171 (2025), Article 106084.  
DOI: [10.1016/j.enganabound.2024.106084](https://doi.org/10.1016/j.enganabound.2024.106084)

This work addresses both displacement approximation and domain integration. It uses enrichment functions and a consistent integration strategy motivated by the Hu–Washizu three-field variational principle. It reinforces that increasing quadrature order alone cannot repair a missing approximation mode.

### 3.6 Mesh-quality indicators (2023)

Sorgente et al., **A Survey of Indicators for Mesh Quality Assessment**, *Computer Graphics Forum* (2023).  
DOI: [10.1111/cgf.14779](https://doi.org/10.1111/cgf.14779)

The survey compares geometric and numerical mesh indicators. It supports a multi-indicator quality report and cautions against treating one shape scalar as a complete predictor of simulation accuracy.

### 3.7 MMS for elastostatics (2020)

Aycock, Rebelo & Craven, **Method of manufactured solutions code verification of elastostatic solid mechanics problems in a commercial finite element solver**, *Computers & Structures*, 229 (2020), Article 106175.  
DOI: [10.1016/j.compstruc.2019.106175](https://doi.org/10.1016/j.compstruc.2019.106175)

This provides a practical model for independent analytical derivation of manufactured displacement, strain, stress, body force and convergence evidence. Civil's current harmonic-potential MMS has zero body force; a second nonzero-body-force MMS is still needed to verify that load-assembly path.

### 3.8 SPR and stress recovery (1992)

Zienkiewicz & Zhu, **The superconvergent patch recovery and a posteriori error estimates**, Parts 1 and 2, *International Journal for Numerical Methods in Engineering*, 33 (1992).  
DOIs: [Part 1: 10.1002/nme.1620330702](https://doi.org/10.1002/nme.1620330702), [Part 2: 10.1002/nme.1620330703](https://doi.org/10.1002/nme.1620330703).

SPR is a recovery and estimation method whose effectiveness depends on the availability and behaviour of suitable sampling points. Raw integration-point stresses, extrapolated nodal stresses and recovered stresses must remain distinct data products. Q8 superconvergence assumptions must be tested on the actual mesh families; they must not be assumed for every Gauss point.

## 4. Practices observed in major FEM systems and research frameworks

This section records documented design practices, not a claim that one vendor's software is universally superior.

| System/framework | Documented approach relevant to this study | Civil design implication |
|---|---|---|
| Abaqus / SIMULIA | Distinguishes full and reduced integration element formulations, provides element verification and benchmark material, and documents limitations associated with distorted elements and reduced-integration modes. | Make element formulation and integration choice explicit; verify hourglass and distortion behaviour separately. |
| ANSYS Mechanical | PLANE183 is an eight-node quadratic 2D element with formulation-specific integration; ANSYS theory documentation warns that a one-element model with midside nodes and 2×2 integration can exhibit spurious zero-energy modes. | Never infer reduced-integration stability from a successful patch test alone. |
| COMSOL Multiphysics 6.4 | Exposes multiple quality measures, including skewness, maximum angle, volume/circumradius, volume/length, condition number, growth and curved skewness; supports mesh statistics and quality histograms. | Report a quality distribution and multiple metrics, not only minimum detJ. |
| MFEM | Separates finite-element spaces, element transformations and integration rules; supports tensor-product and serendipity spaces. | Keep interpolation space, geometry map, quadrature and assembly as separate components. |
| deal.II | Separates mappings from finite-element spaces and supports manifold-aware geometric mappings. | Future curved geometry must be represented by an explicit geometry/mapping layer, not by hidden node perturbations. |
| MOOSE / BISON | Use verification suites and distinguish code verification from solution verification and validation. | Keep MMS, benchmark solution verification and experimental validation as different evidence classes. |

Official documentation starting points:

- [Abaqus 2025 verification guide: basic element verification](https://docs.software.vt.edu/abaqusv2025/English/SIMACAEVERRefMap/simaver-c-basicelemover.htm)
- [ANSYS theory: numerical integration and quadrilateral points](https://ansyshelp.ansys.com/public/Views/Secured/corp/v242/en/ans_thry/thy_et1.html)
- [COMSOL 6.4: mesh element quality](https://doc.comsol.com/6.4/doc/com.comsol.help.comsol/comsol_ref_mesh.24.24.html)
- [COMSOL 6.4: mesh quality measures in API](https://doc.comsol.com/6.4/doc/com.comsol.help.comsol/comsol_api_mesh.49.026.html)
- [MFEM documentation](https://mfem.org/)
- [deal.II MappingManifold reference](https://dealii.org/9.2.0/doxygen/deal.II/classMappingManifold.html)
- [MOOSE framework documentation](https://mooseframework.inl.gov/)
- [ASME V&V 10-2019 (R2025)](https://www.asme.org/codes-standards/find-codes-standards/standard-for-verification-and-validation-in-computational-solid-mechanics/2019)

## 5. Recent books and standards for the project research library

1. Bathe, **Finite Element Procedures – En Plus**, Springer, catalogued in 2026. A supplement to the classic text, focusing on major developments in finite-element procedures. The publisher page has shown inconsistent release-status metadata, so verify availability and final publication metadata before treating the book as released. [Publisher page](https://link.springer.com/book/9783032103697)
2. Oberkampf & Roy, **Verification, Validation, and Uncertainty Quantification in Scientific Computing**, 2nd edition, Cambridge University Press, 2025. Particularly relevant for code verification, solution verification and credibility management. [Publisher page](https://www.cambridge.org/core/books/verification-validation-and-uncertainty-quantification-in-scientific-computing/475235AB4076DC5F1F4FBE96D9671AF7)
3. Kim, **Introduction to Nonlinear Finite Element Analysis**, 2nd edition, Springer, 2026. Useful for the later nonlinear mechanics roadmap. [Publisher page](https://link.springer.com/book/10.1007/978-3-032-09708-8)
4. Chouly, **Finite Element Approximation of Boundary Value Problems**, Birkhäuser/Springer, 2025 edition. Useful for approximation theory, boundary conditions and discretization error. [Publisher page](https://link.springer.com/book/10.1007/978-3-031-72530-2)
5. ASME **V&V 10-2019 (R2025)**, Standard for Verification and Validation in Computational Solid Mechanics. The standard is reaffirmed for 2025; this record does not claim Civil is certified or formally compliant. [ASME page](https://www.asme.org/codes-standards/find-codes-standards/standard-for-verification-and-validation-in-computational-solid-mechanics/2019)

## 6. Required mesh families

Each family must have its own results, fit and evidence record. Do not combine data from different families into one regression.

| ID | Family | What it isolates |
|---|---|---|
| A | Regular square grid | Baseline affine-map convergence |
| B | Affine skew/parallelogram grid | Orientation and affine skew without non-affine angular distortion |
| C | Fixed-amplitude bilinear angular/checkerboard grid | Q8 serendipity loss under a non-affine bilinear map |
| D | Controlled random interior-node perturbation | Robustness across a reproducible irregular family |
| E | Curved-side geometry | Physical curvature versus parasitic fixed-amplitude curvature |
| F | Tangential midside-node offset | Midside placement independent of corner angular distortion |

For family D, record the seed and dimensionless displacement distribution. Boundary geometry must remain fixed unless the test explicitly concerns curved boundaries. For family E, separate geometry-consistent curvature from parasitic waviness; the two have different scaling under refinement. For family F, do not reset midside nodes to edge midpoints because their offset is the independent variable.

## 7. Error measures and numerical diagnostics

For each formulation and family, record:

- relative displacement (L_2) error;
- constitutive strain-energy norm error;
- full tensor stress (L_2) error, with the shear contraction (2Delta	au_{xy}^2);
- pairwise observed orders and a descriptive log-log least-squares fit;
- monotonicity and (R^2), without claiming asymptotic convergence from the fit alone;
- (h_{mathrm{eff}}=sqrt{A_Omega/N_e}), and optionally (h_{max});
- element count, node count and solver DOFs;
- minimum sampled determinant and certified Jacobian status;
- minimum scaled Jacobian and maximum sampled mapping-Jacobian condition number;
- poor-element count and determinant distribution;
- force/moment balance, solver residual and free-DOF residual;
- elapsed time and integration settings.

Do not substitute von Mises stress error for a tensor norm. Do not use relative error alone where the exact reference quantity is near zero.

### Quadrature is a separate error axis

- Current Q8 stiffness baseline: 3×3.
- Planned stiffness sensitivity: a separate 5×5 solve on the same mesh and physical model.
- Current primary error-norm integration: 7×7.
- Current norm sensitivity diagnostic: 3×3.

The 7×7 norm does not mean the stiffness matrix was integrated with 7×7. A difference between 3×3 and 5×5 stiffness solutions is a formulation/integration sensitivity; a difference between 3×3 and 7×7 error norms for one solution is post-processing quadrature sensitivity. These must never be conflated.

## 8. Civil implementation and evidence status

### Existing verified baseline

- Q8 multi-element Patch Test is implemented.
- Q8 solver path is routed through Solver Contract v1.
- Q8 MMS supports plane stress and plane strain.
- Regular-grid five-level MMS evidence is available at commit `f851b83a3de07fd8db84cfb1153b755b32db3e9a`.
- Dedicated evidence workflow: [run 46730892168](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46730892168).
- The regular-grid five-level fits were approximately displacement order 3.003/3.004, energy order 2.002/2.002 and tensor stress order 2.002/2.001 for plane stress/plane strain respectively.

These values are observations for the exact current MMS and regular mesh family. They are not universal element guarantees, GCI values or physical validation.

### First implementation increment

The first distorted family is a project-defined fixed-amplitude bilinear-angular checkerboard proxy:

- fixed unit-square physical boundary;
- deterministic interior corner offsets proportional to local h, with the same alternating sign in both coordinate components;
- vertex-offset amplitude eK/h = 0.10 held fixed under refinement;
- midside nodes reset to exact physical edge midpoints;
- straight-sided Q8 geometry;
- independent plane-stress and plane-strain studies;
- same displacement, energy and tensor stress norms as the regular study;
- minimum sampled detJ, minimum scaled Jacobian, maximum mapping-Jacobian condition number and poor-element count retained in each row;
- a harmonic fifth-degree potential field enriched by quadratic displacement terms B=C=4A, producing constant nonzero body-force densities derived separately for plane stress and plane strain.

This is a fixed-boundary adaptation of the canonical checkerboard vertex mode, not a byte-for-byte reproduction of the paper's complete mesh generator. Both coordinate components use the same alternating sign, and the vertex offset eK/h=0.10 corresponds to delta_x=delta_y=0.20. The outer square boundary is held fixed to preserve one physical domain across all refinements.

An earlier exploratory proxy used different x/y sign patterns and eK/h=0.06. Its five-level run (workflow 46737184762, commit a4e06ed9) showed near-optimal fitted orders (approximately 2.89 in displacement and 1.93 in the energy and stress norms). That result did not demonstrate the expected canonical angular-distortion mechanism; it exposed that the initial proxy pattern was insufficiently faithful. The current implementation corrects the vertex displacement to the same alternating sign in both coordinates and raises the offset to eK/h=0.10.

### Preliminary six-level evidence (initial body-force enrichment)

The six-level distorted-mesh workflow at [run 46738531654](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46738531654), commit `9d366191b5471e70dec36059b78381cbb204b868`, verified the first nonzero-body-force version with B=0.25A and C=0.35A. The retained artifact was `15536946389`.

| Metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement L2 fitted order | 2.7323 | 2.7348 |
| Strain-energy fitted order | 1.6048 | 1.6015 |
| Tensor stress fitted order | 1.5986 | 1.5898 |

All six error sequences decreased monotonically. At 24×24 to 32×32, pairwise energy orders were 1.306 and 1.292, and stress orders were 1.279 and 1.246 for plane stress and plane strain respectively. The minimum scaled Jacobian was 0.8824, maximum sampled mapping-Jacobian condition number was 1.6667, and no poor elements were flagged. Force-balance residuals remained below 2.1e-12 and solver relative residuals below 3.1e-15.

This first nonzero-body-force run verified the constant body-force assembly path, but its quadratic enrichment was still small relative to the quartic harmonic field. The current source therefore strengthens the enrichment to B=C=4A; the new workflow run is the evidence for the current formulation. Do not mix the preliminary coefficients and rates with the strengthened-field results.

### Current strengthened-field six-level evidence

The current eight-node Q8 implementation with B=C=4A completed the six-level distorted MMS study for both formulations at commit `3f1a6fff2d1cf97277d4f9c343c08eacdf208ee4`; see [workflow run 46739754270](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46739754270), artifact `15536709883`.

| Metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement L2 fitted order | 2.7380 | 2.7403 |
| Strain-energy fitted order | 1.6205 | 1.6175 |
| Tensor stress fitted order | 1.6150 | 1.6070 |

All six error sequences decreased monotonically. At 24×24 to 32×32, the pairwise energy orders were 1.329/1.315 and stress orders 1.301/1.268 for plane stress/plane strain. The exact constant body-force densities were:

| Formulation | bx | by |
|---|---:|---:|
| Plane stress | -175,824.18 | -175,824.18 |
| Plane strain | -215,384.62 | -215,384.62 |

The minimum scaled Jacobian was 0.8824, maximum sampled mapping-Jacobian condition number was 1.6667, and no poor elements were flagged. Force-balance residuals remained below 2.1e-12 and solver relative residuals below 3.1e-15. These fitted slopes are descriptive for this manufactured field and mesh family; they are not an asymptotic proof or a universal Q8 rate.

### Affine-skew control evidence

The affine-skew family applies `x'=x+0.25y`, `y'=y` to the complete reference grid. It preserves affine element maps while making the physical domain a parallelogram. Five-level evidence for both formulations completed at commit `900367212debb4c30fc5303756be245f8462b248`; see [workflow run 46740450632](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46740450632), artifact `15538551701`.

| Metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement L2 fitted order | 3.0014 | 3.0020 |
| Strain-energy fitted order | 2.0006 | 2.0004 |
| Tensor stress fitted order | 2.0002 | 1.9997 |
| Nodal-interpolant strain-energy fitted order | 2.0069 | 2.0065 |

All error sequences were monotone with R² greater than 0.999999 for the FEM fits. The minimum scaled Jacobian was 0.9701, maximum sampled mapping-Jacobian condition number was 1.2832, no poor elements were flagged, and solver/equilibrium residuals remained small. This control demonstrates that the observed loss on the non-affine checkerboard family is not explained by oblique orientation or affine shear alone.

### Stiffness quadrature sensitivity evidence

The fixed-amplitude bilinear-angular family was solved at 8×8, 16×16 and 24×24 with both 3×3 and 5×5 stiffness integration for plane stress and plane strain. The study completed at commit `e9ce48576d415704c4670c7f972d79fb60586040`; see [workflow run 46741159774](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46741159774), artifact `15537868219`.

Across both formulations and all three meshes, the maximum relative difference in the reported 7×7 error norms between 3×3 and 5×5 stiffness solutions was:

| Error norm | Maximum relative difference |
|---|---:|
| Displacement L2 | 1.624e-4 (0.01624%) |
| Constitutive strain-energy | 1.222e-6 (0.0001222%) |
| Tensor stress L2 | 4.521e-5 (0.004521%) |

The solver residuals remained near machine precision for both rules. For this smooth manufactured field and the tested angular distortion parameter `delta_x=delta_y=0.20`, the 3×3 and 5×5 stiffness solutions are numerically very close. This is a bounded sensitivity result, not a proof that 3×3 is adequate for every material, nonlinear state, distortion severity or curved-side geometry.

### Controlled-random distortion evidence

A deterministic pseudo-random interior-corner family has been added. The physical square boundary remains fixed; each interior corner receives independent x/y offsets in `[-0.06h,+0.06h]`. Midside nodes are reset to physical edge midpoints, so this study does not mix corner-angle distortion with curved-side geometry. The pattern is generated from a stable hash of the recorded seed and reduced rational coordinates, making repeated runs reproducible and preserving the same dimensionless offset at equal normalized coordinates.

Five refinement levels (4×4, 8×8, 12×12, 16×16, 24×24) were evaluated for both plane stress and plane strain. Seed `20261202`, amplitude `0.06`. The evidence completed at commit `40ac4a39aa5ee8e727cf9850036b558deaadca1a`; see [workflow run 46742584541](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46742584541), artifact `15538482470`.

| Metric / fitted order | Plane stress | Plane strain |
|---|---:|---:|
| FEM displacement L2 | 2.9695 | 2.9678 |
| FEM strain-energy norm | 1.9788 | 1.9790 |
| FEM tensor stress L2 | 1.9790 | 1.9796 |
| Nodal-interpolant displacement L2 | 2.9616 | 2.9616 |
| Nodal-interpolant strain-energy norm | 1.9732 | 1.9726 |
| Nodal-interpolant tensor stress L2 | 1.9720 | 1.9711 |

All six error sequences were monotonically decreasing, with FEM-fit R² between 0.999927 and 0.999949. Across both formulations, the minimum scaled Jacobian was 0.9706, maximum sampled mapping-Jacobian condition number was 1.2783, no poor elements were flagged, and all Jacobians were valid. Maximum solver relative residual was 1.72e-15; maximum normalized force and moment residuals were 5.09e-13 and 2.12e-13.

**Interpretation and scope:** at this single seed and mild fixed amplitude, the random family retained near-optimal Q8 rates, unlike the more strongly structured checkerboard-angular family. This supports the conclusion that the spatial pattern and severity of non-affine distortion matter; it does not establish a general theorem for random meshes. One seed is one deterministic realization, not a statistical ensemble. A seed/amplitude ensemble and stronger-distortion sensitivity remain necessary before making statistical or broad robustness claims.

### Physical versus parasitic curved-side implementation

Two deliberately separate Q8 geometry families are implemented in the MMS harness:

- **Physical curved top:** map the unit reference square by `x'=x`, `y'=y*(1+0.12*sin(pi*x))`. This defines a smooth physical top boundary while the other three boundaries remain straight. The exact manufactured displacement and strain are evaluated in physical coordinates; the constant body-force field is unchanged because the manufactured solution satisfies the same physical-coordinate Navier equation. Boundary constraints are selected topologically from the structured boundary-node indices, so every node on the curved top is constrained to its exact physical displacement. The exact domain area is `1+0.24/pi`, and this area is used in the effective mesh-size measure.
- **Parasitic internal curved sides:** preserve the unit-square outer boundary and all corner nodes, but displace shared interior Q8 midside nodes normal to their original straight chords by alternating `+/-0.06h`. Adjacent elements share each displaced node, so their curved internal interfaces remain conforming. This is a controlled internal geometry-mapping perturbation, not a physical boundary curvature and not an external boundary-waviness experiment.

The two families are not pooled. Each is evaluated independently for plane stress and plane strain, with displacement L2, constitutive strain-energy and tensor-stress L2 norms, exact nodal-interpolant diagnostics, Jacobian quality, solver residual and force/moment balance. Five refinement levels (4×4, 8×8, 12×12, 16×16, 24×24) completed for both formulations. Evidence: commit `d09f95cfccb75cb3f6bb5ce20f2a751e7aa041e5`, [Q8 evidence workflow 46744377823](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46744377823), artifact `15538808699`; the full CI run [46744377846](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46744377846) also completed successfully.

| Mesh family | Formulation | FEM displacement L2 order | FEM energy order | FEM tensor-stress order | Nodal-interpolant displacement order | Nodal-interpolant energy order | Nodal-interpolant stress order |
|---|---|---:|---:|---:|---:|---:|---:|
| Physical curved top | Plane stress | 3.0101 | 2.0043 | 2.0032 | 3.0448 | 2.0181 | 2.0174 |
| Physical curved top | Plane strain | 3.0132 | 2.0037 | 2.0019 | 3.0448 | 2.0178 | 2.0169 |
| Parasitic internal curved sides | Plane stress | 2.0741 | 1.0789 | 1.0834 | 2.0510 | 1.0734 | 1.0772 |
| Parasitic internal curved sides | Plane strain | 2.0761 | 1.0811 | 1.0878 | 2.0510 | 1.0752 | 1.0806 |

All 24 reported FEM/interpolant error sequences decreased monotonically. All fitted R² values exceeded 0.99977. The physical-curved-top family retained approximately third-order displacement and second-order energy/stress convergence in both formulations. In contrast, the fixed dimensionless parasitic internal-edge curvature (0.06h) reduced the fitted energy/stress orders to approximately 1.08, while displacement order was approximately 2.075.

| Quality / residual metric | Physical curved top | Parasitic internal curved sides |
|---|---:|---:|
| Minimum sampled determinant J | 4.3403e-4 | 3.3611e-4 |
| Minimum scaled Jacobian | 0.9300 | 0.8911 |
| Maximum sampled Jacobian condition | 1.4812 | 1.6316 |
| Maximum poor-element count | 0 | 0 |
| Maximum solver relative residual | 1.91e-15 | 1.72e-15 |
| Maximum normalized force residual | 4.96e-13 | 3.75e-13 |
| Maximum normalized moment residual | 2.38e-13 | 1.69e-13 |

**Interpretation:** the observed loss in the parasitic family is not explained by invalid Jacobians, flagged poor elements, or an unconverged linear solve. It is consistent with a geometry/interpolation approximation effect for this specific internal-edge pattern and amplitude. The physical curved boundary, represented isoparametrically, did not show a comparable order loss. These are bounded observations for the two defined families, not universal rates for Q8 or for all curved-side distortions. No regular-grid order was imposed as an acceptance threshold.

**Scope note:** the physical curved top is represented by quadratic Q8 geometry interpolation at the mapped nodes, so the FE boundary is a convergent isoparametric approximation to the analytic sine curve, not an exact transcendental boundary representation. The parasitic case changes only internal shared geometry maps; it does not perturb the physical external domain. These two experiments do not yet cover a deliberately wavy external boundary or tangential midside offsets.

### Tangential midside offsets and matched Q8/Q9 evidence

Two tangential families were added and kept separate from normal midside curvature:

- **Tangential interior midsides:** shared internal horizontal-edge midside nodes move along their original horizontal chords and shared vertical-edge midsides move along their original vertical chords. The external square boundary remains fixed. Alternating signs and dimensionless amplitude 0.06 are held fixed under refinement.
- **Tangential boundary midsides:** only midside nodes on the four external boundary edges move tangentially along their original straight boundary segments. Interior midsides remain at their edge midpoints. The physical domain remains the same square; only the boundary parameterization changes.

A nine-node tensor-product Lagrange Q9 MMS solver was implemented in the benchmark harness for a matched approximation-space comparison. Each Q9 element receives a center geometry node equal to the Q8 isoparametric image at (0,0). Because the Q8 geometry polynomial is contained in the Q9 tensor-product geometry space, this construction gives the same element geometry while enriching only the displacement approximation. The maximum sampled Q8/Q9 physical-coordinate difference over all elements and both tangential families was 3.51e-16.

Five levels (4×4, 8×8, 12×12, 16×16, 24×24) were solved for plane stress and plane strain. Both elements used 3×3 stiffness integration and independent 7×7 error-norm integration. The exact manufactured field, physical domain, body force, prescribed boundary displacement and error definitions were held fixed. The evidence completed at commit 44b6c9194ca1c412ee7c788056d5eccd02eb1937; see [workflow run 46750309099](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309099), artifact 15541254232. The full CI run [46750309105](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309105) also completed successfully.

| Mesh family | Formulation | Element | Displacement order | Energy order | Tensor-stress order |
|---|---|---|---:|---:|---:|
| Tangential interior | Plane stress | Q8 | 1.8005 | 0.8811 | 0.9084 |
| Tangential interior | Plane stress | Q9 | 2.1241 | 1.0160 | 1.0204 |
| Tangential interior | Plane strain | Q8 | 1.8018 | 0.8942 | 0.9457 |
| Tangential interior | Plane strain | Q9 | 2.0953 | 1.0185 | 1.0269 |
| Tangential boundary | Plane stress | Q8 | 2.5520 | 1.5890 | 1.5941 |
| Tangential boundary | Plane stress | Q9 | 2.5350 | 1.5938 | 1.5954 |
| Tangential boundary | Plane strain | Q8 | 2.5492 | 1.5917 | 1.6005 |
| Tangential boundary | Plane strain | Q9 | 2.5295 | 1.5947 | 1.5978 |

All 24 fitted error sequences were monotonically decreasing, with every fitted R² above 0.99878. For the interior-tangential family, Q9 improved the measured displacement, energy and stress orders relative to Q8, but the energy/stress orders remained near 1.02 rather than returning to the regular-grid second-order range. For the boundary-tangential family, Q8 and Q9 produced very similar orders; Q9 did not show a material convergence-rate advantage. This is direct evidence that a richer displacement space does not automatically remove every geometry-mapping or parameterization effect.

Across the four studies, the minimum scaled Jacobian was 0.9716 for the interior family and 0.9928 for the boundary family. The maximum sampled mapping-Jacobian condition number was 1.3158. Maximum Q8/Q9 solver relative residuals were below 1.93e-15, normalized force residuals below 6.38e-13, and normalized moment residuals below 4.47e-13. The largest Q9 free-system dimension was 4418 DOFs. All 9×9 sampled Q9 geometry-quality grids had positive Jacobians.

**Scope and implementation boundary:** the Q9 solver is currently an MMS comparison kernel, not yet a general-purpose Q9 production element, editor, worker-contract or serialization feature. A subsequent matched 3×3 versus 5×5 stiffness-quadrature sensitivity is recorded in the next subsection; the Q9 implementation remains an MMS comparison kernel only. The Q9 Jacobian checks are sampled-grid checks, not a formal interval certificate. These results are not universal Q8/Q9 rates, nor do they establish a general superiority ranking.

### Q9 stiffness-quadrature sensitivity evidence


### Q9 stiffness-quadrature sensitivity on matched tangential meshes

The Q9 comparison kernel now accepts 3×3 and 5×5 stiffness quadrature independently. The same Q9 geometry and nodal approximation space are used in each pair. Consistent body-force integration is held at 3×3 for both runs, and independent displacement, strain-energy and tensor-stress error norms are evaluated at 7×7. This isolates the stiffness-quadrature change rather than mixing it with a load-integration or error-norm change.

Five mesh levels (4×4, 8×8, 12×12, 16×16, 24×24) were evaluated for both plane stress and plane strain on both tangential families. The evidence was generated at code commit `d5dd298802b7a07106a379a545043d7d36453a96`; [Q8/Q9 evidence workflow 46751860421](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860421) completed successfully and retained artifact `15542434518`. [Full CI run 46751860419](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860419) also completed successfully.

| Mesh family | Formulation | Q9 displacement order 3×3 / 5×5 | Q9 energy order 3×3 / 5×5 | Q9 stress order 3×3 / 5×5 |
|---|---|---:|---:|---:|
| Tangential interior | Plane stress | 2.1241 / 2.1225 | 1.0160 / 1.0160 | 1.0204 / 1.0204 |
| Tangential interior | Plane strain | 2.0953 / 2.0937 | 1.0185 / 1.0185 | 1.0269 / 1.0270 |
| Tangential boundary | Plane stress | 2.5350 / 2.5352 | 1.5938 / 1.5938 | 1.5954 / 1.5954 |
| Tangential boundary | Plane strain | 2.5295 / 2.5297 | 1.5947 / 1.5947 | 1.5978 / 1.5977 |

All 24 fitted error sequences (four studies × three QoIs × two quadrature rules) decreased monotonically. The minimum fitted R² was 0.9997146. The maximum relative difference between the 3×3 and 5×5 nodal displacement fields was 7.374e-5 (0.007374%). Across the 20 mesh rows, the maximum relative differences in the independently evaluated error norms were 0.3175% for displacement, 0.01012% for strain energy and 0.00705% for tensor stress. The largest difference in a fitted convergence order was 0.00162 for displacement; energy and stress order differences were smaller than 4.3e-5.

| Quality / residual metric | Maximum or minimum across the four studies |
|---|---:|
| Minimum sampled Q9 scaled Jacobian | 0.9716 |
| Maximum sampled Q9 Jacobian condition number | 1.3158 |
| Maximum Q9 solver relative residual | 1.93e-15 |
| Maximum normalized force residual | 7.71e-13 |
| Maximum normalized moment residual | 2.42e-13 |
| Maximum Q9 free-system dimension | 4418 DOFs |

**Interpretation:** for these smooth MMS fields, two tangential parameterization patterns and the tested fixed amplitude 0.06, the Q9 solution and measured convergence rates are insensitive to the choice between 3×3 and 5×5 stiffness quadrature at the reported scales. The displacement error norm shows the largest relative change, but remains below 0.32%; energy and stress norm changes are below 0.011%. This supports retaining 3×3 as the current benchmark setting for these stated cases; it does not prove that 3×3 is sufficient for all curved geometries, stronger distortion, materials, nonlinear constitutive states, loads or future production Q9 use. The 5×5 result is a sensitivity comparator, not an asserted exact or universally superior reference.

**Scope and implementation boundary:** the Q9 code remains a dedicated MMS comparison kernel, not a general production Q9 element or worker/serialization capability. Geometry validity remains based on sampled Jacobian grids rather than formal interval certification. The study is code verification/sensitivity evidence only; it is not experimental validation or qualification for design use.


### Follow-up sequence

1. Extend controlled-random Q8 distortion to multiple seeds and amplitude levels, retaining independent geometry-validity gates.
2. Add a deliberately curved or wavy external-boundary family, distinct from the existing geometry-consistent curved top and tangentially reparameterized straight boundary.
3. Promote Q9 from the MMS comparison kernel to a general solver contract only after element, global assembly, boundary-load, mesh-quality, postprocessing and serialization tests are complete.
4. Prototype GCEE only as an experimental a-priori interpolation indicator; compare against exact interpolation and MMS errors before considering recovery-based estimates.
5. Evaluate Direct Serendipity and C-GFEM as independent future formulations, not as changes to the Q8 implementation.

## 9. Acceptance policy

- Geometry validity is mandatory: invalid or uncertified Jacobians block the solve unless an explicit diagnostic-only path is designed and clearly labelled.
- Finite error norms, solver convergence and equilibrium are mandatory.
- Regular-grid convergence must reproduce the existing baseline.
- Affine-skew and non-affine families must be interpreted separately.
- No fixed regular-grid convergence order is imposed on the non-affine Q8 families.
- Non-monotone or degraded convergence is reported, not hidden.
- A distorted mesh is not declared acceptable solely because its conventional quality scalar is above a generic threshold.
- No Q8/Q9 superiority claim is made from a single distortion family.
- No GCI is reported unless the refinement ratios, asymptotic regime and Richardson assumptions are justified.
- No experimental validation or qualification claim follows from MMS or code-to-code comparison alone.

## 10. Bibliography and research refresh policy

Research status is time-sensitive. Before a release or a major change to element theory, refresh publisher metadata and official software manuals. Distinguish publication date, online-first date and issue date. Retain DOI and publisher URLs; do not store copyrighted full texts unless licensing permits.

The sources above are the basis for the current design decisions. New findings may amend this document through a recorded engineering change; they do not silently alter acceptance thresholds or claim that a proposed method is already implemented.


### Multi-seed and amplitude ensemble for controlled-random Q8 distortion

The random-corner study is parameterized by explicit unsigned 32-bit seed and dimensionless amplitude inputs. Defaults preserve the previously recorded baseline (seed 20261202, amplitude 0.06). The evidence workflow now evaluates a crossed ensemble of three seeds (20261202, 20261203, 20261204), three amplitudes (0.03, 0.06, 0.10), and both plane-stress and plane-strain formulations. Each combination uses the same five refinement levels (4×4, 8×8, 12×12, 16×16, 24×24), giving 18 studies and 90 mesh/solve rows.

The normalized-rational-coordinate hash remains the source of deterministic node offsets. Seed and amplitude are recorded in every study's assumptions and every result row. The physical boundary remains fixed and midside nodes remain physical edge midpoints, so this ensemble continues to isolate interior-corner distortion rather than curved-side effects.

Acceptance gates for each study:
- all five mesh levels are present and each fitted displacement, energy and stress error sequence is monotonically decreasing;
- every mesh reports valid sampled Jacobians, positive minimum determinant and positive minimum scaled Jacobian;
- solver residual, normalized force balance and normalized moment balance remain below 1e-8;
- all reported error norms and mesh-condition diagnostics are finite;
- no study is silently dropped if a geometry gate fails.

The ensemble is designed to expose sensitivity to both realization and distortion severity. Results must be summarized by seed and amplitude, not pooled into a single convergence slope. The fitted orders remain descriptive least-squares observations, not proof of an asymptotic regime or a universal statistical guarantee. The Jacobian validity check remains sampled-grid based rather than a formal interval certificate. This is code-verification evidence for the stated manufactured solution, not experimental validation or design qualification.
