# Engineering research roadmap and verification goals

**Status:** Approved engineering direction; implementation is staged and evidence-gated.  
**Baseline commit:** `1c407aed82ab08273184b1b0c27305db93951e0a`  
**Last reviewed:** 2026-11-29
**Architecture integration:** See Sections 9–13 below; the current TypeScript FEM kernel remains preserved as the baseline/reference engine.  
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
5. [~] Inglis global-Dörfler versus critical-zone paired matrix is implemented and its six-case production run is reviewed (one cycle, two finite domains and three mesh levels). Global Dörfler has lower RMS QoI error in five of six cases; critical-zone weighting is better only on the finest mesh in the wider domain. Domain-4 errors are non-monotone, and achieved DOF gaps are not consistently matched; broader matched-budget evidence remains open. See docs/production-evidence-review-2026-11-29.md.
6. [~] Implemented and ran the achieved-DOF sweep with one-to-one monotone matching within a declared 3% tolerance. The two-cycle production run produced one matched pair (1,454 vs 1,412 DOFs; 2.89% gap) and no unmatched candidates, but only one pair from one mesh/domain family; a multi-pair trend study remains required. See docs/production-evidence-review-2026-11-29.md.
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


## 9. Integrated product architecture: preserve the verified core, add engines behind a contract

The product roadmap is expanded from a single-kernel FEM application into a staged, multi-engine computational mechanics platform. This is an architectural direction, not a claim that multiple production engines already exist.

### 9.1 Non-negotiable preservation rule

- Preserve the existing TypeScript Q4/CST implementation, tests, benchmark generators, adaptive studies and regression evidence.
- Do not replace or rewrite the current kernel merely to adopt a larger external library.
- Treat the existing kernel as the current executable baseline and a useful independent comparison implementation for future engines, while explicitly documenting shared algorithms/dependencies that limit independence.
- A new engine is accepted only after it passes the common model/benchmark contract and its differences are explained. Faster execution alone is not sufficient.
- No existing test, benchmark assertion or limitation may be weakened simply to make a new engine pass.

### 9.2 Canonical versioned model and result contracts

Design a versioned, documented project/model schema before integrating a second production engine. The schema must represent, at minimum:

- geometry and coordinate systems, mesh topology and stable entity identifiers;
- physical idealization and formulation (plane stress, plane strain, axisymmetric, beam, shell, solid, etc.);
- materials, sections, thicknesses and typed physical quantities;
- loads, supports, prescribed displacements, multipoint constraints and interfaces;
- analysis step, solver request and tolerances;
- provenance, schema version, application version and migration metadata.

The result contract must distinguish nodal values, element values, raw Gauss-point quantities, extrapolated values and recovered/smoothed fields. It must preserve units, coordinate frames, tensor conventions, DOF ordering, convergence status, residuals, reactions, force/moment balance, warnings and solver provenance.

A shared file format does not imply identical physics or identical capabilities. Unsupported formulations, loads or result fields must fail explicitly or be marked unsupported; they must never be silently dropped or reinterpreted. Schema migration must be versioned, tested and reversible where practical.

**Exit gate:** schema specification, validation rules, migration tests, round-trip tests and a minimal end-to-end model/result fixture are reviewed before a second engine is integrated.

### 9.3 Engine adapter and two-engine strategy

Separate the UI and project model from numerical kernels through a stable engine interface. The first adapter may wrap the existing TypeScript implementation. Future candidates are:

- **Lightweight/offline engine:** evaluate Rust compiled to WebAssembly for deterministic, compact client-side analyses. Pyodide may be used for scientific prototyping or Python interoperability, not assumed to be the default production runtime.
- **Heavy engine:** evaluate MFEM, DOLFINx/FEniCSx and deal.II through small, equivalent benchmark prototypes. Do not preselect one based on feature lists alone.

Evaluate candidate engines using the same physical model, mesh where supported, boundary conditions, quantity of interest and reference data. Record formulation coverage, solver support, memory, runtime, packaging, browser/server integration, maintainability, dependency health and licensing obligations. Review the exact version, modules, transitive dependencies, linking and distribution model with qualified legal review before commercial distribution; project-level license labels alone are insufficient.

PETSc, hypre, MUMPS, CHOLMOD, PARDISO, SLEPc, GPU backends and domain-decomposition libraries are candidate dependencies, not assumed requirements. Each must be justified by a measured workload and matrix/physics class.

**Exit gate:** at least one documented candidate evaluation, license/dependency inventory, reproducible prototype and cross-engine verification report. Until then, the current TypeScript kernel remains the only implemented production FEM engine.

### 9.4 Deterministic model/formulation/solver advisory

Keep three distinct decisions:

1. **Physical model selection:** continuum idealization such as plane stress, plane strain, axisymmetric, beam, shell or solid.
2. **Element/formulation selection:** interpolation, integration and stabilization choices, including mixed, EAS, B-bar/F-bar or MITC formulations where applicable.
3. **Linear/nonlinear solver selection:** method admissibility based on matrix symmetry, definiteness, sparsity, size, constraints, conditioning diagnostics, memory budget and analysis type.

Rules must be deterministic, inspectable, versioned and testable. The advisory must show inputs/evidence, recommendation, reasons, assumptions, limitations and confidence/uncertainty where meaningful. The engineer can accept or override it, with the override recorded. Geometry alone or a single slenderness ratio must not silently determine the physical model. A language model may explain the result and identify missing information; it must not invent solver values, change model assumptions or override deterministic calculations.

**Exit gate:** rule catalogue, unit tests, counterexamples, explanation records and user override/provenance behaviour for each supported decision family.

### 9.5 Input, meshing and visualization adapters

Add input formats incrementally, not as a single broad import promise:

1. existing parametric model and mesh input;
2. validated Gmsh mesh and Abaqus INP adapters;
3. CAD geometry through a separately evaluated Open CASCADE integration (STEP/IGES);
4. IFC/BIM as an information source requiring an explicit, reviewable conversion into an analysis model;
5. DXF and other formats only when a defined use case and reliable mapping exist.

Evaluate Gmsh, Netgen and MMG for their distinct roles; CGAL is a geometry/algorithm toolkit, not automatically the default FEM mesher. Preserve curved geometry where the selected formulation supports it. Mesh quality checks must be element-specific and include mapping/Jacobian validity, orientation and suitable distortion metrics.

For visualization, use a capability-detected rendering path: WebGPU where supported and tested, with WebGL or a simpler fallback. Do not infer universal device/browser reliability from support announcements. Test representative real devices. Keep GPU visualization separate from GPU numerical solving.

**Exit gate:** import/export round trips, geometry/mesh fidelity checks, explicit unsupported-feature handling, license review and browser/device fallback tests.

## 10. Product work proceeds in parallel with numerical-core work

Do not defer the usable engineering product until every solver feature is complete. In parallel with core verification, incrementally deliver:

- parametric 2D drawing and geometry editing;
- materials, sections, units, loads and supports;
- mesh generation/import and quality diagnostics;
- solve controls with transparent formulation and solver explanations;
- contour, probe, path, section and result inspection;
- PDF/report export and structured result export;
- project save/open/import/export, schema migrations and recovery;
- offline-first PWA behaviour with explicit storage/export safeguards.

Use Web Workers or equivalent isolation for browser-side computation so numerical work does not freeze the UI. Treat IndexedDB/OPFS as local storage mechanisms, not as a substitute for user-controlled export and backup. Apply input validation, file-size limits, safe parsing, CSP and robust error handling before accepting untrusted project files.

**Exit gate:** a complete, repeatable 2D workflow from model creation/import through mesh, solve, result inspection, save/reopen and report export, with user-visible warnings and reproducible provenance.

## 11. Integrated stage order and dependencies

The following order supersedes any interpretation that the broad future feature list is an immediate implementation queue. Existing numerical work continues; product work runs in parallel where stated.

### Track A — Baseline trust and architecture (immediate)

- Audit the current main branch, tests, benchmarks, solver policies and known limitations.
- Complete the capability status register: planned, implemented, tested, and validated (with validation scope).
- Create and maintain `docs/known-limitations.md`.
- Specify canonical units, coordinate/tensor conventions, versioned model/result schema and engine adapter.
- Complete targeted solver/MPC/singularity/locking verification on the current kernel.
- Keep CI and benchmark regression gates active.

**Exit gate:** documented baseline, green CI, schema/adapter design reviewed, and no unresolved regression against accepted baseline evidence.

### Track B — Numerical credibility of the current 2D core (immediate, alongside Track A)

- Finish the existing Inglis two-cycle and achieved-DOF production evidence workflows; inspect complete artifacts before efficiency claims.
- Extend MPC tests for nonzero prescribed offsets, chained constraints, reactions and equilibrium.
- Improve matrix classification and singularity diagnostics; retain PCG only for suitable SPD systems.
- Evaluate sparse direct SPD solving and robust iterative/preconditioned paths against current results.
- [x] Establish a Cook membrane midpoint convergence matrix and Timoshenko-reference cantilever matrix for standard Q4; preserve raw evidence and mesh-quality/equilibrium diagnostics (workflow 46310851590).
- [x] Implement Pian–Sumihara five-parameter assumed-stress Q1/PS as a separate element formulation and integrate it into dense and sparse Q4 solvers. Compare it with standard Q4 on identical Cook and slender-cantilever matrices (workflow 46311804882); evidence is in docs/production-evidence-review-2026-11-29.md.
- [x] Add a near-incompressible plane-strain Lamé cylinder comparison for standard Q4 B-bar and Q1/PS; both converge below 0.1% displacement error at the finest tested mesh (workflow 46312574949).
- [ ] Expand Q1/PS severe-distortion, rank/robustness and additional near-incompressible geometries beyond this first Lamé benchmark.
- [ ] Prototype Q1/E4T/EAS as a separate formulation after Q1/PS; include compression-instability and hourglass checks for any reduced-integration candidate. Design details are in docs/q4-locking-alternative-formulations.md.
- [x] Quantify near-incompressible plane-strain response with a Lamé cylinder benchmark and mesh-convergence study (workflow 46312574949).
- [ ] Extend volumetric-locking coverage to additional bending-dominated and distorted geometries; assess B-bar versus Q1/PS beyond the first cylinder case.
- Report estimator effectivity only where a defensible reference error is available.

**Exit gate:** accepted benchmark evidence and documented limitations for each supported 2D formulation and solver path.

### Track C — Engine prototypes and selection (after the schema/adapter contract)

- Prototype Rust/WASM for a small offline workload.
- Benchmark MFEM, DOLFINx and deal.II on a narrowly defined common workload.
- Compare outputs against the existing TypeScript baseline and independent references.
- Select no library until technical, operational and licensing evidence is reviewed.

**Exit gate:** a documented decision record and passing cross-engine tests for the selected supported scope. If no candidate is clearly superior, retain the existing engine and defer selection.

### Track D — Usable engineering product (parallel, incremental)

- Deliver the complete 2D model-to-report vertical workflow.
- Implement project persistence, export/import and migrations.
- Add Gmsh/Abaqus mesh adapters, then CAD/IFC integrations only after fidelity and licensing review.
- Add WebGPU progressively with fallback and device tests.

**Exit gate:** reproducible user workflow and tested project portability, not merely a visual prototype.

### Track E — Expanded formulations and physics (strictly sequential)

1. Higher-order 2D elements and curved boundaries.
2. 3D linear continuum with independently verified tetrahedral/hexahedral elements.
3. Beam and shell formulations.
4. Modal analysis, linear buckling and time integration.
5. Material and geometric nonlinearity.
6. Contact, fracture and other advanced physics.

Each family has a separate formulation specification, verification suite, solver admissibility policy and documented scope. No stage is considered complete because a library nominally supports the feature.

### Track F — Research and scale (deferred)

IGA, DG, VEM, XFEM, Phase-Field, hp/anisotropic adaptivity, goal-oriented estimation, uncertainty quantification, topology optimization, differentiable FEM, ROM/operator learning/PINNs, GPU numerical kernels, domain decomposition, cloud scale and digital twins remain research or later-scale tracks. They enter implementation only when a defined user need, reference problem, measurable acceptance gate and maintenance owner exist.

## 12. Cross-cutting engineering policies

- **Status vocabulary:** planned, implemented, tested, validated. Validation claims must name the exact formulation, benchmark, physical regime and evidence. A passing unit test is not validation.
- **Definition of done:** implementation, focused tests, benchmark evidence, documentation, known limitations and CI verification. Research prototypes must be labelled as such.
- **No false parity:** do not claim equivalence with ANSYS/Abaqus or industrial readiness from isolated benchmark agreement.
- **Independent evidence:** cross-solver agreement is useful but is not experimental validation; shared formulations, meshes or algebra libraries must be disclosed.
- **Numerical integrity:** never hide nonconvergence, silently switch mathematical methods, modify the problem to force convergence, or treat residual convergence as proof of physical correctness.
- **Fair performance comparisons:** report achieved DOFs, memory, runtime, iterations, residuals and exact QoI definition. Distinguish matched DOF from matched runtime/memory.
- **Uncertainty separation:** distinguish discretization error, model-form error, input uncertainty and measurement uncertainty.
- **Licensing:** maintain a dependency/license inventory for every proposed external engine and bundled library, including transitive dependencies and distribution/linking model.
- **AI boundary:** AI may explain, guide and summarize deterministic results; all numerical values, engineering checks and model transformations must be traceable to deterministic code and user-approved assumptions.
- **Security and portability:** validate imported files, version project schemas, test migrations and provide user-controlled export/backup.

## 13. Immediate next actions (ordered)

1. Refresh and audit the current repository/CI state before implementation claims.
2. Add the capability status register and keep `docs/known-limitations.md` current.
3. Design and review the canonical versioned model/result schema and engine adapter; do not implement a speculative schema without fixtures and migration tests.
4. Complete outstanding Inglis production evidence and current-core solver/MPC/locking verification.
5. Deliver the 2D product vertical workflow in parallel.
6. Prototype Rust/WASM and compare heavy-engine candidates only after the adapter contract is stable.
7. Expand element families and physical models only through their independent acceptance gates.

The strategic objective is not the largest feature list. It is a dependable, reproducible and explainable engineering workflow whose supported scope grows only when evidence supports that growth.

## 14. Decisions from the engineering architecture review (2026-11-29)

This section converts the eight-point architecture review into binding implementation priorities and measurable stage gates. These are engineering acceptance targets, not claims that the capabilities already exist.

### 14.1 Language-independent solver boundary — implement before adding another engine

Define a versioned, language-neutral solver contract before introducing Rust/WASM, C++, Python, or an external solver. The contract must separate:
- canonical model input (SI units, explicit unit metadata, geometry/mesh, materials, loads, constraints, formulation request);
- solver capability/admissibility declaration (supported dimensions, element families, constitutive assumptions, matrix classes, nonlinear/eigen capabilities, limits);
- solve request (requested quantity of interest, tolerances, resource limits, deterministic options);
- result package (displacements, reactions, stresses with location/type metadata, energy, residuals, equilibrium, convergence history, mesh and solver provenance);
- structured diagnostics/errors and reproducibility metadata.

Use explicit schema versions and migration rules. Reject unknown required fields and unsupported schema versions; do not silently reinterpret old project files. Engine adapters must not leak backend-specific types into the common UI or project format. The existing TypeScript FEM kernel remains the reference baseline until a replacement passes the same conformance suite.

**Acceptance gate:** schema validation and round-trip tests cover every required field; golden fixtures are consumed by the TypeScript engine and a second independent adapter; unsupported capabilities fail explicitly; equivalent supported cases agree within predeclared QoI and residual tolerances. No second engine is considered integrated merely because it compiles.

### 14.2 Sparse solver policy — matrix-class-aware, benchmark-led

Prioritize evaluation and implementation of sparse Cholesky with AMD ordering for suitable small/medium SPD systems. Retain PCG for larger SPD systems where memory and conditioning justify it. Cholesky is not a universal replacement: it can incur substantial fill-in and memory cost, and it is inadmissible for indefinite systems. Use an appropriate symmetric-indefinite factorization (e.g. pivoted LDLᵀ) or iterative method only when that matrix class is actually supported and verified. GMRES is for nonsymmetric systems; MINRES is a candidate for symmetric-indefinite systems. Neither is an immediate requirement for the current 2D linear-elastic SPD scope.

Every solve records matrix classification evidence, ordering, factorization/preconditioner, iterations, relative and absolute residual, force/moment imbalance, runtime, peak memory where measurable, and failure reason. No silent diagonal shift may convert an inadmissible problem into an apparently valid solve.

**Acceptance gate:** on a fixed representative suite spanning at least 3 matrix sizes and 2 mesh topologies per supported formulation, compare sparse direct and PCG from identical assembled systems. For successful cases require normalized residual <= 1e-8 (or a stricter case-specific justified tolerance), QoI difference <= 1e-6 relative to the designated reference where well-conditioned, and force/moment imbalance <= 1e-8 of the corresponding applied resultant (with an absolute floor documented for near-zero resultants). Report runtime and memory; do not impose a universal speed winner. Any failed factorization, stagnation, or budget exhaustion must return a typed diagnostic and must not report a converged result.

### 14.3 Inhomogeneous multipoint constraints

For an affine constraint map u = T q + g, implement the consistent reduced system:
K_r = T^T K T
F_r = T^T (F - K g)
and recover full displacements and reactions from the original system. Preserve the existing homogeneous path as the g = 0 special case. Avoid double-applying prescribed displacements or loads during reduction.

**Acceptance gate:** tests include nonzero prescribed displacement, multiple/chained constraints, mixed fixed and free DOFs, and at least one independently solved small system. Require displacement agreement <= 1e-10 relative for the well-conditioned reference case, reduced residual <= 1e-10, and force/moment balance <= 1e-8 of applied resultants. Verify reaction recovery and constraint satisfaction independently. These tight values apply to deterministic small reference fixtures; production tolerances must account for conditioning.

### 14.4 Q4 formulation robustness and locking

Before expanding the element catalogue, investigate Q4 shear and volumetric locking as separate failure mechanisms. Evaluate incompatible modes/EAS for bending-dominated cases and B-bar or mixed formulations for near-incompressibility, with explicit plane-stress versus plane-strain behaviour. Reduced integration is not accepted without hourglass detection/control and distorted-mesh tests.

**Acceptance gate:** establish reproducible Cook's membrane, slender cantilever bending, and near-incompressible patch/benchmark suites. Compare against a documented reference and at least three mesh levels. For each case define the QoI before testing (e.g. tip displacement, compliance, energy, or pressure/displacement response); require monotonic improvement where theory/reference supports it and final QoI error <= 2% on the designated acceptance mesh. Report locking indicators and mesh distortion. This 2% is a project target for these named benchmarks, not a universal guarantee. Do not mark the formulation validated from a single benchmark.

### 14.5 Three distinct deterministic selectors

Keep three separate decision layers:
1. **Physical Model Selector:** continuum/beam/shell/truss and plane stress/plane strain/3D assumptions, based on explicit user-confirmed physical assumptions.
2. **Formulation/Element Selector:** element family, interpolation order, integration and stabilization, based on geometry, expected deformation modes, material regime and mesh quality.
3. **Linear/Nonlinear Solver Selector:** matrix class, symmetry/definiteness, constraints, problem size, memory budget and convergence requirements.

Each recommendation must show its assumptions, admissibility checks, alternatives and reasons. The user can override it, but unsupported combinations must be blocked or explicitly marked experimental. Geometry alone must never silently determine the physical model.

**Acceptance gate:** a decision-table test suite covers every supported formulation and solver combination, including unsupported combinations. The same inputs produce deterministic recommendations; every recommendation includes a human-readable rationale and the user-confirmed physical assumptions.

### 14.6 Meshing strategy — integrate and qualify, do not build a universal mesher

Do not start a general-purpose mesh generator from scratch. Create a mesher adapter boundary and evaluate existing tools by geometry support, element quality, boundary/physical-group preservation, deterministic repeatability, import/export, browser/server deployment feasibility, and license compatibility. Candidate roles:
- Gmsh: general geometry-to-FEM meshing and physical groups;
- Netgen: independent tetrahedral/volume meshing candidate;
- MMG: adaptation/remeshing where compatible;
- CGAL: geometry and mesh algorithms, not an assumed turnkey FEM mesher.

Perform a license and distribution review for the exact versions, components, build options and linking model before bundling or distributing any dependency. Keep the current deterministic internal test meshes for regression fixtures.

**Acceptance gate:** evaluate at least two viable meshing candidates on the same 2D and 3D geometry fixtures when 3D support is in scope. Check boundary tags, material regions, element orientation/Jacobians, quality metrics, mesh reproducibility and round-trip preservation. No dependency is selected until license review is documented.

### 14.7 Product workflow and numerical core proceed in parallel

The usable 2D workflow is a first-class track, not a task deferred until after nonlinear physics. Prioritize:
1. create/open/save project with explicit schema version and recoverable autosave;
2. geometry and material editing;
3. loads, supports and constraint visualization;
4. mesh generation/import and quality diagnostics;
5. run configuration with visible model/formulation/solver choices;
6. result contours, probes and distinction between Gauss-point, extrapolated and recovered stresses;
7. reproducible report/export and project backup;
8. installable/offline PWA behaviour and mobile-responsive interaction.

Use Web Workers for CPU-heavy browser work where practical; keep visualization acceleration (e.g. WebGPU) separate from solver acceleration. Apply input validation, file-size limits, safe import parsing, CSP and explicit project migrations. Image-derived geometry or loading information requires user confirmation before becoming model input. A MATLAB-like command console, code-check automation and broad UQ are later tracks, not prerequisites for a dependable first workflow.

**Acceptance gate:** a user can complete one documented 2D benchmark end-to-end without developer tools: create/import, assign material, apply supports/loads, mesh, solve, inspect/probe, save, reopen and export a report. A round-trip project test preserves model and result metadata; offline reopen works for a previously saved project; failed imports and interrupted solves are recoverable and visibly diagnosed. Accessibility and mobile interaction are tested on the supported browser matrix.

### 14.8 Quantitative stage gates and scope control

All gates below are minimum project targets. They must be tailored to the mathematical problem and documented before implementation; passing a software test is not experimental validation.

| Track | Minimum exit evidence |
|---|---|
| A. Solver contract | Versioned schema; 100% required-field validation; round-trip/golden fixtures; explicit unsupported-feature errors; two adapters pass common conformance fixtures before claiming multi-engine integration |
| B. Sparse linear algebra | At least 3 matrix sizes and 2 topologies per supported formulation; residual <= 1e-8; equilibrium <= 1e-8 normalized; QoI comparison <= 1e-6 on well-conditioned reference fixtures; runtime/memory recorded |
| C. Affine MPC | Nonzero g, chained constraints, reactions and independent reference; displacement <= 1e-10 and reduced residual <= 1e-10 on small well-conditioned fixtures; equilibrium <= 1e-8 |
| D. Q4 robustness | Cook's membrane, slender bending and near-incompressibility; >= 3 mesh levels; predeclared QoI; <= 2% error on designated acceptance mesh; hourglass and distortion checks where relevant |
| E. Selectors | Deterministic decision tables for all supported and rejected combinations; every result includes assumptions, admissibility and rationale |
| F. Mesher adapter | Two candidate tools evaluated for relevant scope; tag/quality/orientation/reproducibility/round-trip tests; documented license decision |
| G. Product 2D workflow | End-to-end benchmark task; save/reopen/export; offline reopen; visible errors; mobile/browser and safe-import tests |

Do not merge all future physics into one broad "multiphysics" milestone. Explicitly defer multiphysics, GPU solving, distributed domain decomposition, broad UQ, PINNs/ML surrogate solving and full digital-twin scope until the 2D linear foundation, solver contract, verification catalogue and product workflow pass their gates. The next implementation sequence is A (contract and capability model), C (audit and complete affine MPC), B (sparse Cholesky/AMD evaluation against PCG), D (Q4 locking studies), E (selectors), F (mesher qualification), and G (parallel product workflow). Reorder only when dependency analysis or measured evidence justifies it.

### 14.9 Evidence and status discipline

Every capability is labelled **planned**, **implemented**, **tested**, or **validated**. "Validated" is restricted to the exact physical model, formulation, parameter range, benchmark and intended use supported by independent evidence. A stage is not complete because documentation or an interface exists. Keep failed and unmatched cases visible, retain raw benchmark artifacts, and never loosen tolerances after a failure without a documented engineering rationale and reviewed baseline change.

## 14.10 Implementation checkpoint — solver contract and reference adapter (2026-11-29)

The following work is now present in the codebase and passed the repository CI run associated with commit `8fe9c02faf10e6117f6b590d89d0f932314637a1` (workflow run 46282176335):
- Added `src/fem/solver-contract.ts`: version-1 language-neutral model envelope, SI-unit declaration, analysis/formulation discriminants, solve request, resource/tolerance declarations, capability manifest, normalized result types, and adapter interface.
- Added runtime validation for model envelopes and solve requests, plus deterministic capability compatibility diagnostics. Actual model DOFs are checked against both the request budget and engine capability; the requested maximum budget is not confused with actual model size.
- Added `src/fem/typescript-solver-adapter.ts`: an experimental reference adapter for 2D linear-elastic CST and Q4. It emits normalized displacement/reaction arrays, strain/stress records with Gauss-point location metadata, solver method/residual/iteration/runtime diagnostics, and equilibrium data.
- Added tests for contract validation, capability mismatch, resource budgets, normalized Q4 output, and explicit unsupported-family responses.
- Exposed the existing Q4 sparse-direct Cholesky backend through `SolverManagerOptions.q4LinearSolver` and `q4Ordering`; an integration test exercises it through the manager.
- Expanded Q4 hanging-node tests to compare nonzero prescribed slave interpolation in the sparse path. The chained-constraint evidence has since been extended: a connected, loaded two-link hanging-node regression now runs through dense Q4, sparse-PCG Q4 and sparse-direct Q4. It compares displacements and generalized reactions and checks force balance. This supersedes the earlier dense-only checkpoint statement. The evidence remains limited to the tested two-link topology; it does not establish correctness for arbitrary constraint graphs or every possible reaction-recovery configuration.

**Scope and evidence limits:** the TypeScript adapter is experimental and covers only 2D linear-static CST/Q4 with SPD systems. It is not a second independent engine. The current sparse direct Q4 implementation uses RCM ordering, not AMD; it has not been declared the automatic default. CST still uses its sparse iterative path. No cross-engine equivalence, 3D, nonlinear, or industrial validation claim is made.

### Updated immediate execution order
1. [x] Add a connected, loaded two-link chained-hanging-node regression for dense Q4, sparse-PCG Q4 and sparse-direct Q4; compare displacement/generalized reactions and check force balance. Arbitrary constraint graphs remain outside the evidence.
2. [x] Execute and inspect the three dedicated production-evidence workflows. The initial Inglis matrix, two-cycle achieved-DOF sweep and repeated Q4 ordering run all completed with reviewed JSON artifacts; the first ordering attempt exposed and then fixed a 5-second test timeout. Results and limitations are recorded in docs/production-evidence-review-2026-11-29.md. The workflows retain push triggers for relevant main updates.
3. [x] Establish the first matched sparse Q4 IC(0)-PCG versus direct-Cholesky benchmark on two topologies and five mesh sizes (338–1,682 total DOFs), with five timing repetitions, fill-in, residual, normalized force/moment equilibrium and QoI comparisons. Results and limits are recorded in docs/production-evidence-review-2026-11-29.md (workflow 46310192608). Peak memory and PCG preconditioner storage were not instrumented; do not claim memory crossover. AMD research and integration qualification are documented in docs/amd-ordering-evaluation.md; the current minimum-degree heuristic is not AMD.
4. [ ] Prototype pinned SuiteSparse AMD as a separate ordering adapter; benchmark Natural/RCM/exact minimum-degree/AMD on identical matrices, and extend to irregular topologies with peak-memory/preconditioner-storage instrumentation where feasible.
5. [ ] Evaluate/implement a sparse-direct option for CST only if representative benchmark evidence supports it.
6. [ ] Add a second independent adapter only after common contract conformance fixtures are stable.
7. [ ] Continue Q4 shear/volumetric locking studies and the end-to-end product workflow in parallel.

## 14.11 Implementation checkpoint — affine Q4 hanging-node MPC offsets (2026-11-29)

Implemented on `main` after the original homogeneous/chained hanging-node regressions:

- `Q4HangingNodeConstraint` accepts optional finite `offsets: [ux, uy]` in metres. Omitted offsets preserve the existing homogeneous constraint as the exact `g = 0` case.
- Dense Q4, sparse-PCG Q4 and sparse-direct Q4 now recursively expand chained constraints as an affine map `u = T q + g`, carrying both independent-DOF weights and accumulated offsets.
- The reduced right-hand side is assembled consistently as `Tᵀ(F − K g)`; the reduced stiffness remains `Tᵀ K T`.
- Full displacement recovery uses `u = T q + g`. A prescribed slave value is accepted only when all independent masters are prescribed and the value agrees with the affine interpolation including the accumulated offset.
- Offset values are checked for finite values and a two-component shape. The existing geometry check still validates that the slave lies at the stated weighted master-edge position; displacement offsets do not alter mesh geometry.
- Added a loaded two-link chained regression with nonzero offsets on both links. It checks constraint satisfaction, dense/sparse-PCG/sparse-direct displacement and generalized reaction agreement, reduced residual, force balance and moment balance. Invalid non-finite offsets are rejected.

**Scope and evidence limits:** this is affine-offset support for the existing two-master Q4 edge/hanging-node MPC type. It is not yet a general arbitrary-row MPC interface (arbitrary numbers of masters/DOFs or general coefficient matrices). Reactions remain reported as generalized reactions at prescribed independent DOFs; per-constraint Lagrange multipliers and a general constraint-force decomposition are not provided. The new regression is a numerical cross-backend consistency test, not yet the independent small-system reference required by the full Stage 14.3 acceptance gate. Do not label general MPC as validated.

**Next MPC acceptance work:** add an independently assembled small affine reference system; test compatible and incompatible prescribed slave offsets; cover multiple independent constraint rows and mixed fixed/free DOFs; quantify displacement and reduced residual against the predeclared tolerances; verify reaction recovery and global force/moment balance independently.

## 14.12 Independent affine MPC reference — reaction and equilibrium extension (2026-11-29)

- [x] Added an independently assembled small-system reference for one affine Q4 hanging-node row. The reference assembles element stiffness and nodal loads, constructs its own transformation and affine vector, and solves the reduced free system with partial-pivot Gaussian elimination.
- [x] Compared every nodal displacement with the production dense Q4 result at a declared (10^{-9}) decimal-place comparison precision; checked the reduced-system residual against (10^{-8}).
- [x] Added an independent generalized-reaction comparison using (T^T(Ku-F)), including each prescribed support component.
- [x] Extended the independent fixture with nonzero vertical loading and independently computed global moment equilibrium from applied nodal loads and support reactions; the dedicated CI run passed.
- [x] Compared both sparse-PCG and sparse-direct Q4 outputs against the independent Gaussian-elimination reference for every nodal displacement, reduced residual and generalized support reaction; this closes the sparse-backend comparison gap for this fixture.
- [x] Extended the independent reference to two chained affine constraint rows with a mixed prescribed/free master configuration. The test independently substitutes the chained row into its explicit transformation and affine vector, rather than calling production MPC helpers.
- [x] Dense Q4, sparse-PCG and sparse-direct results are compared against that same independent reduced-system solution for all nodal displacement components, reduced residuals and generalized support reactions. Force and moment equilibrium are checked independently.

**Evidence boundary:** the independent reference validates this two-row chained affine topology in a small linear plane-stress Q4 fixture across dense, sparse-PCG and sparse-direct backends. It does not validate arbitrary MPC graphs, arbitrary constraint matrices, cycles/dependency resolution beyond the tested chain, nonlinear analysis, or general Lagrange-multiplier reaction decomposition.

## 14.13 Independent affine MPC chained-row acceptance (2026-11-29)

- Commit: `898511cce7fec1280ecfb57b3973d178bc3fbae1`.
- CI: [run 46309600730](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46309600730) — success.
- The independent fixture now has two nonzero-offset constraints: `M = 0.5 A + 0.5 B + g_M`, then `N = 0.5 A + 0.5 M + g_N`. Its independently constructed map explicitly expands the chain to `N = 0.75 A + 0.25 B + 0.5 g_M + g_N`.
- Both sparse backends are checked against the independent reference, including generalized reactions at the prescribed supports.
- This closes the small-fixture chained-row acceptance gap; it does not establish a general-purpose arbitrary MPC implementation.


## 14.14 Standard Q4 shear-locking diagnostic evidence (2026-11-29)

- Commit: `47023b442a2de61e7b3e70e7767911a6ee823109`.
- Production workflow: [46310851590](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46310851590) — success; artifact ID `15329538441`.
- Corrected the Cook benchmark quantity of interest: the canonical vertical displacement is measured at the midpoint of the loaded right edge, not the upper-right corner. Both are now recorded separately. Midpoint results converge from 11.8452 (2×2) to 23.7989 (30×30), reaching 0.69% relative error to 23.9642.
- Added Timoshenko-reference cantilever diagnostics for L/H = 4, 10, 20, 40, with three aspect-ratio-2 mesh levels per slenderness. Finest relative errors are 3.31%, 2.78%, 2.63%, and 2.56%, respectively. All meshes report positive Jacobians, aspect ratio 2 and zero quality warnings.
- This evidence characterizes the current fully integrated Q4 only. It does not remove shear locking or validate an alternative formulation. EAS/incompatible-mode/assumed-strain comparison, hourglass stability for any Q4R candidate, wider distortion tests and stronger volumetric-locking benchmarks remain open.

## 14.15 SuiteSparse AMD adapter boundary (2026-11-30)

- [x] Added `src/fem/suitesparse-amd-adapter.ts`, a version-pinned TypeScript boundary for SuiteSparse AMD 3.3.4.
- [x] Added lower-triangular row-map to sorted, duplicate-free symmetric CSC conversion with signed 32-bit bounds and diagonal/zero-pattern handling.
- [x] Added validation for the exact module version, native status, permutation bijection/inverse and optional AMD_INFO statistics.
- [x] Added contract tests using a stubbed native module. These tests validate the adapter boundary only; they do not execute SuiteSparse AMD.
- [ ] Build and pin the actual SuiteSparse AMD 3.3.4 C/WASM shim; retain the exact upstream BSD-3-Clause license and verify reproducibility.
- [ ] Integrate the validated AMD permutation into sparse Cholesky and the Q4 sparse-direct options without changing the default ordering.
- [ ] Extend the matched benchmark to Natural/RCM/exact-minimum-degree/AMD, recording ordering and factorization separately and including an irregular topology before any default decision.

**Evidence boundary:** no SuiteSparse native/WASM binary is present yet, no actual AMD ordering has run, and no AMD performance claim is made. The existing exact minimum-degree heuristic remains distinct and is not renamed. See `docs/amd-ordering-evaluation.md`.



## 14.16 Evidence-based ordering and WebAssembly technology selection (2026-11-30)

- [x] Reviewed the latest tagged SuiteSparse release available on 2026-11-30: v7.14.1 (2026-09-12), which includes AMD 3.3.4.
- [x] Compared SuiteSparse AMD, METIS nested dissection, CHOLMOD NESDIS, RCM, the existing exact minimum-degree heuristic, CHOLMOD as a complete solver, Eigen and scikit-sparse for the current browser/TypeScript architecture.
- [x] Selected SuiteSparse AMD 3.3.4 as the first external fill-reducing ordering candidate for the current 2D SPD Q4/Q8 reduced systems. Pin source to SuiteSparse v7.14.1; build only AMD plus its required SuiteSparse_config dependency.
- [x] Selected Emscripten-generated single-threaded WebAssembly loaded in a dedicated Web Worker as the browser integration architecture. Defer pthreads because browser deployment requires SharedArrayBuffer and COOP/COEP headers and no AMD-ordering parallel benefit has been demonstrated.
- [x] Retain Natural/RCM/exact-minimum-degree as comparison paths; RCM remains the safe fallback. No production default is changed by this research decision.
- [ ] Build and reproducibly execute the pinned C/WASM module in CI; include exact upstream license notices and pin the Emscripten toolchain.
- [ ] Integrate the AMD permutation into sparse Cholesky, independently verify permutation/recovery and numerical equivalence, then run matched same-matrix benchmarks.
- [ ] Revisit METIS/NESDIS for larger irregular 2D and future 3D systems only after AMD evidence and a separate WASM dependency assessment.

**Decision rationale:** CHOLMOD's documented ordering strategy first tries AMD and conditionally tries METIS when the AMD symbolic fill/flop indicators are poor, retaining the ordering with the smaller factor. CHOLMOD also documents NESDIS as typically slower than METIS but often producing a better ordering. This supports AMD as the lightweight first integration and METIS/NESDIS as future candidates; it does not establish a universal winner or justify copying CHOLMOD-specific thresholds into this solver.

**Evidence boundary:** research and architecture selection are complete, but there is still no actual SuiteSparse AMD native/WASM execution, no AMD-Cholesky integration, no matched benchmark result and no basis to change the production default. See docs/amd-ordering-evaluation.md.


## 14.17 SuiteSparse AMD C/WASM implementation and sparse-Cholesky integration (2026-11-30)

- [x] Added a narrow C11 ABI wrapper for upstream `amd_order`, with compile-time enforcement of AMD 3.3.4 and runtime version identification.
- [x] Added C-side validation for dimensions, CSC pointer origin/monotonicity/end offset, strictly sorted unique row indices, and structural symmetry before crossing into SuiteSparse.
- [x] Added a pinned build recipe using SuiteSparse v7.14.1 commit `e202a5bcef55f5a780c26830ebd6ff13af193baf`, AMD 3.3.4, SuiteSparse_config 7.14.1, and Emscripten SDK 7.0.1 pinned to emsdk repository commit `a7c808831a666cc903fedb906c171a718cd97341`; the SDK manifest pins the Emscripten toolchain revision to `9146b21a8350e85c9934cf570f7a6ceb7470623b`.
- [x] Build recipe selects only AMD and SuiteSparse_config static libraries; it does not compile CHOLMOD, METIS, BLAS/LAPACK, Fortran or OpenMP.
- [x] Added a native C smoke fixture and an actual generated-WASM Node smoke script. Both verify the version, a real AMD permutation, AMD_INFO and malformed CSC rejection.
- [x] Added a Worker-backed browser runtime, explicit buffer transfer, scoped WASM allocations/frees, pinned-version check, permutation validation and explicit error behavior.
- [x] Connected the verified permutation to the generic sparse Cholesky solver through an asynchronous AMD entry point. The synchronous solver accepts only a supplied, validated AMD permutation when `ordering: "amd"` is requested.
- [x] Added a real-WASM-to-Cholesky integration test for a structured SPD graph fixture, comparing numerical solutions with Natural, RCM and the existing exact minimum-degree reference.
- [x] Local static checks completed: Bash build-script syntax check, Node smoke-script syntax check, and C11 wrapper/native-smoke compile and run against a stubbed AMD ABI. These checks validate shell/JavaScript syntax and the wrapper validation path only; they do not execute the upstream AMD algorithm.
- [x] Added third-party license notices and build metadata capture; documented that the generated ESM and WASM files must be copied to the application's public `wasm/` directory by the deployment build.
- [ ] Execute the native and WebAssembly build plus integration test in GitHub Actions. The observed workflow job `141842767909` had `runner_id=0`, empty runner name and no steps. The latest run `46419983851` (job `141852352693`) and its rerun also ended with `runner_id=0`, empty runner name and no steps; therefore no attempt reached CMake, compilation or tests. This is an infrastructure execution blocker, not evidence of a source-level pass or failure.
- [ ] Add the AMD ordering option to the Q4 reduced-system path without duplicating assembly or moving large matrices unnecessarily across the Worker boundary.
- [ ] Extend the matched benchmark to Natural/RCM/exact-minimum-degree/AMD, separating ordering, factorization, triangular solve and total solve time on the same structured and irregular Q4 reduced matrices.
- [ ] Do not change the production default ordering until the numerical and performance acceptance gates pass.

**Evidence boundary:** the implementation and test harness are committed, but no real native or WASM binary has yet been successfully built in the project's CI environment. The integration test is authored but has not executed. The current generic sparse-Cholesky integration is not yet a Q4 production integration or a performance qualification. No AMD speedup is claimed.



## 14.18 Separated ordering and factor-solve evidence harness (2026-11-30)

- [x] Added `computeSparseCholeskyOrdering` for Natural, RCM and exact minimum-degree ordering without running factorization.
- [x] Added `solveSparseCholeskyWithPermutation` so all four ordering methods can be evaluated with an explicit permutation while retaining the same numeric Cholesky implementation.
- [x] Updated the AMD integration test to benchmark Natural/RCM/exact-minimum-degree/real AMD on the same structured SPD graph. Ordering time and permutation-factor-solve time are measured separately; total time is their sum.
- [x] Added five measured repetitions after one warm-up and JSON artifact extraction in the dedicated workflow.
- [ ] Execute the benchmark in a real GitHub runner and review the resulting artifact. The latest run still ended before job steps with runner ID 0.
- [ ] Add irregular graph and production Q4 reduced-matrix cases, including a Q4 async AMD path that orders the actual MPC/Dirichlet-reduced system without duplicate assembly.
- [ ] Include Worker startup/transfer costs and, separately, factorization-only and triangular-solve-only timings in the browser benchmark.
- [ ] Do not change the default ordering until the full Q4 and irregular-topology evidence supports it.

**Evidence boundary:** the graph-level benchmark code is committed but no timing result exists yet. The separated factor-solve stage includes matrix permutation application and triangular solves; it is not pure factorization time. It excludes Worker overhead. It is not a production Q4 performance benchmark.



## 14.19 Q4 reduced-system AMD integration and matched evidence harness (2026-11-30)

- [x] Refactored Q4 sparse analysis into one shared preparation and result-recovery path; the existing PCG and sparse-direct paths retain their public synchronous API.
- [x] Added asynchronous `solveQ4_2DSparseWithSuiteSparseAmd`: assemble once, apply the existing affine MPC transformation and Dirichlet elimination, order the exact free-DOF reduced matrix in the AMD Worker, and solve with the validated permutation.
- [x] Added `solveQ4WithManagedSolverAsync` as the managed opt-in entry point. The synchronous manager rejects AMD selection rather than silently falling back.
- [x] Added a deterministic Q4 regression test on a nonconforming hanging-node mesh using a supplied reverse permutation; verifies MPC/Dirichlet reduction, displacement, reactions, residuals, force balance and DOF accounting against the Natural sparse-direct baseline. This is a permutation-integration test, not a real AMD algorithm test.
- [x] Added a test-only synchronous native-module hook for running the actual generated WASM AMD implementation in Node without using a browser Worker.
- [x] Added an opt-in real-WASM Q4 12x4 cantilever benchmark comparing Natural, RCM, exact minimum-degree and actual SuiteSparse AMD. It emits full-solve medians, AMD stage timings, factor nonzeros/fill-in and numerical-equivalence diagnostics. The same run also checks actual AMD ordering on a nonconforming Q4 mesh with an explicit hanging-node MPC.
- [x] Added strict runtime validation of CSC pointer monotonicity, row-index range/order/uniqueness before WASM allocations; malformed fixtures must fail before native code is called.
- [x] Corrected the Emscripten source pin after cross-checking the upstream tag: emsdk repository tag `7.0.1` is commit `a7c808831a666cc903fedb906c171a718cd97341`; `9146b21a8350e85c9934cf570f7a6ceb7470623b` is the release's emscripten-releases toolchain revision, not the emsdk repository commit.
- [x] Updated CI to use Node.js 26.13.1 LTS, pin CMake/Ninja/npm, and build the actual generated module into `public/wasm` before running the production Vite build.
- [x] Worker timeouts terminate the worker and reject queued requests; request IDs wrap safely within the signed 31-bit space.
- [ ] Execute native smoke tests, build the pinned WASM binary, run TypeScript typecheck and all targeted regression/integration tests on a real runner. Latest jobs still show runner ID 0, empty runner name and no steps.
- [ ] Review the graph-level and Q4 JSON artifacts; do not infer performance from source code or stub-based tests.
- [ ] Add an irregular/unstructured Q4 topology and larger sparse matrices before considering any production ordering default change.
- [ ] Measure browser Worker startup/transfer overhead and browser memory on supported deployment targets.
- [ ] Only after evidence, evaluate whether AMD should be offered in user-facing solver settings; the default remains unchanged.

**Evidence boundary:** Q4 reduced-system integration and test harnesses are implemented in source, but actual native/WASM build, real AMD execution and Q4 timing evidence remain unverified until the dedicated workflow can execute. The synchronous native-module hook is for tests/benchmarks only; production browser use is through the asynchronous Worker entry point.

## 14.20 AMD WASM smoke-test audit and correction (2026-11-30)

- [x] Audited the generated-WASM Node smoke script against the actual Emscripten factory variable.
- [x] Corrected stale references so heap views and both C ABI calls use the instantiated `wasm` module.
- [x] Re-fetched the committed script and confirmed no stale `module.` references remain.
- [ ] Execute the smoke script against a freshly built AMD 3.3.4 WASM artifact in CI.
- [ ] Execute the native smoke, TypeScript typecheck, production build, and opt-in Q4/MPC real-WASM integration suite.

**Evidence boundary:** this correction fixes a statically identified test-harness defect. The script has not yet run against the upstream AMD build because the latest GitHub Actions jobs terminate before allocating a runner or starting a step. No native/WASM execution or numerical benchmark result is claimed.

## 14.21 SuiteSparse AMD Worker protocol hardening (2026-11-30)

- [x] Static review found that an invalid or incomplete Worker `message` event could throw before resolving/rejecting its matching pending request, leaving it pending until timeout.
- [x] Added strict response-envelope/request-ID validation, pinned AMD version validation, status-type validation and exact permutation/AMD_INFO ArrayBuffer length checks.
- [x] Treat malformed protocol responses as a Worker failure: terminate the worker and reject every in-flight request. Late responses with valid but unknown IDs are ignored.
- [x] Added deterministic fake-Worker regressions for concurrent out-of-order replies, malformed output buffers, timeout cleanup and runtime error propagation.
- [x] Confirmed the dedicated workflow path filter includes `src/fem/suitesparse-amd-*.ts`, so the new test file triggers the AMD workflow on push to `main`.
- [x] Added `src/fem/suitesparse-amd-wasm.test.ts` to the workflow's explicit Vitest invocation; the test is now both a trigger path and a selected test target.
- [x] Corrected the AMD evaluation document's emsdk pin description: repository tag 7.0.1 is commit `a7c808831a666cc903fedb906c171a718cd97341`; `9146b21a8350e85c9934cf570f7a6ceb7470623b` is the separately pinned emscripten-releases toolchain revision.
- [ ] Execute the new Worker tests, TypeScript typecheck, production build, native smoke and actual WASM/Q4 integration in GitHub Actions. The latest inspected general-CI run `46424307116` (job `141867199248`) and AMD run `46424184137` (job `141866773210`) both completed as failure with empty step lists; fetching job steps returned `[]`. The combined status for the latest source commit `cb56fc918935eddfb6bf13cca8632c584538516c` also reports no check statuses. No test pass is claimed.
- [ ] Review the real WASM build logs and JSON benchmark artifacts before making any ordering performance decision.

**Evidence boundary:** Worker protocol validation and test source are committed; the fake-Worker tests are not execution evidence. Native AMD, generated WASM, actual browser Worker operation, Q4 numerical equivalence and performance remain unverified until the dedicated workflow runs on a real runner. Production ordering defaults remain unchanged.


## 14.22 Governing scientific requirements and master execution baseline (2026-11-30)

The following documents are now the governing product and execution baseline for future Civil development:

- [Scientific & Engineering Requirements](civil-scientific-engineering-requirements.md)
- [Verification, Validation & Qualification Plan](civil-verification-validation-qualification-plan.md)
- [Master Development Roadmap](civil-master-development-roadmap.md)

They formalize the goal of producing independently reviewable and reproducible analyses for explicitly qualified problem classes; the distinction between code verification, solution verification and physical validation; Auto/Assisted/Expert solver-control modes; a versioned engine-neutral model/results contract; a local-first second-engine architecture; and evidence-gated development from the existing 2D linear-elastic foundation toward 3D, structural, dynamic and nonlinear capabilities.

**Execution rule:** future work must be traceable to these requirements and roadmap gates. The documents define the target and method; they do not upgrade current feature status or imply that unimplemented capabilities are available. Current implementation, CI evidence and known limitations must continue to be reported separately and truthfully.
