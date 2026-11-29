# Engineering research roadmap and verification goals

**Status:** Approved engineering direction; implementation is staged and evidence-gated.  
**Baseline commit:** `1c407aed82ab08273184b1b0c27305db93951e0a`  
**Last reviewed:** 2026-11-29  
**Repository rule:** Work on `main` only. Do not create parallel development branches.

## 1. Product and engineering objective

Develop Civil Engineering Solver as a dependable computational mechanics application whose results are traceable to documented formulations, reproducible verification cases, controlled numerical error, and (where possible) experimental validation. The product must distinguish implemented capabilities from experimental capabilities and must never imply that a converged numerical solution is automatically a physically validated or code-certified design.

The near-term scope is a verified 2D linear-elastic continuum foundation. The long-term scope may include higher-order and 3D elements, nonlinear materials and geometry, contact, fracture, dynamics, structural model updating, and digital-twin workflows. Each extension is gated by independent verification and validation.

## 2. Decisions that are fixed unless new evidence changes them

### 2.1 Adaptive mesh policy

- **Global Dörfler marking remains the default.**
- **Critical-zone weighting remains opt-in.** It is a spatial priority mechanism, not a goal-oriented estimator and not a guarantee that the true error is concentrated in the selected region.
- The equal-DOF Kirsch comparison already committed in `docs/q4-adaptive-vs-uniform-study.md` is mixed: critical-zone weighting improves some cases, ties some, and is marginally worse in another. It does not establish universal superiority.
- Do not tune or promote the critical-zone multiplier based on this single benchmark family.
- Future comparisons must use comparable DOF budgets, identical physical problems and quantities of interest, multiple adaptive cycles, and independent benchmark families.

### 2.2 Error estimation policy

Keep the current SPR/recovery plus equilibrium-jump estimator as a practical heuristic. Label it as an estimator, not a certified error bound. The research roadmap is to add:
1. residual-based estimators with explicit assumptions;
2. equilibrated-flux/stress estimators where a mathematically defensible bound is available;
3. goal-oriented (dual/adjoint) error estimation for explicitly defined quantities of interest.

Do not conflate spatial weighting with goal-oriented adaptivity. A dual-weighted indicator must be derived from the primal/adjoint problem and the selected output.

### 2.3 Solver policy

- Dense direct solving is a small-model/reference path only.
- PCG with IC(0) or Jacobi is for suitably restrained symmetric positive-definite systems only.
- Do not route indefinite, saddle-point, contact, or general mixed systems into PCG without a mathematically suitable reformulation/preconditioner.
- Develop sparse direct and multilevel/block-preconditioned paths with explicit matrix-class selection and diagnostics.
- GPU and domain decomposition are later performance tracks, not substitutes for verification.

### 2.4 Model credibility

Verification and validation are separate:
- **Verification:** are the equations and algorithms implemented and solved correctly?
- **Validation:** does the mathematical model represent observed physical behaviour for its intended use?

Residual balance, mesh convergence, and agreement with another implementation are useful evidence but are not interchangeable and none alone proves design safety.

## 3. Staged roadmap and acceptance gates

### Stage 0 — Preserve and document current baseline

- Keep the existing Q4/CST patch tests, Kirsch studies, mesh-quality tests, adaptive topology/refinement tests, sparse-vs-dense comparisons, and equilibrium checks.
- Preserve the equal-budget Critical-Zone study and its mixed-result interpretation.
- Do not weaken or delete existing assertions to make new benchmarks pass.

**Exit gate:** baseline CI passes and the existing benchmark assumptions/limitations remain documented.

### Stage 1 — Verification framework (current priority)

Build a reusable, auditable verification layer around existing tests rather than duplicating solvers or benchmark code.

Required evidence:
- analytical/manufactured-solution tests for each formulation;
- rigid-body modes and element-matrix symmetry where applicable;
- patch tests and load/reaction equilibrium;
- mesh convergence using identical geometry, materials, support definitions and applied resultants;
- observed order of convergence (OOC) only when at least three valid refinement levels and a meaningful positive error measure are available;
- solver residual, force and moment balance;
- mesh quality and element-distortion diagnostics;
- clear test metadata: benchmark, formulation, expected behaviour, tolerance rationale, limitations.

OOC is diagnostic, not a pass/fail certificate. It should not be reported for zero error, non-positive error, non-refining meshes, or incomparable models. A fitted order can be misleading outside an asymptotic regime; report fit quality and preserve raw data.

**Exit gate:** a reusable OOC utility is tested; existing convergence harnesses are audited; the benchmark catalogue identifies which claims are verified, validated, diagnostic, or not yet covered.

### Stage 2 — Independent continuum benchmark families

Implement and verify in this order:
1. **Notched tension:** finite geometry, documented loading, compare stress at fixed physical points away from singular corners and compare global response/energy. Do not use an ideal sharp-notch peak as a mesh-independent finite target.
2. **L-shaped re-entrant corner:** recognize the corner singularity; compare displacement/energy norms and stress at finite offsets. Do not demand convergence of the mathematical corner peak.
3. **Material interface:** use piecewise materials and check displacement compatibility and traction continuity. Do not incorrectly require all stress components to be continuous across the interface.

For each: multiple mesh levels, mesh-independent physical sampling, equilibrium checks, sensitivity to domain and boundary conditions, and an independent analytical, semi-analytical, or trusted reference where available.

**Exit gate:** each benchmark has a reproducible generator, independent reference/expected behaviour, documented limitations, and passing automated tests. A benchmark without a defensible reference remains explicitly diagnostic.

### Stage 3 — Improve adaptive error control

- Compare global Dörfler and opt-in critical-zone weighting over multiple cycles at matched DOF budgets.
- Add a residual-based estimator with documented element and interface terms.
- Investigate equilibrated stress reconstruction and guaranteed bounds under stated assumptions.
- Implement single-quantity goal-oriented adaptivity first; multi-goal strategies follow only after single-goal verification.
- Include estimator effectivity, effectivity index, convergence histories, cost, and quantity-of-interest error.

**Exit gate:** independent benchmarks show reproducible behaviour and all estimators are accurately labelled by their mathematical guarantees.

### Stage 4 — Mesh and interpolation capabilities

- Higher-order continuum elements (e.g. T6/Q8/Q9, Tet10/Hex20) with independent patch and convergence tests.
- Curved-boundary representation and geometry fidelity.
- Anisotropic metric-based refinement where directional error warrants it.
- HP adaptivity only after reliable p-enrichment and transfer operators exist.
- Preserve load, support, material, interface and history-variable transfer invariants.

**Exit gate:** element quality, mapping validity, conservation/transfer and convergence are tested independently.

### Stage 5 — General sparse linear algebra

- Explicit matrix classification (SPD, symmetric-indefinite, nonsymmetric).
- Sparse direct solver path and robust failure reporting.
- AMG/multigrid and block preconditioners for appropriate formulations.
- Scaling tests for memory, iteration count, residual and runtime.
- Keep solver selection explicit and explain why a method is admissible.

**Exit gate:** numerical equivalence and scalability tests across representative matrix classes; no silent fallback that changes the mathematical problem.

### Stage 6 — Nonlinear and advanced physics

Progressively introduce:
1. material plasticity with return mapping and tangent consistency;
2. geometric nonlinearity and robust load stepping;
3. contact and friction with suitable indefinite-system strategies;
4. cohesive-zone fracture;
5. Phase-Field and/or XFEM after energy, mesh and benchmark validation;
6. dynamics, modal analysis and buckling with suitable eigensolvers and verification.

Each physics module requires its own constitutive/algorithmic tests and benchmark suite. Do not combine several unverified nonlinear capabilities in one release.

### Stage 7 — Experimental validation and structural digital workflows

Use traceable experimental datasets for:
- shake-table buildings and cyclic component tests;
- prestressed concrete bridge behaviour and modal data;
- masonry and soil-structure experiments;
- sensor-informed model updating and uncertainty quantification.

Keep measured data, model parameters, calibration and validation datasets distinct. Do not validate on the same data used to calibrate without clearly labelling that limitation.

## 4. Benchmark interpretation rules

- **Kirsch circular-hole plate:** analytical infinite-plate solution; finite plate boundary, discretization and sampling location must be reported. Existing Q4 same-family reference studies are comparative diagnostics, not independent truth.
- **Notched tension:** avoid singular peak stress at an ideal sharp corner; use finite-offset stresses, compliance, energy or fracture parameters with a valid reference.
- **L-shaped corner:** singular stress is expected; use energy/displacement convergence and finite-distance stress.
- **Material interface:** enforce displacement compatibility and traction continuity; stress components can jump according to material properties.
- **Cantilever bending:** Euler-Bernoulli/Timoshenko references have assumptions and shear/locking/end-effect limits; do not treat every discrepancy as solver error.
- **Experimental structures:** account for boundary conditions, damping, imperfections, material variability, measurement uncertainty and model discrepancy.

## 5. Reporting requirements for every study

Every benchmark report should state:
- physical idealization, geometry, units, materials, thickness and assumptions;
- element type, formulation, integration rule, mesh statistics and quality;
- loads, supports, interfaces and how they are transferred between meshes;
- solver/backend, matrix class, preconditioner, tolerance and convergence status;
- DOFs, iterations, runtime and (where available) memory;
- residual, force balance and moment balance;
- quantity of interest and its exact sampling/averaging definition;
- reference source and whether it is analytical, experimental, independent numerical, or same-family;
- convergence history, observed order (if valid), estimator effectivity (if available);
- limitations and explicit statement of what the test does not establish.

## 6. Research references and technical anchors

These references are a starting bibliography, not an assertion that every method is implemented:

- ASME, **V&V 10**, Standard for Verification and Validation in Computational Solid Mechanics: https://www.asme.org/codes-standards/find-codes-standards/v-v-10-standard-verification-validation-computational-solid-mechanics
- NAFEMS, verification and validation resources: https://www.nafems.org/
- Bathe, **Finite Element Procedures**, foundational reference for formulations, solution procedures and dynamics.
- Hughes, **The Finite Element Method: Linear Static and Dynamic Finite Element Analysis**, foundational reference for variational formulation and numerical methods.
- Belytschko, Liu, Moran and Elkhodary, **Nonlinear Finite Elements for Continua and Structures**, nonlinear and advanced formulations.
- Wriggers, **Computational Contact Mechanics**, contact and friction formulations.
- Simo and Hughes, **Computational Inelasticity**, constitutive integration and inelastic algorithms.
- Kim, **Introduction to Nonlinear Finite Element Analysis**, 2nd ed. (2026), Springer: https://doi.org/10.1007/978-3-032-09708-8
- Liu and Liu, **Introduction to Linear and Nonlinear Finite Element Analysis** (2026), Springer: https://doi.org/10.1007/978-981-95-9670-6
- **Advances in Applied Mechanics**, Vol. 61, *Error Control, Adaptive Discretizations, and Applications* (2025), Elsevier: https://www.sciencedirect.com/book/edited-volume/9780443343890/advances-in-applied-mechanics
- Stanford computational mechanics / Linder group: https://linderlab.stanford.edu/
- Imperial College computational fracture mechanics research: https://www.imperial.ac.uk/

Before adding a new reference as a normative implementation requirement, verify its bibliographic details, publication date, assumptions and applicability to the exact formulation being implemented.

## 7. Non-goals and guardrails

- No claim of equivalence with ANSYS, Abaqus or other commercial solvers without broad independent verification and validation.
- No safety-critical design certification claim.
- No automatic use of heuristic estimators as certified error bounds.
- No universal claim that adaptive refinement beats uniform refinement.
- No promotion of Critical-Zone weighting based on one benchmark family.
- No use of PCG for arbitrary indefinite systems.
- No singular-point stress convergence requirement where the continuum solution is singular.
- No AI-generated result may silently override deterministic solver outputs or engineering assumptions.

## 8. Immediate execution queue

1. [x] Add and test a reusable observed-order calculation utility with explicit validity checks.
2. [x] Audit current convergence harnesses against the reporting requirements above; connect the observed-order diagnostic to the Q4 Kirsch study using an explicitly labelled dimensionless resolution proxy.
3. [~] First finite elliptical-hole benchmark is implemented with multi-level convergence, finite-domain sensitivity and a Q4/CST formulation cross-check. Still required: an independent software implementation or trusted finite-geometry reference before validation claims.
4. [~] First L-shaped re-entrant-corner (Williams exponent diagnostic) and two-material interface patch benchmarks are implemented. The interface case checks Q4 and CST; the L-shaped case currently uses Q4. Broader loading modes, independent formulation/reference checks and refinement studies remain.
5. [~] Inglis global-Dörfler versus critical-zone paired matrix is implemented across three mesh levels and two finite domains; reviewed production evidence is one cycle and achieved DOF gaps were about 2–10%, so the matched-budget gate remains open.
6. [~] Implemented a separate achieved-DOF sweep with one-to-one monotone matching within a declared 3% tolerance; candidates are actual solved meshes, duplicates are removed, and unmatched candidates are retained. Still required: run its production workflow and review the JSON artifact.
7. [ ] Extend adaptive comparisons to L-shape only after singularity-aware finite-radius QoIs and estimator terms are verified. The interface patch remains a verification gate, not an adaptive benchmark, until interface-aware estimation and a nonuniform independent reference exist.
8. [ ] Publish measured outcomes and revise priorities only when independent evidence supports the change.

### Convergence-harness audit (2026-11-29)

Existing Kirsch harnesses retain fixed physical sampling coordinates, report finite-domain effects, nearest-Gauss-point offsets, solver residuals and force balance. The Inglis adaptive comparison has since added exact physical-point Q4 stress recovery by inverse isoparametric mapping; this improvement applies to the adaptive QoI runner, not retroactively to the separate baseline Q4/CST formulation cross-check. The Q4 convergence harness additionally reports displacement/reaction changes and stress-field error against the infinite-plate analytical field. The cantilever harness explicitly labels its Timoshenko reference as a 1D approximation rather than an exact 2D elasticity solution. These are useful diagnostics, but they do not all represent independent validation cases.

The observed-order utility is now exposed by the three-or-more-level Q4 Kirsch convergence study. Its abscissa is the dimensionless proxy 1/sqrt(n_theta*n_radial), not a measured element diameter. The resulting slope is therefore a trend diagnostic for this fixed, geometrically graded mesh family and sampling procedure. It must not be compared uncritically with theoretical polynomial rates or reported as proof of asymptotic convergence. Two-level studies intentionally return no observed-order fit.


### Inglis elliptical-hole benchmark — first implementation (2026-11-29)

- Added a structured annular Q4 mesh for an ellipse with semi-major axis a along x and semi-minor axis b along y, under remote uniaxial tension in y.
- Analytical reference: Inglis peak factor Kt = 1 + 2a/b and root radius rho = b^2/a. The major-axis sigma_yy field for x >= a uses the explicit Cartesian expression in Oore & Oore (2024), Eq. (37); the exact tip limit is evaluated separately.
- The finite numerical domain is a square with affine remote displacements. The original baseline Q4 mesh study uses nearest 2x2 Gauss-point sampling; the later adaptive comparison now evaluates its fixed physical targets by inverse isoparametric mapping and displacement-based Q4 recovery.
- This benchmark is not a completed validation study: polygonal boundary approximation, finite outer boundary and lack of an independent software reference remain limitations. Domain-size sensitivity, at least three mesh levels and a Q4/CST formulation cross-check have since been implemented, but they do not replace independent-software or trusted finite-geometry evidence.
- Literature: Oore & Oore, “Explicit solutions in Cartesian coordinates for an elliptic hole in an infinite elastic plate”, Mathematics and Mechanics of Solids 30(3), first published 2024, DOI: https://doi.org/10.1177/10812865241249751. MIT 2.002 Laboratory Module 4 (2004) defines gross/net stress concentration factors and discusses the infinite-plate elliptical-hole relation.


### Inglis benchmark convergence and finite-domain study (2026-11-29)

- Added a reproducible multi-level Q4 study that runs at least three strictly increasing circumferential/radial mesh resolutions for at least two increasing square-domain half-widths.
- The local characteristic size is measured from the maximum radial/circumferential edge length in the first annular element layer adjacent to the ellipse. It is not inferred from total element count.
- For each finite domain, the study reports per-level DOFs, iterations, residual, force balance, fixed-target stress errors, and nearest-Gauss sampling distances through the underlying benchmark result.
- An observed-order fit is reported only when the measured local h strictly decreases and all RMS errors are positive. The fit remains diagnostic and may be affected by polygonal geometry, finite-domain effects and nearest-Gauss sampling.
- Domain sensitivity is reported as the absolute change in RMS normalized stress error relative to the largest *finite* domain supplied. That largest domain is a comparison baseline, not an infinite-domain solution.
- Automated tests exercise three mesh levels and two domain sizes. This remains a Q4-only numerical verification study; it does not constitute experimental validation or a safety certification.


### Inglis independent element-formulation cross-check (2026-11-29)

- Added a CST counterpart by splitting each annular Q4 cell into two consistently oriented three-node triangles, alternating the diagonal across cells. The same nodal coordinates, material, thickness and affine outer-boundary displacements are retained.
- Both Q4 and CST sparse solvers run on the same finite geometry. Their major-axis stress samples are compared with the Inglis analytical field at the same physical target coordinates.
- Q4 stress is sampled at the nearest 2x2 Gauss point; CST stress is constant within each triangle and sampled at the nearest triangle centroid. Both distances are reported, since the sampling points are not collocated.
- The cross-check reports residuals, force balance, RMS analytical errors and formulation difference. CST is an independent element formulation but shares the sparse linear-algebra family and mesh nodes; it is not an independent software implementation.
- Agreement is diagnostic only. Mesh convergence, domain sensitivity and experimental validation remain separate requirements.


### Two-material interface patch benchmark (2026-11-29)

- Added a conforming rectangular Q4 mesh with a horizontal perfectly bonded interface aligned to element edges; the same mesh is split into CST triangles for a second element-formulation check.
- Both materials have distinct Young's moduli and a common Poisson ratio. An exact affine plane-stress field is prescribed: epsilon_x = constant, epsilon_y = -nu*epsilon_x, sigma_yy = tau_xy = 0, and sigma_xx = E*epsilon_x.
- The benchmark checks displacement error at shared interface nodes, interface traction continuity (sigma_yy and tau_xy on the horizontal interface), piecewise sigma_xx values and their expected E ratio, solver residual and global force balance.
- The tangential stress sigma_xx is expected to jump across this interface; requiring it to be continuous would be physically incorrect. This is a manufactured/patch verification case, not experimental validation or a model for debonding/imperfect interfaces.


### L-shaped re-entrant-corner singularity benchmark (2026-11-29)

- Added a three-quadrant structured Q4 domain with a sharp 270-degree re-entrant corner, traction-free notch faces and affine prescribed displacements on the outer boundary.
- The Williams leading symmetric eigenvalue for a traction-free 270-degree isotropic wedge is lambda = 0.5444837368; the corresponding leading stress exponent is lambda - 1 = -0.4555162632. This is an asymptotic exponent, not a finite stress value at the corner.
- The study reports maximum-principal-stress samples at fixed nonzero radii on the 225-degree bisector, nearest-Gauss offsets, at least three mesh levels, finite-radius differences relative to the finest supplied mesh, and a diagnostic radial stress-slope fit.
- The singular corner peak is explicitly excluded as a convergence quantity. The fitted slope is not a pass/fail certificate because the imposed finite-domain loading may mix eigenmodes and the fitted range/sampling offsets affect the result.
- Literature anchor: M. L. Williams (1952), “Stress singularities resulting from various boundary conditions in angular corners of plates in extension,” Journal of Applied Mechanics, 19, 526; see also the university FEA teaching reference https://mechanics.ju.se/SolidMechanics/FiniteElementAnalysis.html and the 270-degree wedge discussion https://onesimulation.onrender.com/blog/reentrant_corner_singular_stress/.


### Verification status snapshot (2026-11-29)

- Inglis ellipse and convergence/domain-sensitivity suite: CI passed with 44 test files / 275 tests on the corrected study commit.
- Inglis Q4/CST formulation cross-check: CI passed with 45 test files / 278 tests. One initial test failed only because the limitation-text assertion was case-sensitive; the assertion was corrected and the full pipeline passed.
- Two-material interface patch and L-shaped singularity study: CI passed with 46 test files / 281 tests, including typecheck, all tests and production build.
- These counts are snapshots for the listed commits, not a guarantee that future commits remain green. The L-shaped exponent fit and finite-radius comparisons remain diagnostic, not validation certificates.


### Multi-cycle adaptive comparison extension (2026-11-29)

- Added a paired experiment for global Dörfler and annular critical-zone weighted marking over multiple adaptive cycles on the Kirsch plate-with-hole benchmark.
- Both methods share the same base mesh, model, marking fraction and selected solver backend. The paired output uses a one-to-one nearest-DOF match and reports the fractional DOF gap; it does not claim exact budget equality or equal runtime/memory.
- Independent fixed-location Kirsch stress error, force balance, reduced residual, solver diagnostics and SPR-only effectivity remain visible for every cycle.
- This is a stronger within-family comparison, not cross-family validation. Critical-zone weighting remains opt-in and no winner is presumed.


### Cross-family benchmark comparison matrix (2026-11-29)

- Added a typed registry covering Kirsch circular hole, Inglis elliptical hole, L-shaped re-entrant corner and the two-material interface patch.
- Each family declares its own quantity of interest, independent reference, formulation evidence, fair-comparison requirements and explicit exclusions.
- Kirsch has a committed multi-cycle comparison and nearest-DOF pairing. Inglis has multi-cycle capability in the paired runner and a production workflow that accepts one or two cycles; the production artifacts reviewed to date were run with `maxCycles=1`. Its current six-case matrix pairs by mesh level and finite-domain size but does not enforce equal DOFs. L-shape adaptive comparison remains unimplemented; the material-interface affine patch is not an adaptive-efficiency benchmark.
- No aggregate cross-family score is defined: hoop-stress RMS error, an Inglis fixed-point stress error, a Williams asymptotic exponent and manufactured-patch traction/displacement errors are distinct verification quantities.
- The current interface estimator excludes material interfaces; therefore no adaptive accuracy claim is made for that family. Tangential sigma_xx may jump.
- Next sequence: run the two-cycle Inglis adaptive production workflow and the separate achieved-DOF budget sweep; inspect both complete JSON artifacts before making efficiency claims. Design singularity-aware L-shape indicators only after finite-radius QoIs and a defensible reference are specified; retain the interface patch as a verification gate until an interface-aware estimator and nonuniform reference are available.


### Inglis adaptive comparison (2026-11-29)

- Added paired multi-cycle Q4 adaptive runs from the same elliptical-hole base mesh: global Dörfler and tip-centered critical-zone weighted Dörfler.
- Both runs use sparse IC(0)-PCG and the same fixed major-axis physical sample coordinates; sigma_yy is compared with the Oore & Oore infinite-plate analytical field.
- The two annular priority regions are centered at (+a, 0) and (-a, 0), with radii scaled by the semi-minor axis. This is spatial prioritization, not a goal-oriented estimator.
- Report actual DOFs, cycles, PCG residual, force balance, per-target Gauss-point offsets and normalized RMS/max QoI errors. No equal-budget or universal superiority claim.
- The adaptive QoI is evaluated at exact physical coordinates using inverse isoparametric mapping; this removes nearest-Gauss sampling-location bias but not finite-domain effects, polygonal ellipse boundary error or FE interpolation error. The separate baseline Q4/CST formulation cross-check still uses non-collocated Gauss/centroid samples.
### Inglis adaptive production evidence status (2026-11-29)

- The production workflow accepts `max_cycles=1` or `2`; the artifacts reviewed so far were dispatched with `maxCycles=1`. A successful workflow is therefore evidence of a successful one-cycle paired matrix, not a completed multi-cycle production experiment.
- The current matrix contains three mesh levels and two finite square-domain half-widths. Each global-Dörfler/critical-zone pair shares its base model and exact physical `sigma_yy` target coordinates, but achieved DOFs differ; the reviewed artifact showed approximately 2–10% pairwise gaps.
- Adaptive QoI stress is evaluated at the exact physical target by inverse Q4 mapping. This removes nearest-Gauss sampling-location bias, not finite-element interpolation, faceted geometry or finite-domain error.
- The immediate evidence gates are a two-cycle artifact from the six-case mesh/domain workflow and a production artifact from the separate achieved-DOF sweep. The matcher uses only actually solved meshes within a declared 3% gap tolerance; it does not assert exact budget equality.
- These studies remain analytical-reference numerical diagnostics. They are not independent-software validation, experimental validation, certified error bounds or design certification.


### Inglis achieved-DOF matching implementation (2026-11-29)

- Added a separate single-model budget sweep over increasing per-solve DOF ceilings. Each ceiling produces an actual global-Dörfler and critical-zone-weighted solve from the same base mesh, finite domain, loading, supports and fixed physical QoI targets.
- Repeated achieved meshes are deduplicated. A monotone one-to-one dynamic-programming matcher maximizes the number of pairs within a declared fractional DOF-gap tolerance (default 3%), then minimizes the total gap. It does not interpolate between meshes or invent equal-DOF solutions.
- The JSON candidate records retain achieved DOFs, budget ceiling, cycle count, stop reason, solver residual, force balance, iteration count and exact-point sample stress/mapping diagnostics. Unmatched candidates remain visible.
- A dedicated manual GitHub Actions workflow runs the sweep with one or two cycles and maximum ceilings of 3,500, 5,000 or 8,000 DOFs. The workflow is implemented but has not yet been dispatched; no production matched-budget outcome is claimed.
- This is an achieved-DOF matching diagnostic, not equal-runtime/memory matching, a certified estimator, independent-software validation, experimental validation or design certification.
