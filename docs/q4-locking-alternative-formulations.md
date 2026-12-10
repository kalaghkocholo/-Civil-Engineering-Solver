# Q4 locking alternatives: formulation qualification

> **Correction 2026-12-10:** EAS5 values and rankings in the historical sections below predate the engineering-shear transformation correction in commit cd51dd1701f81f0d6973c3c07368dcc3b0b342a2. Treat those EAS5 values as historical only. Corrected Cook evidence is recorded in docs/q4-q8-cook-membrane-evidence-2026-11-30.md; refreshed cantilever/cylinder values will be appended after the dedicated locking evidence run.

**Status:** Pian–Sumihara Q1/PS and a separate five-parameter Simo–Rifai EAS5 Q4 formulation are implemented in dense and sparse Q4 solvers. Q1/E4 and Q1/E4T variants described below remain research/design candidates and must not be conflated with the implemented EAS5 kernel.  
**Scope:** small-strain, isotropic 2D linear elasticity; four-node quadrilateral geometry.

## 1. Baseline evidence

The standard fully integrated displacement Q4 now has:
- Cook membrane midpoint convergence from 2×2 to 30×30;
- cantilever slenderness ratios \(L/H=5,10,20,50\), three mesh levels each;
- force/moment equilibrium, solver residual and mesh-quality diagnostics.

On the expanded \(L/H=50\) study, the finest standard-Q4 cantilever remains 2.548% away from the 1D Timoshenko reference, while Pian–Sumihara and EAS5 are each 0.053% away. This remains a diagnostic comparison against a 1D approximation, not an exact 2D elasticity error.

## 2. Candidate A — Pian–Sumihara assumed-stress Q1/PS

For a linear-elastic Q4, use the standard compatible displacement interpolation and a five-parameter assumed stress field. The local stress parameters are eliminated at element level, leaving an 8×8 nodal stiffness matrix.

The implementation should use the parent-stress transformation form, with a five-parameter local stress vector. At the element centroid, let the isoparametric tangents be:

\[
g_\xi=(x_{,\xi},y_{,\xi}),\qquad g_\eta=(x_{,\eta},y_{,\eta}).
\]

Define the transformed parametric stress basis vectors in Cartesian Voigt order \((\sigma_{xx},\sigma_{yy},\tau_{xy})\):

\[
p_\xi=
\begin{bmatrix}
x_{,\xi}^2\\ y_{,\xi}^2\\ x_{,\xi}y_{,\xi}
\end{bmatrix},
\qquad
p_\eta=
\begin{bmatrix}
x_{,\eta}^2\\ y_{,\eta}^2\\ x_{,\eta}y_{,\eta}
\end{bmatrix}.
\]

Then use:

\[
P(\xi,\eta)=
\begin{bmatrix}
1&0&0&\eta p_{\xi,1}&\xi p_{\eta,1}\\
0&1&0&\eta p_{\xi,2}&\xi p_{\eta,2}\\
0&0&1&\eta p_{\xi,3}&\xi p_{\eta,3}
\end{bmatrix}.
\]

This is the transformed five-parameter Pian–Sumihara stress interpolation. The centroid Jacobian convention and Voigt shear convention must be fixed in code and tested with a constant-stress patch. This avoids relying on the inconsistent coefficient transcription found in one digitized secondary source.

Define:

\[
H_\sigma=\int_{\Omega_e}P^T D^{-1}P\,d\Omega,
\qquad
G=\int_{\Omega_e}P^T B\,d\Omega.
\]

The condensed displacement stiffness is:

\[
K_e^{PS}=G^T H_\sigma^{-1}G.
\]

Use scaled Cholesky solves for the 3×3 constitutive matrix and 5×5 local matrix; do not form explicit inverses in production. The implementation solves (D X=P) at each integration point and (H_\sigma X=G) for static condensation. Reject singular/ill-conditioned local stress systems with element ID and diagnostic. The local condensation must preserve symmetry and return an 8×8 matrix compatible with the existing global assembler.

A public Pian–Sumihara implementation in suanPan independently documents the same local \(H_\sigma\), \(G\), and condensed \(G^T H_\sigma^{-1}G\) construction. It is GPL-3.0 licensed and is to be used only as an independent numerical reference; do not copy its source into Civil. The original formulation reference is Pian & Sumihara (1984), DOI 10.1002/nme.1620200911.

**Why this is the first linear prototype candidate:** it has an explicit small local condensation, retains the same global displacement DOFs, and is a well-established hybrid-stress alternative. It is a separate formulation, not a patch to the standard Q4 B-matrix.

## 3. Implemented Candidate B — five-parameter EAS5 Q4

The implemented EAS5 kernel is a five-parameter Simo–Rifai enhanced-assumed-strain formulation. It constructs compatible and enhanced strain operators, performs element-local static condensation, and reports stress/strain at the existing 2×2 output points. The enhanced modes are integrated with 3×3 Gauss quadrature so the fifth mode is sampled. It is available explicitly through the dense and sparse Q4 solvers; it is not the default and the formulation advisor does not automatically select it.

The Cook membrane evidence compares standard Q4, Pian–Sumihara and EAS5 at four near-matched-DOF levels against the canonical loaded-edge midpoint displacement 23.9642. EAS5 displacement errors decrease from 3.268% to 0.536%, 0.109%, and 0.034% across the four levels. A follow-up stress study evaluates each formulation at three fixed physical interior points; at the finest level, the 25-point stress-tensor difference from the finest matched-DOF Q8 numerical reference is 2.515% for EAS5 and 2.008% for Pian–Sumihara (standard Q4: 8.017%). This is a sampled-field comparison to a finite-element reference, not a full-field error bound or exact stress validation. The reproducible details and all four levels are recorded in `docs/q4-q8-cook-membrane-evidence-2026-11-30.md`. These results support this benchmark only; they do not establish universal locking immunity or superiority over Q8 for every geometry.

## 4. Research candidate — Enhanced Assumed Strain Q1/E4 and Q1/E4T

EAS decomposes the strain into compatible and element-local enhanced parts:

\[
\varepsilon = B u + \widetilde{\varepsilon}.
\]

The four-mode Q1/E4 reference enhancement is commonly expressed in parent coordinates as:

\[
\widetilde E^{ref}=
\begin{bmatrix}
\xi\alpha_1 & \xi\alpha_3+\eta\alpha_4\\
\xi\alpha_3+\eta\alpha_4 & \eta\alpha_2
\end{bmatrix}.
\]

The element-local enhanced parameters are condensed. The physical-space transformation, orthogonality to constant stress, and distortion treatment must be implemented exactly as specified by the selected reference; simply adding the parent-coordinate matrix to the Cartesian engineering strain vector is not acceptable.

Literature reports that Q1/E4 can remove shear and volumetric locking for undistorted elements, but also documents instability of Q1/E4 under compression in nonlinear settings. Q1/E4T uses transposed Wilson modes to address that instability. Therefore, if EAS is implemented, qualify E4T alongside E4 rather than promoting E4 alone.

## 5. Recommended implementation order

1. Keep Q1/PS as a separate q4-assumed-stress element formulation, leaving the existing Q4 untouched.
2. Keep the implemented EAS5 formulation separate and explicitly selected; broaden its patch/distortion and nonlinear qualification before any promotion.
3. Validate local \(H_\sigma\) symmetry, positive definiteness/conditioning, rank and static-condensation equivalence.
3. Pass constant-stress patch, rigid-body, affine displacement patch and distorted two-element tests.
4. Compare Q1/PS and standard Q4 on the same Cook and slender-cantilever matrices; include near-incompressible plane-strain cases separately.
5. Prototype Q1/E4T only after the Q1/PS and EAS5 paths provide stable independent comparisons.
6. Keep the formulation selector explicit. Do not auto-select Q1/PS/EAS until benchmark coverage and failure diagnostics are sufficient.

## 6. Acceptance gates

- Local condensed stiffness is symmetric within scaled tolerance and positive semidefinite with exactly the expected rigid-body modes before assembly.
- Constant-stress and affine patch tests pass on regular and distorted quadrilaterals.
- No spurious zero-energy/hourglass modes.
- Cook midpoint and cantilever QoI improve or converge robustly relative to the standard Q4 baseline.
- Near-incompressible plane-strain tests retain the expected response without loss of rank.
- Equilibrium and solver residual criteria remain unchanged.
- Results are compared at identical geometry, material, mesh, boundary conditions and loading; no cross-model comparison is accepted.

## Sources

- Pian & Sumihara (1984), original five-parameter hybrid-stress quadrilateral formulation: https://doi.org/10.1002/nme.1620200911
- Sineri, *Finite Element Formulations for Isotropic and Anisotropic Materials* (2015), Q1/PS and Q1-E4 derivation and numerical tests: https://compmech.unipv.it/wp-content/uploads/2020/10/sineri-lm.pdf
- Independent GPL-3.0 reference implementation (reference only; do not copy): https://github.com/TLCFEM/suanPan/blob/master/Element/Membrane/Mixed/PS.cpp
- Simo & Rifai, enhanced assumed strain formulation (Hu–Washizu basis), cited in the thesis and subsequent EAS literature.
- *Artificial instabilities of finite elements for nonlinear elasticity: Analysis and remedies* (2023), Q1/E4, Q1/E4T and locking/hourglass discussion: https://doi.org/10.1002/nme.7224
- *Extension of the enhanced assumed strain method based on the structure of polyconvex strain-energy functions* (2019), Q1/E4T and alternative EAS formulations: https://doi.org/10.1002/nme.6284


## 6. Evidence update

- On Cook midpoint and slender cantilever shear-locking diagnostics, Pian–Sumihara Q1/PS materially improved the standard Q4 displacement error.
- On the near-incompressible plane-strain Lamé cylinder, both standard Q4 with B-bar and Q1/PS converged monotonically below 0.1% displacement error on the finest tested mesh; standard Q4 B-bar was about twice as accurate in that case.
- The automatic sparse preconditioner selected IC(0) on smaller cylinder meshes and fell back to Jacobi-PCG on larger near-incompressible systems. The fallback is observable through the solver result metadata.
- These results support an explicit formulation choice informed by model characteristics, not a universal Q1/PS default or an unvalidated automatic selector.
- The local Q1/PS condensed stiffness is now checked on rectangular, skew and distorted convex quadrilaterals: a symmetric-eigenvalue test confirms exactly three near-zero rigid-body modes and five positive deformational modes, and explicit translation/rotation vectors produce near-zero stiffness residuals. The affine-displacement patch also checks constant strain/stress recovery on those geometries.
- The stress interpolation and condensation were independently reviewed against the original Pian–Sumihara formulation and a separate suanPan implementation: both use the centroid tangent-based five-parameter stress basis and the `H_sigma`, `G`, `G^T H_sigma^-1 G` construction. No suanPan source code was copied.
- A two-element distorted convex patch test now assembles both elements over shared global nodes, checks affine displacement compatibility, constant stress/strain recovery in both plane stress and plane strain, and cancellation of assembled internal forces at the two shared interface nodes. A material-parameter sweep also checks finite stiffness and recovered state for plane-stress `nu=0, 0.3, 0.49` and plane-strain `nu=0, 0.3, 0.45, 0.499`. These are regression-test additions; their CI result is tracked separately and they are not yet presented as an independently benchmarked engineering validation.
- Production data and limitations are recorded in docs/production-evidence-review-2026-11-29.md.


## 7. Expanded cantilever evidence — 2026-12-09

The dedicated GitHub Actions run [48313659442](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48313659442) completed successfully on commit `c7572e807c931aa065c694927ef6bad620f142c7`. Its JSON/log artifact is available as [q4-locking-evidence-c7572e807c931aa065c694927ef6bad620f142c7](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48313659442/artifacts/16288968241).

The cantilever matrix now covers \\(L/H=5,10,20,50\\), with three refinement levels per ratio. Finest-level relative deflection errors against the Timoshenko beam approximation are:

| \\(L/H\\) | Standard Q4 | Pian–Sumihara Q1/PS | Simo–Rifai EAS5 |
|---:|---:|---:|---:|
| 5 | 3.120% | 0.673% | 0.673% |
| 10 | 2.781% | 0.297% | 0.297% |
| 20 | 2.632% | 0.139% | 0.139% |
| 50 | 2.548% | 0.053% | 0.053% |

For this regular rectangular cantilever family, Pian–Sumihara and EAS5 produce the same reported centreline tip-deflection error to the displayed precision. This is not a universal equivalence: the Cook membrane displacement results distinguish the formulations, and the stress-field comparison in the separate Cook evidence also depends on the selected quantity of interest.

The cantilever rows now record the actual `elementFormulation` returned by the solver, and both the default and production evidence tests assert that the three result groups correspond to `standard`, `pian-sumihara`, and `eas5`. This makes the formulation identity auditable in the emitted JSON rather than inferred only from the parent report field.

The reference limitation remains unchanged: Timoshenko is a one-dimensional beam approximation. These percentages are diagnostic errors relative to that approximation; they do not isolate shear locking from end effects, discretization error, or differences between 1D and 2D continuum mechanics. No formulation is promoted to the global default by this result.


## Post-correction EAS5 locking evidence — 2026-12-10

The dedicated study was rerun after the engineering-shear transformation correction:

- Workflow: [48450050894](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48450050894)
- Artifact: [16355548790](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48450050894/artifacts/16355548790)
- Tested commit: 4baeb60d2839e9f7eaa1b8848c7ff3fcdeafe447
- Result: success; one dedicated evidence test passed.

### Cook membrane — corrected EAS5 vs Pian–Sumihara

Relative midpoint displacement error against the same Cook reference:

| Mesh divisions | Standard Q4 | Pian–Sumihara | Corrected EAS5 |
|---:|---:|---:|---:|
| 2 | 50.5714% | 11.8314% | 12.1669% |
| 4 | 23.6396% | 3.9322% | 3.9537% |
| 8 | 7.8660% | 1.1476% | 1.1490% |
| 16 | 2.2274% | 0.3376% | 0.3377% |
| 24 | 1.0457% | 0.1683% | 0.1683% |
| 30 | 0.6898% | 0.1142% | 0.1143% |

After correction, EAS5 and Pian–Sumihara are very close on all six Cook meshes. The former pre-correction EAS5 advantage is not present.

### Cantilevers — finest tested mesh per slenderness

Reference is the one-dimensional Timoshenko beam approximation; these are diagnostic comparisons, not exact two-dimensional elasticity errors.

| \(L/H\) | Standard Q4 error | Pian–Sumihara error | Corrected EAS5 error |
|---:|---:|---:|---:|
| 5 | 3.1196% | 0.6728% | 0.6728% |
| 10 | 2.7809% | 0.2970% | 0.2970% |
| 20 | 2.6316% | 0.1389% | 0.1389% |
| 50 | 2.5479% | 0.0533% | 0.0533% |

For the tested structured cantilevers, corrected EAS5 and Pian–Sumihara tip deflections are effectively identical to the displayed precision.

### Lamé cylinder — near-incompressible plane strain, \(\nu=0.499\)

Relative displacement error at the inner/outer radial boundaries:

| Radial divisions | Standard Q4 B-bar | Pian–Sumihara | Corrected EAS5 |
|---:|---:|---:|---:|
| 4 | 0.6366% / 0.6356% | 1.2474% / 1.2455% | 1.2509% / 1.2490% |
| 8 | 0.1610% / 0.1607% | 0.3213% / 0.3209% | 0.3216% / 0.3211% |
| 16 | 0.0404% / 0.0403% | 0.0810% / 0.0808% | 0.0810% / 0.0809% |
| 24 | 0.0179% / 0.0179% | 0.0360% / 0.0360% | 0.0360% / 0.0360% |

For this near-incompressible plane-strain fixture, standard Q4 with B-bar is about twice as accurate in radial displacement as EAS5 and Pian–Sumihara. This supports the advisor's conservative rule to prefer the B-bar path for near-incompressible plane strain; it does not prove a universal ranking for all geometries or quantities of interest.

### Solver behavior observed

At finer cylinder meshes, the IC(0) preconditioner failed its positivity checks for Pian–Sumihara and EAS5 after diagonal-shift retries, and the current solver fell back to Jacobi-preconditioned CG. Residuals, force balance and moment balance remained within the study's accepted bounds. This is evidence of the current fallback path, not a claim that IC(0) is universally unsuitable. The desired future direct-solver fallback policy remains a separate solver workstream; no solver change was made here.

### Current interpretation

- Corrected EAS5 and Pian–Sumihara are nearly identical in the tested Cook and cantilever displacement measures.
- In the near-incompressible Lamé cylinder, standard Q4 B-bar is more accurate than either alternative.
- These results support case-dependent formulation selection, not automatic promotion of EAS5.
- Standard Q4 remains the default. EAS5 and Pian–Sumihara remain explicit experimental options.
- The earlier EAS5 values in the historical sections are superseded by this post-correction evidence.
