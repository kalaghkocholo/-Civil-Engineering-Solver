# Civil Verification, Validation & Qualification Plan

**Status:** Governing quality and evidence plan  
**Adopted:** 2026-11-30  
**Applies to:** Every solver, element, material law, analysis family and release claim  
**Companion:** [Scientific & Engineering Requirements](civil-scientific-engineering-requirements.md)  
**Solver scope and estimator policy:** [Civil Solver Scope & Adaptivity Policy](civil-solver-scope-and-adaptivity-policy-fa.md)

## 1. Purpose

This plan establishes how Civil will earn and communicate credibility. It is informed by the computational solid mechanics V&V discipline, including ASME V&V 10, ASME VVUQ guidance, NASA simulation credibility practices, NAFEMS finite-element guidance and open scientific software quality practices such as MOOSE.

The cited standards and guidance are intellectual and process references. This document does not claim that Civil is certified, accredited, compliant with every clause, or qualified merely by adopting their terminology. Exact editions, applicability, access conditions and licensing must be checked before claiming formal conformity.

## 2. Three distinct evidence questions

### 2.1 Code verification

**Question:** Are the governing equations and numerical algorithms implemented correctly?

Evidence can include:
- element-level analytical checks;
- shape-function partition of unity and derivative identities;
- Jacobian and coordinate-transformation checks;
- stiffness symmetry and rigid-body null modes where expected;
- numerical integration checks;
- patch tests;
- method of manufactured solutions (MMS);
- limiting-case tests;
- finite-difference or automatic-differentiation checks of constitutive tangents;
- independent code review and static analysis.

Code verification is not physical validation.

### 2.2 Solution verification

**Question:** For this specific computed model, are discretization, iterative and other numerical errors sufficiently controlled for the stated quantity of interest (QoI)?

Evidence can include:
- mesh refinement studies;
- observed order of convergence where mathematically meaningful;
- Richardson extrapolation and GCI only when assumptions and data quality support them;
- iterative residual and convergence histories;
- force and moment balance;
- energy checks where appropriate;
- time-step studies for transient problems;
- nonlinear load/time-step sensitivity;
- estimator effectivity studies against known errors;
- separate evidence for heuristic indicators, residual estimators and mathematically guaranteed equilibrated estimators;
- sensitivity to solver tolerance and numerical options.

A small algebraic residual does not prove a small discretization error. A converged mesh study does not prove the physical model is correct. Singular quantities may not converge pointwise. Civil's current Q4 ZZ/SPR-plus-interior-jump indicator is explicitly heuristic and is not an error bound; a target reached by this indicator must not be reported as certified accuracy.

### 2.3 Model validation

**Question:** Does the mathematical/physical model represent observed reality for its intended use?

Evidence should use experimental measurements or accepted physical observations with:
- documented specimen and test conditions;
- measurement uncertainty;
- material characterization;
- boundary/load uncertainty;
- comparison of like-for-like quantities;
- treatment of model-form discrepancy;
- stated validation domain and limitations.

Agreement with Abaqus, ANSYS or another code is code-to-code comparison, not experimental validation.

## 3. Intended-use and qualification record

Every capability must have a qualification record containing:
- capability ID and owner;
- intended use and excluded use;
- physics and dimensionality;
- element family and formulation;
- material model and assumptions;
- supported loads, constraints and analysis steps;
- mesh and geometry restrictions;
- numerical method and solver compatibility;
- benchmark/test identifiers and exact versions;
- acceptance metrics and tolerances fixed before examining results;
- test environment and execution evidence;
- known limitations and unresolved anomalies;
- reviewer/approval record.

A qualification record applies only to its declared scope. For example, evidence for linear-elastic Q4 plane stress does not qualify Q4 plane strain, nonlinear materials, 3D solids or contact automatically.

## 4. Evidence hierarchy and independence

Use multiple independent evidence types where feasible:

1. exact analytical solution;
2. manufactured solution with independently derived source terms;
3. element and patch tests;
4. published benchmark with well-defined reference data;
5. independently implemented numerical code;
6. experimental measurements;
7. field data for an explicitly bounded application.

No single item is sufficient for all purposes. A second software package may share algorithms, libraries or assumptions with Civil. Record such dependencies and avoid calling the comparison fully independent when it is not.

Benchmark inputs, reference values, sampling coordinates, boundary assumptions and post-processing conventions must be controlled and versioned. Comparison must be made at equivalent physical locations and equivalent result definitions.

## 5. Test architecture

Maintain separate, reusable suites:

### 5.1 Civil Verification Suite

Tests implementation correctness:
- unit and element tests;
- analytical and MMS cases;
- rigid-body modes;
- patch tests;
- constitutive integration tests;
- constraint and assembly tests;
- solver algebra tests.

### 5.2 Civil Benchmark Suite

Tests performance and solution accuracy on named problem classes:
- analytical benchmarks;
- NAFEMS-oriented benchmarks where licensed/available;
- published solid mechanics benchmarks;
- independent solver comparisons;
- multi-mesh and multi-parameter studies.

### 5.3 Civil Validation Suite

Tests physical-model predictive capability using experimental/physical data. Each dataset must include provenance, units, measurement uncertainty and permitted use. Do not populate this suite with code-to-code comparisons and call it validation.

### 5.4 Release Qualification Suite

Runs the subset of tests required for a stated release and qualification scope. Ordinary CI, opt-in benchmarks and long-running studies must be identified separately. A skipped opt-in test is not a passing test.

## 6. Metrics and comparison rules

Metrics must be selected per quantity of interest and fixed before a benchmark run. Possible metrics include:
- absolute and relative displacement error;
- energy norm error where available;
- stress/strain error at specified nonsingular points or over defined regions;
- reaction/resultant error;
- force and moment imbalance;
- normalized algebraic residual;
- eigenvalue/frequency error and mode correlation;
- load-displacement curve error;
- contact penetration and complementarity metrics;
- time-history and phase error;
- effectivity index for error estimators;
- memory and wall-clock measurements.

Rules:
1. Do not use relative error when the reference is near zero without a suitable absolute or normalized metric.
2. Do not compare pointwise stresses at mathematical singularities as though a finite convergent exact value exists.
3. Distinguish integration-point values from extrapolated, averaged or nodal-recovered stresses.
4. Compare the same physical idealization, geometry, loads, constraints, material law, mesh or comparable discretization, and QoI.
5. For code-to-code comparison, document solver settings, element formulations, integration, mesh differences and post-processing.
6. Do not choose tolerances after seeing the results. Justify tolerances from engineering relevance, reference uncertainty and numerical expectations.
7. Report all failed cases and adverse findings; do not silently drop them.

## 7. Mesh and discretization studies

For each formulation and representative problem class:
- use at least three meaningful refinement levels when estimating convergence order;
- preserve physical geometry, material, loading and constraints;
- report actual element counts and DOFs;
- use comparable meshes or explain differences;
- identify whether the QoI is expected to converge;
- separate geometric approximation error from discretization error;
- investigate non-monotone convergence rather than hiding it;
- use Richardson extrapolation/GCI only when asymptotic and other assumptions are defensible;
- report adaptive and uniform refinement with comparable DOF budgets where comparisons are made.

SPR/ZZ recovery and equilibrium-jump indicators remain heuristic/practical estimators unless effectivity and mathematical bounds are established. Residual-based, equilibrated and goal-oriented methods require separate theory and evidence. Dörfler marking, spatial weighting and goal-oriented adaptivity must not be conflated.


## 7.1 Q8 distorted-mesh qualification protocol

The Q8 evidence programme must keep mesh families separate because the serendipity Q8 approximation space does not retain every tensor-product quadratic mode under general bilinear maps.

Required distinctions:

- **Regular affine family:** baseline MMS convergence and reproducibility.
- **Affine-skew control:** tests orientation and parallelogram skew without non-affine angular distortion.
- **Fixed-amplitude bilinear angular family:** tests geometry-induced loss of Q8 polynomial reproduction. The dimensionless distortion amplitude must remain fixed under refinement.
- **Controlled random family:** deterministic, seed-recorded interior-node perturbations with fixed dimensionless amplitude.
- **Curved-side family:** tests geometric curvature independently from corner-angle distortion. Keep geometry-consistent physical curvature distinct from parasitic geometry perturbations; record whether curvature is on the physical boundary or on shared internal interfaces, and state how its amplitude scales with refinement. The current MMS harness implements a smooth physical curved top and a fixed-amplitude parasitic internal-interface family; it does not yet implement external-boundary waviness.
- **Midside tangential-offset family:** implemented as separate interior and boundary variants. The interior variant offsets only shared internal midsides along their original chords; the boundary variant offsets only external-boundary midsides along the same straight physical boundary segments. Both use a fixed dimensionless amplitude 0.06 and preserve the physical square boundary.

For every family and formulation, record displacement L2, constitutive energy norm and tensor stress L2 for both the Galerkin FEM solution and the exact-nodal-value Q8 interpolant; pairwise and fitted observed orders for both; FEM-to-interpolant ratios (diagnostic only, not a Céa constant or effectivity index); monotonicity; mesh size; element and DOF counts; exact body-force components; minimum sampled determinant; certified Jacobian status; minimum scaled Jacobian; maximum sampled Jacobian condition number; poor-element count; equilibrium and solver residuals.

The first seeded-random Q8 family uses one reproducible seed (20261202) and fixed dimensionless amplitude 0.06. Five-level plane-stress/plane-strain evidence shows monotone errors and near-optimal fitted orders for this realization. It is not a statistical ensemble; broader robustness claims require multiple seeds and amplitude levels.

The curved-side evidence separates a physical domain map `y'=y*(1+0.12*sin(pi*x))` from parasitic curvature of shared interior Q8 midside nodes at fixed dimensionless amplitude `0.06h`. Five-level evidence for plane stress and plane strain completed at commit `d09f95cfccb75cb3f6bb5ce20f2a751e7aa041e5` (workflow [46744377823](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46744377823), artifact `15538808699`). The physical-curved-top family showed fitted FEM orders of approximately 3.01 for displacement and 2.00 for energy/stress. The parasitic internal-edge family showed approximately 2.075 for displacement and 1.08 for energy/stress. All sequences were monotone, Jacobians valid, no poor elements flagged, solver relative residuals below 1.91e-15 and normalized force/moment residuals below 5.0e-13. This is evidence for the exact tested geometry patterns and amplitudes only; it is not a universal Q8 rate or a qualification claim.

The former approximates a genuinely curved physical top boundary; the latter leaves the external square boundary unchanged and tests only the internal isoparametric maps. These results must be reported as separate mesh families, with no pooled convergence fit or inference that one represents external-boundary waviness. The exact analytic curved boundary is represented by quadratic isoparametric interpolation and therefore has a geometry-approximation component.

The tangential midside study and matched Q8/Q9 MMS comparison completed at commit 44b6c9194ca1c412ee7c788056d5eccd02eb1937 ([evidence workflow 46750309099](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309099), artifact 15541254232; [full CI 46750309105](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309105)). Q9 center geometry nodes were derived from the Q8 map at the element center, matching both isoparametric geometries to a maximum sampled absolute coordinate difference of 3.51e-16. Five-level results show Q9 improves the interior-tangential fitted energy/stress orders from roughly 0.88–0.95 to 1.02, but does not restore second order; on the boundary-tangential family Q8 and Q9 rates are nearly the same (energy/stress approximately 1.59–1.60). All sequences were monotone, all sampled Q9 Jacobians positive, solver residuals below 1.93e-15 and normalized force/moment residuals below 6.38e-13/4.47e-13.

The Q9 implementation is currently a dedicated MMS comparison kernel, not a production/general Q9 solver contract. Its current stiffness rule is 3×3; independent 5×5 sensitivity and broader Q9 element/load/quality/postprocessing qualification remain required. Do not infer universal Q9 superiority from these two tangential families.

Do not pool different mesh families into one log-log fit. Do not prescribe the regular-grid convergence order as an acceptance threshold for non-affine families. A distorted family first has to pass geometric validity, finite-error, equilibrium and solver checks; its observed convergence behaviour is then interpreted against the approximation theory for that element/map family.

Stiffness quadrature sensitivity is a separate axis from error-norm quadrature sensitivity. The current Q8 baseline uses 3×3 stiffness integration. A 5×5 stiffness study must be solved as a separate model run before attributing an observed error change to interpolation rather than quadrature. The initial fixed-amplitude bilinear-angular MMS sensitivity run shows very small 3×3 versus 5×5 differences for the tested smooth linear-elastic field; this is not a universal integration-adequacy claim. A 7×7 error norm is an independent integration of the same solution; it does not imply a 7×7 stiffness solve.

The current Q8 MMS adds a quadratic displacement enrichment to the harmonic fifth-degree field, producing constant nonzero body-force densities derived analytically from the selected plane-stress or plane-strain constitutive matrix. This verifies constant elementwise body-force assembly. Nonuniform body-force fields remain outside the current model load schema and require a separate capability and verification case.

Do not treat GCEE as a certified a-posteriori FEM error estimator. The 2026 paper defines an a-priori, element-aware interpolation-error framework; its a-posteriori counterpart is explicitly left open. Any Civil implementation must first be reproduced against known interpolation and MMS errors and must be labelled experimental until effectivity and ranking are established.

Q8/Q9 comparisons must use identical physical geometry, exact fields, boundary conditions, quadrature sensitivity protocol and QoIs. Q9's improved behaviour under a particular bilinear angular distortion does not imply immunity to curved-side or other geometric distortions.

## 8. Solver verification and numerical diagnostics

The solver manager must check the mathematical class of the reduced system and the compatibility of the requested algorithm.

Minimum diagnostics by applicable problem:
- matrix symmetry defect;
- positive-definiteness evidence or factorization outcome where required;
- singularity/near-singularity indicators;
- rigid-body and unconstrained modes;
- solver residual with clearly stated normalization;
- force and moment balance;
- convergence status and iteration count;
- preconditioner and fallback path;
- memory/time measurements;
- nonlinear convergence norms and load-step history;
- eigenpair residuals and mode normalization.

A solver fallback must be visible and recorded. A solver must not report success when its stopping criteria were not met. A diagonal shift, penalty parameter or stabilization must be reported as part of the mathematical method.

## 9. Qualification status labels

Use the following exact vocabulary in docs and UI:

- **Implemented:** source code exists.
- **Verified for stated cases:** named code-verification tests passed.
- **Solution-verified for stated cases:** declared solution-error criteria passed for named QoIs and configurations.
- **Validated for stated use:** relevant physical/experimental comparisons have been assessed.
- **Qualified for intended use:** all declared qualification gates passed for the exact documented scope.
- **Experimental:** usable only for controlled evaluation; not generally qualified.
- **Unsupported:** absent or outside scope.

A green build is evidence of software/build health, not automatically of engineering validity. A benchmark workflow is evidence only for the configuration and artifacts it actually executed.

## 10. Minimum acceptance gates by capability

Before a new element/formulation is exposed as a general capability:
1. theory/formulation note reviewed;
2. element-level tests pass;
3. patch/MMS or suitable analytical tests pass;
4. rigid-body, symmetry and integration checks pass where applicable;
5. distortion/locking/hourglass tests appropriate to the formulation pass;
6. mesh convergence study passes declared QoI criteria;
7. independent benchmark comparison is recorded;
8. solver compatibility and failure modes are tested;
9. limitations are documented;
10. reproducibility artifacts are retained.

Before an analysis family is qualified:
1. all relevant element gates pass;
2. material and boundary-condition models are verified;
3. solution verification is demonstrated;
4. independent reference comparison is complete;
5. physical validation is performed when the intended use requires predictive claims;
6. user guidance and report generation are complete;
7. intended-use statement and exclusions are approved.

## 10.1. Q9 stiffness-quadrature sensitivity status

A five-level Q9 MMS comparison evaluated 3×3 versus 5×5 stiffness quadrature on matched tangential-interior and tangential-boundary meshes for plane stress and plane strain. Body-force integration was held at 3×3 and independent error norms at 7×7. All fitted error sequences decreased monotonically; the maximum relative nodal-solution difference was 7.374e-5, maximum displacement error-norm difference was 0.3175%, and energy/stress error-norm differences remained below 0.011%. Solver and equilibrium residuals remained small for the stated cases. The evidence is limited to this MMS kernel and these two mesh families; it does not qualify Q9 as a general production element, validate physical predictions, or certify quadrature adequacy for other geometries/materials/nonlinear states. See code commit `d5dd298802b7a07106a379a545043d7d36453a96`, evidence workflow [46751860421](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860421), and CI run [46751860419](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860419).

## 11. Reproducibility and evidence retention

Every benchmark/qualification run must retain:
- source commit and release identifier;
- workflow/run identifier and actual execution status;
- exact input model and mesh;
- engine, compiler, library and dependency versions;
- solver and tolerance settings;
- environment and relevant hardware;
- raw numerical output;
- post-processing scripts and output;
- metrics and reference data;
- logs, warnings and failures;
- machine-readable summary (JSON or equivalent).

If a runner never starts or no test steps execute, record it as infrastructure failure/no numerical evidence. Do not label it a numerical test failure or success.

## 12. External standards, research and benchmark sources

Use these as controlled reference sources; verify the current edition, exact title, scope, access and licensing before relying on or redistributing material:

- **ASME V&V 10**, *Standard for Verification and Validation in Computational Solid Mechanics* — primary process reference for computational solid mechanics.
- **ASME VVUQ 1** — terminology and general VVUQ concepts.
- **ASME V&V 10.1** — illustrative examples for computational solid mechanics V&V.
- **ASME VVUQ 10.2** — uncertainty quantification guidance relevant to solid mechanics.
- **NASA-STD-7009B** and **NASA-HDBK-7009B** — simulation/model credibility requirements and implementation guidance; assess applicability rather than claiming automatic compliance.
- **NAFEMS** — finite-element analysis management, verification and benchmark guidance; respect copyright/licensing of benchmark materials.
- **Sandia National Laboratories V&V/UQ research** — MMS, code verification, benchmark design and uncertainty assessment.
- **MOOSE Software Quality Assurance documentation** — example of requirements traceability, test plans, V&V plans and software quality artefacts.
- **Abaqus Verification Guide, Benchmarks Guide and Example Problems Guide** — useful reference for structuring Civil's separate verification, benchmark and example libraries; do not copy proprietary content.
- **ANSYS Verification Manual and published benchmark examples** — comparative reference, subject to access and licensing.
- **PETSc, SLEPc, MFEM, deal.II, hypre and Gmsh documentation and peer-reviewed papers** — implementation and numerical infrastructure references.

Important: Civil must not imply formal certification or conformity solely because its process is inspired by these standards or documents.

## 13. Reporting template

Each benchmark report should contain:
1. benchmark identifier and purpose;
2. source/reference provenance and license;
3. exact geometry, material, loads and boundary conditions;
4. analytical assumptions and expected solution features;
5. mesh and element formulation;
6. solver and tolerances;
7. QoIs, sampling points and comparison conventions;
8. results and error metrics;
9. convergence and residual evidence;
10. discrepancies and their interpretation;
11. limitations and pass/fail decision;
12. source commit, run ID and retained artifacts.

## 14. Release rule

No public statement that Civil is "equivalent to Abaqus/ANSYS", "industry certified", "validated for all structures" or "safe for design" may be made without a separately approved and appropriately scoped evidence basis. Qualification is always scoped to a problem class and intended use.


## 15. Q4 residual-estimator and adaptive-marking evidence update — 2026-12-03

The following evidence is recorded for source commit `5c236160a8a276681f90a0ad812364339526565b` (GitHub Actions run [47187428409](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47187428409)). The run completed successfully: TypeScript validation, unit/integration tests and production bundle passed; Vitest reported 646 passed and 7 skipped (96 test files, 89 passed and 7 skipped). Skipped opt-in tests are not counted as passes. The production build emitted a non-fatal chunk-size warning.

### 15.1 Q4 manufactured-solution effectivity — regular structured meshes

The current `q4-zz-spr-residual-v2` indicator was compared with the exact stress-energy error for the implemented quadratic plane-stress manufactured solution. Results:

| Structured divisions | Exact stress error energy | Estimator energy | Effectivity index |
|---:|---:|---:|---:|
| 2×2 | 0.0102118 | 0.0467010 | 4.5732 |
| 4×4 | 0.0051059 | 0.0250122 | 4.8987 |
| 8×8 | 0.0025530 | 0.0129015 | 5.0536 |
| 16×16 | 0.0012765 | 0.0065474 | 5.1292 |

For this one regular, homogeneous, all-Dirichlet MMS family, both exact error and estimator decrease under refinement; the effectivity index trends toward approximately 5.1. This is calibration evidence for this case only. It does not establish reliability, efficiency over a general problem class, a guaranteed upper bound, or transferability to distorted meshes, material interfaces, Neumann boundaries or singular fields. The zero interface and Neumann contributions in this homogeneous all-Dirichlet case are expected and do not verify those terms.

### 15.2 Kirsch QoI comparison — adaptive marking is not yet demonstrated superior

For the same physical Kirsch stress target, the one-cycle global Dörfler comparison recorded:

- base: 64 DOFs, QoI error 0.40962;
- adaptive: 114 DOFs, QoI error 0.58742;
- uniform refinement: 224 DOFs, QoI error 0.38643.

In the explicit critical-zone comparison, global marking selected 4 elements (84 DOFs; QoI error 0.39083). Critical-zone marking selected 5 elements, all 5 inside the prescribed zone (92 DOFs; selected raw-indicator fraction 0.21397; QoI error 0.43921). Uniform refinement in that comparison had QoI error 0.36526.

These measurements show that spatial priority increased target-zone coverage but did not improve the reported QoI error in this particular budget/case. The comparisons are diagnostic, not a proof that either strategy is generally inferior. Do not claim adaptive superiority, goal-oriented accuracy, or a certified error estimate from these results. Future comparisons should use multiple geometries, mesh families, refinement budgets and exact same-DOF or explicitly normalized budgets, with predeclared QoIs and independent reference checks.
